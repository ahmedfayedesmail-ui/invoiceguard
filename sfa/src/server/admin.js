// Guarded administration: every change to people, teams, clients, roles and grants goes through here.
//
// INVARIANTS (pinned by test/server/admin.test.js):
// - The actor is the session's userKey. No function takes a "by" from the caller.
// - Every function checks the actor's own authority first: 'manage' at organization scope for people, teams and clients,
//   'configure' for roles, and the engine's own rank and assign rules for grants (reused, not reimplemented).
// - A custom role can only carry actions its creator holds, and only below its creator's rank; 'assign' and 'self_approve' are
//   never included unless the creator holds them explicitly. Otherwise a custom role is a way to mint authority.
// - The last organization owner cannot be revoked or demoted: an organization that can lock itself out is a support incident.
// - Every change appends exactly one audit entry with the actor, the target and the outcome, including refusals.
import { addUser as addUserRaw, addTeam as addTeamRaw, addClient as addClientRaw, assignClient as assignClientRaw, grantRole, revokeRole, evaluate, evaluateOrg, ROLE_TEMPLATES } from '../office/permissions.js';

export class AdminRefused extends Error { constructor(rule, message) { super(message); this.name = 'AdminRefused'; this.rule = rule; this.code = 'ADMIN_REFUSED'; } }

const UNSAFE_FOR_CUSTOM = ['assign', 'self_approve'];
const isText = (v) => typeof v === 'string' && v.trim().length > 0;
// Round 6 L3 kept the stored scope to one of two shapes; round 7 F3 found that the same function widened a malformed scope to the
// whole organization instead of refusing it. The shape rule now lives in scope.js and is shared with the invitation path, which was
// already refusing it: one rule, one refusal, no widening anywhere.
import { normaliseScope, ScopeRefused } from './scope.js';

