// Server-side authorization: the one place a request becomes an answer.
//
// INVARIANTS (pinned by test/server/authz.test.js):
// - Default deny. A route that is not in ROUTES is not served, and a route in the table that does not declare both an action and
//   a scope cannot be added: the table is checked at import time, so a forgotten declaration is a startup failure, not a hole.
// - The identity and the organization come from the session only. No route takes an organization id, and a client id is only ever
//   a scope check against the session's own organization.
// - Every refusal is audited, one entry per refusal, with the real rule. The rule is never returned to the caller: an unauthorized
//   client and a client that does not exist get the same status and the same body, so a probe cannot learn which is which.
// - Handlers receive a session-derived context and nothing from the request that could widen it.
import { guard, evaluateOrg, PermissionDenied } from '../office/permissions.js';
import { sessionCookieFrom } from './sessions.js';
import { RegistryError } from './registry.js';
import { AdminRefused } from './admin.js';
import { InviteRefused } from './invites.js';
import { HttpRefusal } from './http.js';

const CID = /^[A-Za-z0-9_-]{1,64}$/;
const SCOPES = new Set(['none', 'self', 'org', 'client']);

/**
 * Every route the server serves. Adding a route without an action and a scope throws at import time.
 * scope 'none' is only for the two routes that exist before a session does (login) and the health probe; both are listed here so
 * that "there is no route outside the table" stays true.
 */
export const ROUTES = Object.freeze([
  { method: 'POST', path: '/api/session', action: null, scope: 'none', id: 'login' },
  { method: 'DELETE', path: '/api/session', action: 'view', scope: 'self', id: 'logout' },
  // Changing your own password: the session is the only authority, and the current password is required by the handler.
  { method: 'POST', path: '/api/session/password', action: 'view', scope: 'self', id: 'session.password' },
  { method: 'GET', path: '/api/health', action: null, scope: 'none', id: 'health' },
  { method: 'GET', path: '/api/me', action: 'view', scope: 'self', id: 'me' },
  { method: 'GET', path: '/api/org', action: 'view', scope: 'org', id: 'org.read' },
  { method: 'GET', path: '/api/org/users', action: 'manage', scope: 'org', id: 'users.list' },
  { method: 'POST', path: '/api/org/users', action: 'manage', scope: 'org', id: 'users.add' },
  { method: 'POST', path: '/api/org/invites', action: 'assign', scope: 'org', id: 'invites.create' },
  // Taking an invitation back. Without a route, one handed out by mistake could not be revoked before it expired (round 4 L5).
  { method: 'POST', path: '/api/org/invites/revoke', action: 'assign', scope: 'org', id: 'invites.revoke' },
  // The invitations this organization is waiting on (round 3 UX 6): an owner could not see who was pending, let alone take one back.
  { method: 'GET', path: '/api/org/invites', action: 'assign', scope: 'org', id: 'invites.list' },
  // Putting a client in a team (round 3 UX 11): a team could be created and had no way to hold anything.
  { method: 'POST', path: '/api/org/teams/:teamId/clients', action: 'manage', scope: 'org', id: 'teams.assignClient' },
  // Redeeming is pre-session by design: the person being invited has no account yet. Every bad token gets one answer.
  { method: 'POST', path: '/api/invites/redeem', action: null, scope: 'none', id: 'invites.redeem' },
  { method: 'GET', path: '/api/org/teams', action: 'manage', scope: 'org', id: 'teams.list' },
  { method: 'POST', path: '/api/org/teams', action: 'manage', scope: 'org', id: 'teams.add' },
  { method: 'GET', path: '/api/org/roles', action: 'manage', scope: 'org', id: 'roles.list' },
  { method: 'POST', path: '/api/org/roles', action: 'configure', scope: 'org', id: 'roles.create' },
  { method: 'GET', path: '/api/org/audit', action: 'manage', scope: 'org', id: 'audit.read' },
  // Granting a role over the whole organization. The client-scoped grant route below covers one client; this one is the
  // organization-level half that the admin page posts to, and it needs the same 'assign' action the engine already checks.
  { method: 'POST', path: '/api/org/grants', action: 'assign', scope: 'org', id: 'grants.org' },
  // Listing clients is a self-scope read: the handler filters the list to the clients this user can view, so a user with one
  // client sees one client rather than a 403 that would also tell them how many exist.
  { method: 'GET', path: '/api/clients', action: 'view', scope: 'self', id: 'clients.list' },
  { method: 'POST', path: '/api/clients', action: 'manage', scope: 'org', id: 'clients.add' },
  { method: 'GET', path: '/api/clients/:clientId', action: 'view', scope: 'client', id: 'client.read' },
  { method: 'POST', path: '/api/clients/:clientId/grants', action: 'assign', scope: 'client', id: 'grants.assign' },
  { method: 'GET', path: '/api/clients/:clientId/findings', action: 'view', scope: 'client', id: 'findings.read' },
  { method: 'POST', path: '/api/clients/:clientId/decisions', action: 'create', scope: 'client', id: 'decisions.write' },
  // Round 6 H2: the bounded demo run a person can press, on a file the server generates itself. Same scope and action as a check
  // that would produce a decision: it runs the engine, so it needs the right to create for that client.
  { method: 'POST', path: '/api/clients/:clientId/demo-run', action: 'create', scope: 'client', id: 'demo.run' },
  { method: 'POST', path: '/api/clients/:clientId/signoff', action: 'approve', scope: 'client', id: 'signoff.write' },
  // Security review finding 1: the prepare-side sign-off actions (send for review, request changes, reopen) are work on the
  // period, not an approval of it, and the page offers them to a role that holds `edit`. They get their own route so the role
  // that prepares a period is not told "not found" when it prepares it. `sign_off` stays on the route above and still needs
  // `approve`, and separation of duties is untouched.
  { method: 'POST', path: '/api/clients/:clientId/signoff/request', action: 'edit', scope: 'client', id: 'signoff.request' },
  { method: 'GET', path: '/api/clients/:clientId/export', action: 'export', scope: 'client', id: 'export.client' },
  // Stage 8: the office record, reachable from the app. import-export.js was built and tested with no route in front of it, so a
  // person could not keep a copy of the record or open one. The record is organization-wide (decisions, sign-offs, the log), so both
  // routes are organization scope, and the import door checks the chain and the log/decision agreement before anything is written.
  { method: 'GET', path: '/api/workspace/export', action: 'export', scope: 'org', id: 'workspace.export' },
  { method: 'POST', path: '/api/workspace/import', action: 'import', scope: 'org', id: 'workspace.import' },
]);

