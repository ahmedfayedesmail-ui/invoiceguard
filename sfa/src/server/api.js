// The API handlers behind the route table. Every one of them receives a session-derived context from authz.js and none of them
// decides authorization itself: the route table already did, and the engine already ran.
//
// INVARIANTS (pinned by test/server/api.test.js):
// - A handler never reads an organization or a user id from the request; it uses ctx.session.
// - A handler returns only what its route's scope allows. Lists are filtered to the clients the session's user can view, so a
//   count or a total cannot leak the existence of a client the user cannot see.
// - Writes go through the single-writer store service, so a decision or a sign-off cannot be lost or interleaved.
import { evaluate } from '../office/permissions.js';
import { verifyPassword } from './credentials.js';
import { findingKey } from '../office/findings.js';
import { runSyntheticCheck } from './demo-run.js';
import { packRecord, unpackRecord, RECORD_FORMAT, RecordFileError } from './record-file.js';

const visibleClients = (org, userKey) => (org.clients ?? []).filter((c) => evaluate(org, userKey, 'view', { orgId: org.id, clientId: c.id }).allowed);

// Ordinary bad input is the caller's mistake, not a server fault: it answers 4xx with a rule, so the person is told what to change
// and the entry is a request_refused the organization's own audit view can show. Anything that reaches the catch-all is a bug.
const bad = (rule, message) => ({ status: 400, body: { error: 'refused', rule, message } });
const text = (v, max = 80) => typeof v === 'string' ? v.trim().slice(0, max) : '';
const DECISION_ACTIONS = ['accept', 'dismiss', 'defer', 'note', 'mark_filed_outside'];