export function createAdmin({ registry, audit, now = () => Date.now() }) {
  const ctx = (session, action) => {
    const org = registry.orgFor(session); const user = registry.userFor(session);
    const d = evaluateOrg(org, session.userKey, action);
    if (!d.allowed) { audit.append({ event: 'admin_refused', actor: session.userKey, action, target: null, outcome: 'refused', detail: { rule: d.rule } }); throw new AdminRefused('forbidden', 'This action needs ' + action + ' at organization scope.'); }
    return { org, user };
  };
  const record = (event, session, action, target, detail = null) => audit.append({ event, actor: session.userKey, action, target, outcome: 'ok', detail });
  // Names that would be read as object keys rather than ids.
  const RESERVED_IDS = new Set(['__proto__', 'prototype', 'constructor', 'toString', 'valueOf', 'hasOwnProperty', 'isPrototypeOf', 'propertyIsEnumerable', 'toLocaleString']);
  const actorRank = (org, userKey) => org.grants.filter((g) => g.userId === userKey).reduce((m, g) => Math.max(m, org.roles.find((r) => r.id === g.roleId)?.rank ?? 0), 0);
  const ownerCount = (org) => org.grants.filter((g) => (org.roles.find((r) => r.id === g.roleId)?.rank ?? 0) >= (ROLE_TEMPLATES.super_admin.rank)).length;

  const addUser = (session, { displayId, name, roleId = 'viewer', scope = { level: 'org' } }) => {
    const { org } = ctx(session, 'manage');
    // Round 6 L4: this route took any text as a sign-in name while an invitation enforced a rule, so a person could be created whose
    // name no one can type at the sign-in page and which reads as a different person beside a look-alike. Same rule, same refusal.
    const wanted = typeof displayId === 'string' ? displayId.trim() : '';
    if (!wanted) throw new AdminRefused('bad-display-id', 'A person needs the name they will sign in with.');
    if (wanted.length > 64 || !/^[A-Za-z0-9._-]{1,64}$/.test(wanted)) throw new AdminRefused('bad-display-id', 'A sign-in name is 1 to 64 letters, digits, dot, dash or underscore: no spaces or punctuation.');
    const made = registry.addUser({ orgId: org.id, displayId: wanted, name });
    try { grantRole(org, made.userKey, roleId, normaliseScope(scope), { by: session.userKey }); }
    catch (e) {
      if (e instanceof ScopeRefused) { registry.removeUser(made.userKey); record('admin_refused', session, 'manage', null, { rule: e.rule }); throw new AdminRefused('bad-scope', e.message); }
      // The person exists already; a refused grant must not leave them behind holding the name with no role, or the name is taken
      // and the add can never be retried.
      registry.removeUser(made.userKey);
      record('admin_refused', session, 'manage', null, { rule: 'grant-refused', message: String(e.message).slice(0, 200) });
      throw new AdminRefused('grant-refused', e.message);
    }
    record('user_added', session, 'manage', made.userKey, { displayId, roleId });
    return { userKey: made.userKey, org };
  };

  const addTeam = (session, { id, name }) => {
    const { org } = ctx(session, 'manage');
    // The engine throws a TypeError for a missing or wrong-typed field, which reached the catch-all as a 500 server fault. It is the
    // caller's mistake and says so.
    if (!isText(id) || !isText(name)) throw new AdminRefused('bad-team', 'A team needs a short code and a name.');
    if (String(id).length > 64 || String(name).length > 80) throw new AdminRefused('bad-team', 'A team code can be at most 64 characters and its name at most 80.');
    // Round 7 F6: a team code of __proto__ or constructor was accepted, and an object keyed by it is not an ordinary key.
    if (RESERVED_IDS.has(String(id).trim())) throw new AdminRefused('bad-team', 'That code is reserved. Choose another.');
    if ((org.teams ?? []).some((t) => t.id === String(id).trim())) throw new AdminRefused('team-exists', 'There is already a team with that code.');
    const t = addTeamRaw(org, { id, name }); record('team_added', session, 'manage', id); return t;
  };
  // Round 5 LOW: a client name had no length limit at all (a 5000-character name was accepted; the request body cap was the only bound),
  // and neither had the code. The same bounds a team has.
  const addClient = (session, { id, name }) => {
    const { org } = ctx(session, 'manage');
    if (!isText(id) || !isText(name)) throw new AdminRefused('bad-client', 'A client needs a short code and a name.');
    if (String(id).length > 64 || String(name).length > 80) throw new AdminRefused('bad-client', 'A client code can be at most 64 characters and its name at most 80.');
    if ((org.clients ?? []).some((c) => c.id === String(id).trim())) throw new AdminRefused('client-exists', 'There is already a client with that code.');
    const c = addClientRaw(org, { id, name }); record('client_added', session, 'manage', id); return c;
  };
  const assignClient = (session, { teamId, clientId }) => {
    const { org } = ctx(session, 'manage');
    // Round 6 M6: an unknown team or client threw a plain TypeError from the engine and the route answered 500 internal_error. Both
    // are ordinary refusals a person can correct, so they are refused here with a rule the route knows how to map.
    if (!org.teams.some((t) => t.id === teamId)) throw new AdminRefused('no-team', 'There is no team with that code in this organization.');
    if (!org.clients.some((c) => c.id === clientId)) throw new AdminRefused('no-client', 'There is no client with that code in this organization.');
    const t = assignClientRaw(org, teamId, clientId); record('client_assigned', session, 'manage', clientId, { teamId }); return t;
  };

  /** A custom role is bounded by its creator: a subset of their actions, a lower rank, and never assign or self_approve unless held. */
  const createRole = (session, { id, name, actions = [], rank }) => {
    const { org } = ctx(session, 'configure');
    if (!isText(id) || !isText(name)) throw new AdminRefused('bad-role', 'A role needs an id and a name.');
    // Round 5 LOW: __proto__ and friends were accepted as a custom role id. They are stored as ordinary array entries, but every later
    // lookup that treats an id as an object key is a footgun, so a role id follows the same rule a client code does.
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(String(id)) || RESERVED_IDS.has(String(id))) throw new AdminRefused('bad-role', 'A role id is 1 to 64 letters, digits, - or _, and not a name the language uses.');
    if (String(name).length > 80) throw new AdminRefused('bad-role', 'A role name can be at most 80 characters.');
    if (org.roles.some((r) => r.id === id)) throw new AdminRefused('bad-role', 'That role id is taken.');
    // Organization-level grants only. The union across every scope let an action held on one client become an action over all of
    // them once the role was granted org-wide.
    const mine = new Set(org.grants.filter((g) => g.userId === session.userKey && g.scope?.level === 'org').flatMap((g) => org.roles.find((r) => r.id === g.roleId)?.actions ?? []));
    const wanted = [...new Set(actions.filter(isText))];
    for (const a of wanted) {
      if (!mine.has(a)) { record('admin_refused', session, 'configure', id, { rule: 'action-not-held', action: a }); throw new AdminRefused('action-not-held', 'A role cannot carry an action its creator does not hold: ' + a); }
      if (UNSAFE_FOR_CUSTOM.includes(a) && !mine.has(a)) throw new AdminRefused('unsafe-action', 'That action cannot be put in a custom role by this user: ' + a);
    }
    const myRank = actorRank(org, session.userKey);
    const r = Number(rank);
    if (!Number.isFinite(r) || r <= 0 || r >= myRank) { record('admin_refused', session, 'configure', id, { rule: 'rank-not-below-own' }); throw new AdminRefused('rank-not-below-own', 'A role must rank below the person creating it.'); }
    // UX round 6 H3: a role with no powers was accepted and then shown with an empty Actions cell, so an admin could hand someone a
    // role that lets them do nothing and find out later.
    if (wanted.length === 0) { record('admin_refused', session, 'configure', id, { rule: 'no-actions' }); throw new AdminRefused('no-actions', 'A role needs at least one power: tick what this role may do.'); }
    const role = { id, name, actions: wanted, rank: r, scope: 'org', custom: true };
    org.roles.push(role);
    record('role_created', session, 'configure', id, { actions: wanted, rank: r });
    return role;
  };

  const grant = (session, { userKey, roleId, scope }) => {
    const { org } = ctx(session, 'assign');
    // Round 7 F3: the scope is normalised before anything is looked up, so a malformed one is a bad scope (the same rule as the
    // invitation path) rather than "there is no client with the code undefined".
    let clean;
    try { clean = normaliseScope(scope); }
    catch (e) { if (e instanceof ScopeRefused) { record('admin_refused', session, 'assign', userKey, { rule: e.rule }); throw new AdminRefused('bad-scope', e.message); } throw e; }
    // UX round 6 M4: a client code that does not exist was reported as a rank problem, so the person retried the same code. It is a
    // wrong code, and the refusal names it.
    if (clean.level === 'client' && !org.clients.some((c) => c.id === clean.id)) throw new AdminRefused('unknown-client', 'There is no client with the code ' + String(clean.id) + ' in this organization.');
    try { const g = grantRole(org, userKey, roleId, clean, { by: session.userKey }); record('grant_added', session, 'assign', userKey, { roleId, scope: clean }); return g; }
    catch (e) { record('admin_refused', session, 'assign', userKey, { rule: 'grant-refused', message: String(e.message).slice(0, 200) }); throw new AdminRefused('grant-refused', e.message); }
  };
  /**
   * A grant on one client, made by someone who holds 'assign' on that client. The scope is the route's client, never the body's: a
   * client-scoped manager must not be able to hand out an organization-wide role through the client route.
   */
  const grantOnClient = (session, { clientId, userKey, roleId }) => {
    const org = registry.orgFor(session); const user = registry.userFor(session);
    if (typeof clientId !== 'string' || !(org.clients ?? []).some((c) => c.id === clientId)) throw new AdminRefused('unknown-client', 'No such client in this organization.');
    const d = evaluate(org, user.userKey, 'assign', { orgId: org.id, clientId });
    if (!d.allowed) { audit.append({ event: 'admin_refused', actor: session.userKey, action: 'assign', target: clientId, outcome: 'refused', detail: { rule: d.rule } }); throw new AdminRefused('forbidden', 'This action needs assign on this client.'); }
    const scope = { level: 'client', id: clientId };
    try { const g = grantRole(org, userKey, roleId, scope, { by: session.userKey }); record('grant_added', session, 'assign', userKey, { roleId, scope }); return g; }
    catch (e) { record('admin_refused', session, 'assign', userKey, { rule: 'grant-refused', message: String(e.message).slice(0, 200) }); throw new AdminRefused('grant-refused', e.message); }
  };

  const revoke = (session, { grantId }) => {
    const { org } = ctx(session, 'assign');
    const g = org.grants.find((x) => x.id === grantId);
    if (!g) throw new AdminRefused('no-grant', 'No such grant.');
    const rank = org.roles.find((r) => r.id === g.roleId)?.rank ?? 0;
    if (rank >= ROLE_TEMPLATES.super_admin.rank && ownerCount(org) <= 1) { record('admin_refused', session, 'assign', grantId, { rule: 'last-owner' }); throw new AdminRefused('last-owner', 'This is the last organization owner. Revoking it would lock the organization out.'); }
    try { const out = revokeRole(org, grantId, { by: session.userKey }); record('grant_revoked', session, 'assign', grantId, { userId: g.userId, roleId: g.roleId }); return out; }
    catch (e) { record('admin_refused', session, 'assign', grantId, { rule: 'revoke-refused', message: String(e.message).slice(0, 200) }); throw new AdminRefused('revoke-refused', e.message); }
  };

  return { addUser, addTeam, addClient, assignClient, createRole, grant, grantOnClient, revoke };
}