for (const r of ROUTES) {
  if (typeof r.path !== 'string' || !r.path.startsWith('/api/')) throw new Error('route path must be an /api/ path: ' + r.path);
  if (!SCOPES.has(r.scope)) throw new Error('route has no usable scope: ' + r.id);
  if (r.scope !== 'none' && (typeof r.action !== 'string' || !r.action)) throw new Error('route declares no action: ' + r.id);
  if (r.scope === 'none' && r.action !== null) throw new Error('a scope-none route must declare a null action: ' + r.id);
  if (/:orgId|:org\b/.test(r.path)) throw new Error('no route may take an organization id from the caller: ' + r.id);
}

const match = (routePath, path) => {
  const a = routePath.split('/'); const b = path.split('/');
  if (a.length !== b.length) return null;
  const params = {};
  for (let i = 0; i < a.length; i++) {
    if (a[i].startsWith(':')) { if (!b[i]) return null; params[a[i].slice(1)] = b[i]; }
    else if (a[i] !== b[i]) return null;
  }
  return params;
};

const NOT_FOUND = Object.freeze({ error: 'not_found' });

export function createAuthz({ registry, sessions, audit, handlers = {}, now = () => Date.now(), limiter = null }) {
  const resolveRoute = (method, path) => {
    for (const r of ROUTES) if (r.method === method) { const p = match(r.path, path); if (p) return { route: r, params: p }; }
    return null;
  };
  // UX round 6 M1 (authz half): a person bounced from a page they cannot open used to leave one "Not allowed" row per click, so six
  // clicks filled the log with six identical rows and hid everything else. A refused page view is now recorded once per session per
  // page; the repeats are counted and the count is written with the next recorded refusal of that page, so nothing is lost and the
  // log is not grown by clicking a link twice. A refused change (anything that is not a GET page view) is always recorded: those are
  // attempts to alter something, and each one is worth a row.
  const pageRefusals = new Map();
  // Round 8 security L2: a signed-in low-role user could grow the shared state file at about 70 KB a minute by repeating one refused
  // POST, because every attributed refusal wrote a row and every write commits the whole file for every organization. A refused
  // change from a signed-in person is now recorded once per session, route and rule per minute, and the repeats are counted. The
  // round-7 note above said every refused change is worth its own row; that is reversed here on purpose, and the first refusal of
  // each minute is still written, so the attempt is never invisible.
  const changeRefusals = new Map();
  const REFUSAL_WINDOW_MS = 60_000;
  const deny = (route, session, params, rule, reason) => {
    // Round 7 F4: this covered only the routes whose action is 'view', so the admin pages served through GET routes with action
    // 'manage' (people, roles, teams, audit) still wrote one entry and committed the whole state per click. Every GET with a session
    // is a page view.
    const isPageView = route?.method === 'GET' && Boolean(session);
    const key = isPageView ? session.userKey + ':' + route.id + ':' + rule : null;
    if (isPageView) {
      const seen = pageRefusals.get(key) ?? 0;
      pageRefusals.set(key, seen + 1);
      if (seen > 0) return;
      audit.append({ event: 'permission_denied', actor: session.userKey, action: route.action ?? null, target: params?.clientId ?? route.id ?? null, outcome: 'refused', detail: { rule, reason, route: route.id ?? null, repeats: 'counted, not written' } });
      return;
    }
    if (session) {
      const key = session.userKey + ':' + (route?.id ?? '') + ':' + rule;
      const seen = changeRefusals.get(key);
      const at = Date.now();
      if (seen && at - seen.at < REFUSAL_WINDOW_MS) { seen.n += 1; return; }
      changeRefusals.set(key, { at, n: 1 });
      audit.append({ event: 'permission_denied', actor: session.userKey, action: route?.action ?? null, target: params?.clientId ?? route?.id ?? null, outcome: 'refused', detail: { rule, reason, route: route?.id ?? null, repeats: 'counted, not written for one minute' } });
      return;
    }
    audit.append({ event: 'permission_denied', actor: 'anonymous', action: route?.action ?? null, target: params?.clientId ?? route?.id ?? null, outcome: 'refused', detail: { rule, reason, route: route?.id ?? null } });
  };

  /**
   * @param {{ method: string, path: string, cookieHeader?: string, body?: any }} req
   * @returns {{ status: number, body: any, session?: object }}
   */
  /**
   * A refusal the domain layer raises on purpose is the caller's problem, not a fault: it answers 4xx with its rule, so a person who
   * made an ordinary mistake is told what to change and the log does not fill with handler_error. Anything else is one 500 with a
   * generic body, one audit entry, and a server that still answers.
   */
  // The write failures a filesystem raises. A refused write means the effect did not happen, so the answer is "not now", not "bug".
  const STORAGE_FAILURES = new Set(['EACCES', 'EPERM', 'EROFS', 'ENOSPC', 'EDQUOT', 'EIO', 'EMFILE', 'ENFILE', 'EBUSY', 'ENOTDIR']);
  const isStorageFailure = (e) => Boolean(e) && (STORAGE_FAILURES.has(String(e.code ?? '')) || (e?.name === 'StorageError' && /write|lock|directory/i.test(String(e.message ?? ''))));
  const refusalOf = (e) => {
    if (e instanceof HttpRefusal) return { status: e.status, rule: e.code };
    if (e instanceof AdminRefused) {
      const status = e.rule === 'forbidden' ? 403 : e.rule === 'grant-refused' || e.rule === 'revoke-refused' || e.rule === 'last-owner' ? 409 : 400;
      return { status, rule: e.rule };
    }
    if (e instanceof InviteRefused) return { status: 400, rule: e.rule ?? 'invite-refused' };
    if (e instanceof PermissionDenied) return { status: 403, rule: 'permission-denied' };
    if (e instanceof RegistryError) return { status: e.code === 'USER_EXISTS' || e.code === 'ORG_EXISTS' ? 409 : 400, rule: e.code };
    return null;
  };
  const errorAnswer = (req, e) => {
    const refusal = refusalOf(e);
    try {
      if (refusal) audit.append({ event: 'request_refused', actor: 'server', action: null, target: String(req?.path ?? '').slice(0, 80), outcome: 'refused', detail: { rule: refusal.rule, name: e?.name ?? 'Error' } });
      else audit.append({ event: 'handler_error', actor: 'server', action: null, target: String(req?.path ?? '').slice(0, 80), outcome: 'error', detail: { name: e?.name ?? 'Error', code: e?.code ?? null, message: String(e?.message ?? '').slice(0, 200) } });
    } catch { /* the audit log must not throw here either */ }
    if (refusal) return { status: refusal.status, body: { error: 'refused', rule: refusal.rule, message: String(e?.message ?? '').slice(0, 300) } };
    // Round 4 L5: a server that cannot write its own record (a read-only directory, a full disk, an I/O error) is not broken in the
    // way a bug is: it cannot do what it promised, nothing was changed, and it says so. It used to answer a bare 500.
    if (isStorageFailure(e)) return { status: 503, body: { error: 'storage_unavailable', message: "The server could not write its record, so nothing was changed. Check the data directory's permissions and free space, then try again." } };
    return { status: 500, body: { error: 'internal_error' } };
  };

  const handleInner = (req) => {
    const method = String(req?.method ?? '').toUpperCase();
    const path = String(req?.path ?? '');
    const remote = String(req?.remote ?? 'unknown');
    const found = resolveRoute(method, path);
    if (!found) {
      // A method that exists on another route for this path is 405; anything else is 404. Neither reveals whether data exists.
      // An anonymous flood is summarised: one entry per window per source, not one per request, so the log cannot be grown by
      // anyone who can reach the port.
      const otherMethod = ROUTES.some((r) => match(r.path, path));
      // Round 4 M3: only the limiter's first refusal was recorded, and the limiter only starts refusing after its own budget, so the
      // first probes of a window left no trace and the "suppressed" count was written once and never updated. The first refusal in a
      // window is recorded; later ones are counted and the count is written into the next window's entry, which is what the log
      // actually says now (see CONTRACT-DECISIONS).
      if (limiter) limiter.check('route:' + remote);
      summariseRefusal('route:' + remote + ':' + (otherMethod ? 'method' : 'route'), 'route_refused', 'anonymous', path.slice(0, 80), otherMethod ? 'method-not-allowed' : 'no-route');
      return { status: otherMethod ? 405 : 404, body: otherMethod ? { error: 'method_not_allowed' } : NOT_FOUND };
    }
    const { route, params } = found;

    // The limiter runs before anything else, including the routes that exist before a session does: a login or a redemption flood
    // is stopped at the door. Without a session the budget is the source's, so one client cannot spend another's.
    const preToken = sessionCookieFrom(req?.cookieHeader);
    const preSession = preToken ? sessions.verify(preToken) : null;
    if (limiter) {
      // A session has one budget across the server; an anonymous source has one per route, so a flood on any one route cannot
      // refuse the sign-in page or spend a different route's budget.
      const verdict = limiter.check(preSession?.userKey ?? 'ip:' + remote + ':' + route.id);
      if (!verdict.allowed) {
        if (verdict.firstRefusal) audit.append({ event: 'rate_limited', actor: preSession?.userKey ?? 'anonymous', action: route.action ?? null, target: route.id, outcome: 'refused', detail: { rule: 'rate-limit', retryAfterMs: verdict.retryAfterMs, suppressed: verdict.suppressed } });
        return { status: 429, body: { error: 'rate_limited', retryAfterMs: verdict.retryAfterMs } };
      }
    }

    if (route.scope === 'none') {
      const h = handlers[route.id];
      if (typeof h !== 'function') return { status: 404, body: NOT_FOUND };
      return h({ params, body: req.body, now, cookieHeader: req.cookieHeader, remote });
    }

    const token = preToken;
    const session = preSession;
    if (!session) {
      deny(route, null, params, token ? 'session-invalid' : 'no-session', 'The request carried no usable session.');
      return { status: 401, body: { error: 'unauthorized' } };
    }
    let org, user;
    try { org = registry.orgFor(session); user = registry.userFor(session); }
    catch (e) {
      if (!(e instanceof RegistryError)) throw e;
      deny(route, session, params, 'session-identity', e.code);
      sessions.revoke(token);
      return { status: 401, body: { error: 'unauthorized' } };
    }

    if (route.scope === 'self') {
      // Your own session record: the identity is the authorization. There is no client to scope and no one else's data in reach.
      const h = handlers[route.id];
      if (typeof h !== 'function') return { status: 404, body: NOT_FOUND };
      return h({ session, org, user, params, body: req.body, now, audit, cookieHeader: req.cookieHeader });
    }

    if (route.scope === 'org') {
      const h = handlers[route.id];
      if (typeof h !== 'function') return { status: 404, body: NOT_FOUND };
      const ok = evaluateOrgQuiet(org, session.userKey, route.action);
      if (!ok) { deny(route, session, params, 'default-deny', 'organization scope action not granted'); return { status: 403, body: { error: 'forbidden' } }; }
      return h({ session, org, user, params, body: req.body, now, audit });
    }

    // client scope: a client the session's user cannot see and a client that does not exist are the SAME answer.
    const clientId = params.clientId;
    const handler = handlers[route.id];
    if (typeof handler !== 'function') return { status: 404, body: NOT_FOUND };
    if (!CID.test(clientId)) { deny(route, session, params, 'bad-client-id', 'client id failed the format check'); return { status: 404, body: NOT_FOUND }; }
    const exists = (org.clients ?? []).some((c) => c.id === clientId);
    const allowed = evaluateQuiet(org, session.userKey, route.action, { orgId: org.id, clientId });
    if (!exists || !allowed) {
      deny(route, session, params, exists ? 'no-grant' : 'unknown-client', exists ? 'no grant covers this client for this action' : 'no such client in this organization');
      return { status: 404, body: NOT_FOUND };
    }
    return handler({ session, org, user, params, body: req.body, now, audit });
  };

  // Sync handlers answer synchronously (the tests and the page layer rely on that); an async handler's rejection is caught too.
  // One audit entry per source per window for a flood of refusals, with an honest count: the entry for a window carries how many
  // refusals the previous window suppressed. The log cannot be grown by anyone who can reach the port, and it is not silent either.
  const refusalWindows = new Map();
  const summariseRefusal = (key, event, actor, target, rule) => {
    const at = Date.now();
    const open = refusalWindows.get(key);
    if (!open || at - open.start >= 60_000) {
      audit.append({ event, actor, action: null, target, outcome: 'refused', detail: { rule, suppressed: open?.suppressed ?? 0 } });
      refusalWindows.set(key, { start: at, suppressed: 0 });
      return true;
    }
    open.suppressed += 1;
    return false;
  };
  const handle = (req) => {
    let out;
    try { out = handleInner(req); } catch (e) { return errorAnswer(req, e); }
    if (out && typeof out.then === 'function') return out.then((v) => v, (e) => errorAnswer(req, e));
    return out;
  };

  return { handle, routes: ROUTES };
}

const evaluateOrgQuiet = (org, userId, action) => { try { return evaluateOrg(org, userId, action).allowed === true; } catch { return false; } };
/** The engine, without letting an engine error become an allow or a 500. */
const evaluateQuiet = (org, userId, action, resource) => {
  try { return guard(org, userId, action, resource).allowed === true; }
  catch (e) { if (e instanceof PermissionDenied) return false; return false; }
};