export function buildHandlers({ registry, sessions, audit, credentials, admin, invites, service, serviceFor = null, data = () => null, workspace = null }) {
  // One office store per organization. The store keys decisions by client id alone, so a shared store let two organizations with
  // the same client code read and overwrite each other's decisions. Every handler takes the store for the session's own org.
  const storeFor = (orgId) => (serviceFor ? serviceFor(orgId) : service);
  const orgView = (org, userKey) => ({ id: org.id, name: org.name, clients: visibleClients(org, userKey).map((c) => ({ id: c.id, name: c.name })) });

  return {
    health: () => ({ status: 200, body: { ok: true } }),
    me: ({ session, org, user }) => ({ status: 200, body: { userKey: session.userKey, displayId: user.displayId, org: { id: org.id, name: org.name } } }),
    'org.read': ({ session, org }) => ({ status: 200, body: orgView(org, session.userKey) }),
    'users.list': ({ org }) => ({ status: 200, body: { users: org.users.map((u) => ({ userKey: u.id, name: u.name, roles: org.grants.filter((g) => g.userId === u.id).map((g) => ({ roleId: g.roleId, scope: g.scope })) })) } }),
    // The sign-in name is checked here so a duplicate is a 409 with a reason instead of a RegistryError thrown out of the handler.
    'users.add': ({ session, org, body }) => {
      const displayId = text(body?.displayId, 64);
      const name = text(body?.name, 80) || displayId;
      if (!displayId) return bad('display-id-required', 'A person needs a sign-in name.');
      if (typeof body?.displayId === 'string' && body.displayId.trim().length > 64) return bad('display-id-too-long', 'A sign-in name can be at most 64 characters.');
      if (registry.findByDisplay(displayId).some((u) => u.orgId === org.id)) return { status: 409, body: { error: 'user_exists', message: 'That sign-in name is already taken in this organization.' } };
      // Never a password. The person sets their own through a one-time token, and without one they could never sign in at all.
      // Where the server provides the combined operation, the user and the token are one commit (round 4 H4).
      if (typeof admin.addUserWithInvite === 'function') {
        const both = admin.addUserWithInvite(session, { displayId, name, roleId: body?.roleId ?? 'viewer', scope: body?.scope ?? { level: 'org' } });
        return { status: 201, body: { userKey: both.userKey, inviteToken: both.inviteToken, expiresAt: both.expiresAt } };
      }
      const made = admin.addUser(session, { displayId, name, roleId: body?.roleId ?? 'viewer', scope: body?.scope ?? { level: 'org' } });
      const invite = invites.createForExisting(session, { userKey: made.userKey });
      return { status: 201, body: { userKey: made.userKey, inviteToken: invite.token, expiresAt: invite.expiresAt } };
    },
    'invites.redeem': async ({ body }) => {
      // A token that is not a string is not an invitation: it used to reach the hash function and answer 500 to anyone, no session
      // needed (round 4 M6).
      if (typeof body?.token !== 'string' || !body.token) return { status: 400, body: { error: 'invite_invalid', message: 'That invitation cannot be used.' } };
      try { const out = await invites.redeem({ token: body.token, password: body?.password }); return { status: 201, body: { userKey: out.userKey, displayId: out.displayId } }; }
      catch (e) { if (e && e.name === 'InviteRefused') return { status: 400, body: { error: 'invite_invalid', message: 'That invitation cannot be used.' } }; throw e; }
    },
    'invites.create': ({ session, body }) => {
      // The invitation checks the name itself and refuses with a rule; surface it as 4xx rather than letting it reach the catch-all.
      // The answer names who the invitation is for, so the page that shows the link can say so instead of showing a bare token.
      try { const { token, expiresAt } = invites.create(session, { displayId: body?.displayId, roleId: body?.roleId, scope: body?.scope ?? { level: 'org' } }); return { status: 201, body: { token, expiresAt, displayId: String(body?.displayId ?? '').trim(), roleId: body?.roleId ?? null, scope: body?.scope ?? { level: 'org' } } }; }
      catch (e) { if (e && e.name === 'InviteRefused') return bad(e.rule ?? 'invite-refused', e.message); throw e; }
    },
    // Taking an invitation back. Round 4 L5: the function existed and had no route, so an invitation handed out by mistake was live
    // for its whole 24 hours with no way to stop it. The token is what the admin who created it already holds.
    'invites.revoke': ({ session, body }) => {
      try { return { status: 200, body: invites.revoke(session, { token: body?.token, id: body?.id }) }; }
      catch (e) { if (e && e.name === 'InviteRefused') return bad(e.rule ?? 'invite-refused', e.message); throw e; }
    },
    'invites.list': ({ session }) => ({ status: 200, body: { invitations: invites.list(session) } }),
    // UX round 6 M7: the bootstrap tells the owner to change the one-time password and there was nowhere to do it. The current
    // password is required, so a stolen session alone cannot lock the owner out, and every other session of that person ends.
    'session.password': async ({ session, body }) => {
      const user = registry.userFor(session);
      const record = credentials.get(user.userKey);
      if (!record) return { status: 401, body: { error: 'refused', rule: 'no-credential', message: 'This account has no password yet.' } };
      const current = typeof body?.currentPassword === 'string' ? body.currentPassword : '';
      const next = typeof body?.newPassword === 'string' ? body.newPassword : '';
      if (!current || !verifyPassword(current, record)) {
        audit.append({ event: 'password_change', actor: user.userKey, action: 'edit', target: null, outcome: 'refused', detail: { rule: 'wrong-password' } });
        return { status: 403, body: { error: 'refused', rule: 'wrong-password', message: 'That is not your current password.' } };
      }
      if (next.length < 12) return { status: 400, body: { error: 'refused', rule: 'password-too-short', message: 'A password needs at least 12 characters.' } };
      if (next === current) return { status: 400, body: { error: 'refused', rule: 'password-unchanged', message: 'The new password is the same as the old one.' } };
      credentials.set(user.userKey, next);
      if (sessions && typeof sessions.revokeAllForUser === 'function') sessions.revokeAllForUser(user.userKey);
      audit.append({ event: 'password_change', actor: user.userKey, action: 'edit', target: null, outcome: 'ok', detail: null });
      return { status: 200, body: { ok: true } };
    },
    'teams.assignClient': ({ session, params, body }) => ({ status: 200, body: { team: admin.assignClient(session, { teamId: params.teamId, clientId: String(body?.clientId ?? '') }) } }),
    'teams.list': ({ org }) => ({ status: 200, body: { teams: org.teams.map((t) => ({ id: t.id, name: t.name, clients: t.clientIds })) } }),
    'teams.add': ({ session, body }) => {
      // Round 8 L6: a team code was stored with any characters, up to 64, so `<img src=x onerror=...>` became a team nobody could
      // ever select again (the page and API paths only take letters, digits, - and _). It follows the client code rule now.
      const id = typeof body?.id === 'string' ? body.id.trim() : '';
      const name = typeof body?.name === 'string' ? body.name.trim() : '';
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id) || !name) return { status: 400, body: { error: 'bad-team', rule: 'bad-team', message: 'A team needs a short code (letters, digits, - or _) and a name.' } };
      return { status: 201, body: admin.addTeam(session, { id, name }) };
    },
    'roles.list': ({ org }) => ({ status: 200, body: { roles: org.roles.map((r) => ({ id: r.id, name: r.name, rank: r.rank, actions: r.actions, custom: Boolean(r.custom) })) } }),
    'roles.create': ({ session, body }) => {
      if (!Array.isArray(body?.actions) || body.actions.some((a) => typeof a !== 'string')) return bad('bad-role', 'A role needs a list of permissions.');
      const rank = Number(body?.rank);
      if (!Number.isFinite(rank)) return bad('bad-role', 'A role needs a rank, a number below your own.');
      return { status: 201, body: admin.createRole(session, { id: text(body?.id, 64), name: text(body?.name, 80), actions: body.actions, rank }) };
    },
    // The log is one file, but a person reads their own organization's entries: an entry is shown when the person who made it
    // belongs to this organization, or when the entry names this organization. Nothing else is returned, not even a count.
    'audit.read': ({ org }) => {
      const mine = new Set((registry.listUsers(org.id) ?? []).map((u) => u.userKey));
      const visible = audit.list().filter((e) => mine.has(e.actor) || (e.detail && (e.detail.orgId === org.id || (e.detail.orgIds ?? []).includes(org.id))));
      // The head used to be the log's global head, whose seq is every organization's entry count: an org with five entries read
      // seq 33 and could infer the other organization's volume and timing. An org sees its own count and its own last hash.
      const last = visible[visible.length - 1];
      // Round 8 security L4: the entries themselves still carried the global `seq` and the previous global `hash`, so one
      // organization could read another's volume off its own rows. Each organization's view is numbered from 1 in its own order, and
      // `prev` (a global link) is not returned at all: the chain is still verified on the server, the reader does not need its links.
      const rows = visible.slice(-200).map((e, i) => {
        const { seq: _globalSeq, prev: _globalPrev, ...rest } = e;
        return { ...rest, seq: visible.length - Math.min(visible.length, 200) + i + 1 };
      });
      return { status: 200, body: { entries: rows, head: { seq: visible.length, hash: last ? last.hash : 'genesis' } } };
    },
    'clients.list': ({ session, org }) => ({ status: 200, body: { clients: visibleClients(org, session.userKey).map((c) => ({ id: c.id, name: c.name })) } }),
    // A duplicate or unusable client code is a refusal with a reason, not a thrown engine error: the engine's TypeError used to
    // travel out of the handler and kill the process. The code is checked here so the answer is 400/409 and the engine only ever
    // sees input it can accept.
    'clients.add': ({ session, org, body }) => {
      const id = typeof body?.id === 'string' ? body.id.trim() : '';
      const name = typeof body?.name === 'string' ? body.name.trim() : '';
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id) || !name) return { status: 400, body: { error: 'invalid_client', message: 'A client needs a short code (letters, digits, - or _) and a name.' } };
      // A code that names something on Object.prototype ("__proto__", "constructor", "toString") is not a client code: every plain
      // object lookup for it returns an inherited value, which is how /admin/clients/__proto__ answered 500 (round 4 M6).
      if (id in Object.prototype) return { status: 400, body: { error: 'invalid_client', rule: 'invalid_client', message: 'That code is reserved. Choose another.' } };
      // Only this organization's own clients matter: the office store is partitioned per organization, and a server-wide rule was
      // an enumeration oracle (post a code, get 409, learn another organization holds it).
      const taken = (org.clients ?? []).some((c) => c.id === id);
      if (taken) return { status: 409, body: { error: 'client_exists', message: 'A client with that code already exists.' } };
      return { status: 201, body: admin.addClient(session, { id, name }) };
    },
    'client.read': ({ params, org }) => { const c = org.clients.find((x) => x.id === params.clientId); return { status: 200, body: { id: c.id, name: c.name } }; },
    'grants.org': ({ session, body }) => ({ status: 201, body: admin.grant(session, { userKey: body?.userKey, roleId: body?.roleId, scope: body?.scope ?? { level: 'org' } }) }),
    'grants.assign': ({ session, params, body }) => ({ status: 201, body: admin.grantOnClient(session, { clientId: params?.clientId, userKey: body?.userKey, roleId: body?.roleId }) }),
    'findings.read': ({ params, org }) => { const d = data(org.id, params.clientId); if (!d) return { status: 404, body: { error: 'not_found' } }; return { status: 200, body: { clientId: params.clientId, findings: (d.report?.findings ?? []).map((f) => ({ key: findingKey(f), claimState: f.claimState ?? null })) } }; },
    'decisions.write': async ({ session, params, body, org }) => {
      const d = data(org.id, params.clientId); if (!d) return { status: 404, body: { error: 'not_found' } };
      // The three ways this request goes wrong are all the caller's: an action that is not a decision, a finding that is not on this
      // check, and a decision with no reason. Each answers 4xx with its rule instead of 500.
      if (!DECISION_ACTIONS.includes(body?.action)) return bad('unknown-action', 'That is not a decision: choose accept, dismiss, defer, note or mark filed outside.');
      if (!(d.report?.findings ?? []).some((f) => findingKey(f) === body?.findingKey)) return bad('unknown-finding', 'That finding is not on this client\'s check.');
      if (typeof body?.reason !== 'string' || !body.reason.trim()) return bad('reason-required', 'A decision needs a reason: what you checked and why.');
      await storeFor(org.id).decide({ org, userId: session.userKey }, { clientId: params.clientId, periodId: d.periodId, run: { runId: d.runId, ruleVersion: d.ruleVersion, report: d.report }, input: { findingKey: body?.findingKey, action: body?.action, reason: body?.reason, by: session.userKey }, at: new Date().toISOString() });
      // A decision changes what the organization says about a client's money and it was not in the audit log at all (UX round 3):
      // the record had the decision but the log could not show it was made. The log names the client, the finding and the action,
      // never the reason, which belongs to the client record.
      audit.append({ event: 'decision_recorded', actor: session.userKey, action: 'create', target: params.clientId, outcome: 'ok', detail: { orgId: org.id, findingKey: String(body?.findingKey ?? '').slice(0, 80), decision: String(body?.action ?? '') } });
      return { status: 201, body: { ok: true } };
    },
    // Round 6 H2: a person could not see the check run anywhere in the app, so the only evidence it worked was someone saying so.
    // This runs the engine on a file the server generates itself and answers the counts. It writes nothing into the client's record:
    // a synthetic result must never look like a check of that seller's own export. The audit entry records who pressed it.
    'demo.run': ({ session, params, org }) => {
      const out = runSyntheticCheck();
      audit.append({ event: 'demo_run', actor: session.userKey, action: 'create', target: params.clientId, outcome: out.ok ? 'ok' : 'error', detail: { orgId: org.id, synthetic: true, files: out.files, findings: out.findings, notChecked: out.notChecked } });
      return { status: 200, body: out };
    },
    'signoff.write': async ({ session, params, body, org }) => {
      const d = data(org.id, params.clientId); if (!d) return { status: 404, body: { error: 'not_found' } };
      // Round 4 M6: every sign-off refusal came out of the engine as a TypeError and answered 500 with a handler_error entry, so an
      // ordinary mistake (an action that is not a sign-off, no action at all, a review requested with nothing open) read as a server
      // fault. A refusal is the caller's and says so; anything that is not a refusal still reaches the catch-all.
      if (typeof body?.action !== 'string' || !body.action.trim()) return bad('signoff-action-required', 'A sign-off needs an action.');
      try {
        await storeFor(org.id).signoff({ org, userId: session.userKey }, { clientId: params.clientId, periodId: d.periodId, run: { runId: d.runId, ruleVersion: d.ruleVersion, report: d.report }, action: body.action, by: session.userKey, note: body?.note, at: new Date().toISOString() });
      } catch (e) {
        if (e && (e.name === 'PermissionDenied' || e.name === 'SignoffRefused' || e instanceof TypeError)) return bad('signoff-refused', String(e.message ?? 'That sign-off cannot be recorded.').slice(0, 200));
        throw e;
      }
      audit.append({ event: 'signoff_recorded', actor: session.userKey, action: 'approve', target: params.clientId, outcome: 'ok', detail: { orgId: org.id, signoff: String(body?.action ?? '') } });
      return { status: 201, body: { ok: true } };
    },
    'signoff.request': async ({ session, params, body, org }) => {
      const PREPARE = ['request_review', 'request_changes', 'reopen'];
      if (typeof body?.action !== 'string' || !PREPARE.includes(body.action)) return bad('signoff-action-needs-approve', 'That action approves the period, so it needs the right to approve it, not only the right to prepare it.');
      const d = data(org.id, params.clientId); if (!d) return { status: 404, body: { error: 'not_found' } };
      try {
        await storeFor(org.id).signoff({ org, userId: session.userKey }, { clientId: params.clientId, periodId: d.periodId, run: { runId: d.runId, ruleVersion: d.ruleVersion, report: d.report }, action: body.action, by: session.userKey, note: body?.note, at: new Date().toISOString() });
      } catch (e) {
        if (e && (e.name === 'PermissionDenied' || e.name === 'SignoffRefused' || e instanceof TypeError)) return bad('signoff-refused', String(e.message ?? 'That sign-off cannot be recorded.').slice(0, 200));
        throw e;
      }
      audit.append({ event: 'signoff_recorded', actor: session.userKey, action: 'edit', target: params.clientId, outcome: 'ok', detail: { orgId: org.id, signoff: String(body.action) } });
      return { status: 201, body: { ok: true } };
    },
    // UX review finding 2: the page promised a copy holding the findings, the decisions and who made them, and this answered a count.
    // It now carries the record itself. Each amount is the one the check recorded for that finding, in its own currency; nothing here
    // is added together and no total of any kind is written, so the file cannot be read as money to claim.
    'export.client': ({ params, session, org }) => {
      const d = data(org.id, params.clientId); if (!d) return { status: 404, body: { error: 'not_found' } };
      const all = (() => { try { return storeFor(org.id).read() ?? {}; } catch { return {}; } })();
      const decisions = Array.isArray(all?.decisions?.[params.clientId]) ? all.decisions[params.clientId] : [];
      const signoffs = Array.isArray(all?.signoffs?.[params.clientId]) ? all.signoffs[params.clientId] : [];
      const findings = (Array.isArray(d.report?.findings) ? d.report.findings : []).map((f) => ({
        id: f.id ?? null, rule: f.rule ?? null, title: f.title ?? null, state: f.claimState ?? f.state ?? null,
        currency: f.currency ?? null, money: f.money ?? null,
        refsTotal: f.refsTotal ?? (Array.isArray(f.refs) ? f.refs.length : null),
        refs: (Array.isArray(f.refs) ? f.refs : []).map((r) => ({ file: r.file ?? null, line: r.line ?? null })),
      }));
      audit.append({ event: 'export', actor: session.userKey, action: 'export', target: params.clientId, outcome: 'ok', detail: { orgId: org.id, findings: findings.length, decisions: decisions.length } });
      return { status: 200, body: {
        format: 'sfa-client-record.v1', clientId: params.clientId,
        periodId: d.periodId ?? null, runId: d.runId ?? null, ruleVersion: d.ruleVersion ?? null,
        exportedAt: new Date().toISOString(),
        findings,
        decisions: decisions.map((x) => ({ findingKey: x.findingKey ?? null, action: x.action ?? null, reason: x.reason ?? null, by: x.by ?? null, at: x.at ?? null })),
        signoff: { events: signoffs.map((x) => ({ action: x.action ?? null, state: x.state ?? null, at: x.at ?? null, preparedBy: x.preparedBy ?? null, reviewedBy: x.reviewedBy ?? null, note: x.note ?? null })) },
        note: 'Each amount is the one the check recorded for that finding, in its own currency. Nothing in this file is added together.',
      } };
    },

    // Stage 8: the office record, from the app. The file this answers is the entry set import-export.js verifies, and it says so in
    // its own format line, so what the app hands out is exactly what the app can open. It is not the .sfaws workspace file.
    'workspace.export': ({ session, org }) => {
      if (!workspace) return { status: 503, body: { error: 'unavailable', message: 'The record export is not available on this server.' } };
      const out = workspace.export({ session, source: 'app' });
      const packed = packRecord(out.entries, { at: new Date().toISOString(), orgName: org?.name ?? null });
      return { status: 200, body: { format: RECORD_FORMAT, name: packed.name, exportedAt: packed.exportedAt, count: packed.entries, entries: out.entries, note: 'This is the office record: the decisions, the sign-offs and the log. It is not the workspace file with the checks\' period snapshots.' } };
    },
    'workspace.import': async ({ session, body }) => {
      if (!workspace) return { status: 503, body: { error: 'unavailable', message: 'The record import is not available on this server.' } };
      let entries = body?.entries;
      // A person may hand the app the file itself, in which case its format line is checked here; a program may hand the entries.
      if (entries === undefined && typeof body?.text === 'string') { try { entries = unpackRecord(body.text).entries; } catch (e) { if (e instanceof RecordFileError) return bad(e.code, e.message); throw e; } }
      if (!entries || typeof entries !== 'object' || Array.isArray(entries)) return bad('no-entries', 'That request carried no record entries, so nothing was imported.');
      try {
        const out = await workspace.import({ session, entries, source: 'app' });
        return { status: 200, body: { clients: out.clients, entries: out.entries } };
      } catch (e) {
        // A record that would shorten the record is a decision for a person, not a silent rollback; a damaged record says which part.
        if (e && e.name === 'ImportRefused') return { status: 409, body: { error: 'refused', rule: e.code, message: String(e.message ?? '').slice(0, 300) } };
        if (e && (e.name === 'StoreIntegrityError' || e instanceof RecordFileError)) return bad(e.code ?? 'record-damaged', String(e.message ?? 'That record could not be verified, so nothing was imported.').slice(0, 300));
        throw e;
      }
    },
  };
}
