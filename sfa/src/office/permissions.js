// Permission engine (mandate Part 6). Pure model and evaluator: organizations, teams, users, clients, roles, grants.
//
// INVARIANTS (pinned by test/office/permissions.test.js PE-1..PE-17 and the adversarial suite test/office/adv-permissions.test.js):
// - Default deny: no role means no action. An unknown action, an unknown client, a missing organization id and a record from
//   another organization are all denied, never allowed by omission.
// - Deny beats allow: an explicit deny on any applicable grant wins over any allow in any applicable scope.
// - Scope chain: an org-level grant covers every client; a team-level grant covers the clients assigned to that team;
//   a client-level grant covers that client only. A resource with no client is covered by no role.
// - Tenant isolation: the organization must have an id, and the client id must exist in that organization.
// - No escalation: granting and revoking both require a named granter who holds `assign` at a scope covering the target and
//   who outranks the role involved. Nobody grants themselves. A grant with no options at all is the setup path (the system
//   seeding an organization); a grant whose `by` is present but empty or undefined fails closed.
// - Revocation is immediate: evaluate reads the current grants every call and keeps no session cache.
// - Separation of duties: approving a record you created is denied unless one of your applicable grants carries `self_approve`.
//   The comparison is trimmed and case-insensitive, and the answer never depends on grant order.
// - Read-only and clock-free: evaluate never mutates the organization and never reads a clock.
// - Every decision carries { allowed, rule, reason } so the caller can explain a refusal and record it.

export const ACTIONS = Object.freeze(['view', 'create', 'edit', 'delete', 'approve', 'export', 'import', 'manage', 'assign', 'configure']);
const KNOWN = new Set(ACTIONS);

/** The seven starting roles. Each is a template; an organization may add custom roles with any subset of actions. */
export const ROLE_TEMPLATES = Object.freeze({
  super_admin: { rank: 100, actions: [...ACTIONS], scope: 'org' },
  org_admin: { rank: 80, actions: ['view', 'create', 'edit', 'delete', 'approve', 'export', 'import', 'manage', 'assign', 'configure'], scope: 'org' },
  finance_manager: { rank: 60, actions: ['view', 'create', 'edit', 'approve', 'export'], scope: 'client' },
  accountant: { rank: 50, actions: ['view', 'create', 'edit'], scope: 'client' },
  reviewer: { rank: 40, actions: ['view', 'approve'], scope: 'client' },
  auditor: { rank: 40, actions: ['view', 'export'], scope: 'client' },
  viewer: { rank: 10, actions: ['view'], scope: 'client' },
});

const bad = (m) => { const e = new TypeError('permissions: ' + m); e.code = 'PERMISSIONS_INPUT'; return e; };
const denied = (rule, reason) => ({ allowed: false, rule, reason });
const isPlainObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
/** True only for an options object carrying its OWN exact lowercase `by` key. {By:...}, {granter:...} and arrays are not a granter. */
const ownBy = (o) => isPlainObject(o) && Object.prototype.hasOwnProperty.call(o, 'by');
const isText = (v) => typeof v === 'string' && v.trim().length > 0;
const norm = (v) => String(v ?? '').trim().toLowerCase();
/** Two ids are the same identity when they agree after the same cleaning a stored label gets (control characters, whitespace, length). */
const sameIdentity = (a, b) => {
  const clean = (v) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 80).toLowerCase();
  return clean(a) === clean(b);
};

export function createOrg({ id, name } = {}) {
  if (!isText(id) || !isText(name)) throw bad('an organization needs an id and a name');
  return { id, name, grantSeq: 0, users: [], teams: [], clients: [], grants: [], roles: Object.entries(ROLE_TEMPLATES).map(([rid, t]) => ({ id: rid, name: rid, actions: [...t.actions], rank: t.rank, scope: t.scope, template: true })) };
}
export function addUser(org, { id, name } = {}) {
  if (!isText(id) || !isText(name)) throw bad('a user needs an id and a name');
  // Two ids that differ only by surrounding whitespace or letter case are one identity to a human, so the second is refused:
  // a look-alike account is how an impostor gets a write attributed to someone else.
  if (id !== id.trim()) throw bad('a user id cannot start or end with whitespace (it would read as another user)');
  if (org.users.some((u) => norm(u.id) === norm(id))) throw bad('a user with that id already exists');
  const u = { id, name }; org.users.push(u); return u;
}
export function addTeam(org, { id, name } = {}) {
  if (!isText(id) || !isText(name)) throw bad('a team needs an id and a name');
  if (org.teams.some((t) => t.id === id)) throw bad('a team with that id already exists');
  const t = { id, name, clientIds: [] }; org.teams.push(t); return t;
}
export function addClient(org, { id, name } = {}) {
  if (!isText(id) || !isText(name)) throw bad('a client needs an id and a name');
  if (org.clients.some((c) => c.id === id)) throw bad('a client with that id already exists');
  const c = { id, name }; org.clients.push(c); return c;
}
export function assignClient(org, teamId, clientId) {
  const t = org.teams.find((x) => x.id === teamId); if (!t) throw bad('no such team');
  if (!org.clients.some((c) => c.id === clientId)) throw bad('no such client');
  if (!t.clientIds.includes(clientId)) t.clientIds.push(clientId);
  return t;
}

const roleOf = (org, roleId) => org.roles.find((r) => r.id === roleId) ?? null;

/** Does a grant's scope cover a target scope (which may be org, team or client)? */
function coversScope(org, grantScope, target) {
  if (!grantScope || !target) return false;
  if (grantScope.level === 'org') return true;
  if (grantScope.level === 'team') {
    if (target.level === 'team') return grantScope.id === target.id;
    if (target.level === 'client') { const t = org.teams.find((x) => x.id === grantScope.id); return Boolean(t && t.clientIds.includes(target.id)); }
    return false;
  }
  if (grantScope.level === 'client') return target.level === 'client' && grantScope.id === target.id;
  return false;
}
/** Highest rank among this user's grants that cover the target scope. */
function rankCovering(org, userId, target) {
  return org.grants.filter((g) => g.userId === userId && coversScope(org, g.scope, target))
    .reduce((m, g) => Math.max(m, roleOf(org, g.roleId)?.rank ?? 0), 0);
}
/** Does this user hold an action at a scope covering the target, without an explicit deny there? */
function holdsAt(org, userId, action, target) {
  return org.grants.some((g) => g.userId === userId && coversScope(org, g.scope, target)
    && !(g.deny ?? []).includes(action) && (roleOf(org, g.roleId)?.actions ?? []).includes(action));
}
/**
 * Do two scopes touch at all? A grant at org scope touches everything; a team touches its clients; a client touches itself.
 * A restriction must be read against every scope that OVERLAPS the target, not only the scopes that cover it: otherwise a deny
 * of `assign` on one client is sidestepped by granting at team or org scope, which reaches the same client from above.
 */
function overlaps(org, a, b) { return coversScope(org, a, b) || coversScope(org, b, a); }
/** Is an action explicitly denied to this user by ANY grant that overlaps the target scope? Deny wins, as in evaluate. */
function deniedAt(org, userId, action, target) {
  return org.grants.some((g) => g.userId === userId && overlaps(org, g.scope, target) && (g.deny ?? []).includes(action));
}
function requireGranter(org, by, target, role, verb) {
  if (!isText(by)) throw new Error(`permissions: not allowed: ${verb} needs a named user; a missing session user is not a system grant`);
  if (!org.users.some((u) => u.id === by)) throw new Error(`permissions: not allowed: ${verb} by a user who is not in this organization`);
  if (!holdsAt(org, by, 'assign', target)) throw new Error(`permissions: not allowed: the user does not hold "assign" at that scope`);
  if (deniedAt(org, by, 'assign', target)) throw new Error('permissions: not allowed: "assign" is explicitly denied to this user at that scope, and a deny always wins');
  if (!(rankCovering(org, by, target) > (role?.rank ?? Infinity))) throw new Error('permissions: not allowed: the user cannot grant or revoke a role at or above their own rank (escalation)');
}

/** Grant a role. With no options this is the setup path (the system seeding an organization). */
/**
 * Seed a grant. This is the system bootstrap: it is the ONLY way to create a grant without a named granter, it is a separate
 * function rather than a shape of `opts`, and no request handler should call it. A seed may carry a deny list.
 */
export function seedGrant(org, userId, roleId, scope = { level: 'client' }, { deny = [] } = {}) {
  return makeGrant(org, userId, roleId, scope, { deny }, null);
}
/** Grant a role on behalf of a named user. `opts` must name the granter under the exact key "by"; anything else fails closed. */
export function grantRole(org, userId, roleId, scope = { level: 'client' }, opts) {
  if (opts === undefined) return makeGrant(org, userId, roleId, scope, {}, null); // setup path: no fifth argument at all
  if (!isPlainObject(opts)) throw bad('options must be a plain object');
  if (!ownBy(opts)) throw new Error('permissions: not allowed: a grant with options must name its user under the exact key "by"; an unnamed call cannot create a grant (use seedGrant only for bootstrap)');
  return makeGrant(org, userId, roleId, scope, { deny: opts.deny }, opts.by);
}
function makeGrant(org, userId, roleId, scope, { deny = [] }, by) {
  const role = roleOf(org, roleId);
  if (!role) throw bad('no such role: ' + roleId);
  if (!org.users.some((u) => u.id === userId)) throw bad('no such user: ' + userId);
  if (!scope || !['org', 'team', 'client'].includes(scope.level)) throw bad('scope level must be org, team or client');
  if (scope.level === 'team' && !org.teams.some((t) => t.id === scope.id)) throw bad('no such team for that scope');
  if (scope.level === 'client' && !org.clients.some((c) => c.id === scope.id)) throw bad('no such client for that scope');
  if (!Array.isArray(deny)) throw bad('deny must be an array of actions');
  for (const d of deny) if (!KNOWN.has(d)) throw bad('a deny names an unknown action: ' + d);
  if (by !== null) {
    if (by === userId) throw new Error('permissions: not allowed: a user cannot grant a role to themselves (escalation)');
    requireGranter(org, by, scope, role, 'a grant');
  }
  org.grantSeq = Math.max(Number(org.grantSeq) || 0, org.grants.reduce((m, g) => Math.max(m, Number(String(g.id).replace(/^g-/, '')) || 0), 0)) + 1;
  const g = { id: 'g-' + org.grantSeq, userId, roleId, scope: { ...scope }, deny: [...deny] };
  if (by !== null) { g.imposedBy = by; g.imposedAtRank = rankCovering(org, by, scope); }
  org.grants.push(g); return g;
}
export function revokeRole(org, grantId, opts) {
  const i = org.grants.findIndex((g) => g.id === grantId);
  if (i < 0) throw bad('no such grant: ' + grantId);
  const g = org.grants[i];
  if (opts !== undefined && !isPlainObject(opts)) throw bad('options must be a plain object');
  const named = ownBy(opts);
  if (opts !== undefined && !named) throw new Error('permissions: not allowed: a revoke needs a named user under the exact key "by"');
  if (named) {
    requireGranter(org, opts.by, g.scope, roleOf(org, g.roleId), 'a revoke');
    if ((g.deny ?? []).length) {
      if (opts.by === g.userId) throw new Error('permissions: not allowed: a user cannot lift a restriction placed on themselves');
      const atRank = Number.isFinite(g.imposedAtRank) ? g.imposedAtRank : rankCovering(org, g.imposedBy, g.scope);
      if (g.imposedBy && opts.by !== g.imposedBy && !(rankCovering(org, opts.by, g.scope) > atRank)) {
        throw new Error('permissions: not allowed: lifting a restriction needs the user who placed it, or someone who outranks them');
      }
    }
  } else if ((g.deny ?? []).length) throw new Error('permissions: not allowed: a restriction cannot be lifted without a named user');
  org.grants.splice(i, 1); return g;
}

/** The one decision function. Every request path asks this; the UI never decides anything. */
export function evaluate(org, userId, action, resource = {}) {
  if (!KNOWN.has(action)) return denied('unknown-action', 'That action is not part of this system, so it is denied.');
  if (!org || typeof org !== 'object' || !isText(org.id) || !Array.isArray(org.users) || !Array.isArray(org.clients) || !Array.isArray(org.grants) || !Array.isArray(org.roles) || !Array.isArray(org.teams)) return denied('no-organization', 'No complete organization is loaded, so nothing is allowed.');
  if (!resource || typeof resource !== 'object' || Array.isArray(resource)) return denied('no-resource', 'No readable record was named, so nothing is allowed.');
  if (resource.orgId !== org.id) return denied('other-tenant', 'This record belongs to another organization. Access across organizations is denied.');
  if (!isText(resource.clientId) || !org.clients.some((c) => c.id === resource.clientId)) return denied('unknown-client', 'That client does not exist in this organization, so no role covers it. Records from another organization are denied.');
  if (!isText(userId) || !org.users.some((u) => u.id === userId)) return denied('no-user', 'No such user in this organization. Default deny.');

  const applicable = org.grants.filter((g) => g.userId === userId && coversScope(org, g.scope, { level: 'client', id: resource.clientId }));
  if (!applicable.length) return denied('default-deny', 'This user holds no role that covers that client. Default deny.');

  // Deny wins, in any applicable scope.
  for (const g of applicable) if ((g.deny ?? []).includes(action)) return denied('explicit-deny', 'A role of this user explicitly denies that action here, and a deny always wins.');

  const allowing = applicable.filter((g) => (roleOf(org, g.roleId)?.actions ?? []).includes(action));
  if (!allowing.length) return denied('no-grant', 'No role of this user grants that action on this client.');

  if (action === 'approve' && resource.createdBy !== undefined && sameIdentity(resource.createdBy, userId)) {
    const canSelf = allowing.some((g) => (roleOf(org, g.roleId)?.actions ?? []).includes('self_approve'));
    if (!canSelf) return denied('separation-of-duties', 'This record was created by the same person asking to approve it. Approving your own work needs an explicit self-approval permission.');
  }
  const g = allowing[0], role = roleOf(org, g.roleId);
  return { allowed: true, rule: `allow:${role.id}@${g.scope.level}`, reason: `Granted by the ${role.name} role at ${g.scope.level} scope.` };
}

/**
 * The organization-scope decision, beside the client-scope one. Some actions are about the organization itself (reading it,
 * adding a client, managing users, changing a role, reading the audit log) and there is no client to name. Asking evaluate()
 * for those would have to invent a client id, so this is a separate, explicit function: a grant only covers an organization
 * action when the grant's own scope is the organization, a deny still wins, and everything else is default deny.
 */
export function evaluateOrg(org, userId, action) {
  if (!KNOWN.has(action)) return denied('unknown-action', 'That action is not part of this system, so it is denied.');
  if (!org || typeof org !== 'object' || !isText(org.id) || !Array.isArray(org.users) || !Array.isArray(org.grants) || !Array.isArray(org.roles)) return denied('no-organization', 'No complete organization is loaded, so nothing is allowed.');
  if (!isText(userId) || !org.users.some((u) => u.id === userId)) return denied('no-user', 'No such user in this organization. Default deny.');
  const applicable = org.grants.filter((g) => g.userId === userId && g.scope?.level === 'org');
  if (!applicable.length) return denied('default-deny', 'This user holds no organization-level role. Default deny.');
  for (const g of applicable) if ((g.deny ?? []).includes(action)) return denied('explicit-deny', 'A role of this user explicitly denies that action for the organization, and a deny always wins.');
  const allowing = applicable.filter((g) => (roleOf(org, g.roleId)?.actions ?? []).includes(action));
  if (!allowing.length) return denied('no-grant', 'No organization-level role of this user grants that action.');
  const g = allowing[0], role = roleOf(org, g.roleId);
  return { allowed: true, rule: `allow:${role.id}@org`, reason: `Granted by the ${role.name} role at organization scope.` };
}

/** The enforcement point for a request path: allow, or throw with the rule and reason so the caller can log and explain. */
export class PermissionDenied extends Error {
  constructor(decision) { super('permissions: ' + decision.reason); this.name = 'PermissionDenied'; this.code = 'PERMISSION_DENIED'; this.rule = decision.rule; this.reason = decision.reason; }
}
export function guard(org, userId, action, resource) {
  const d = evaluate(org, userId, action, resource);
  if (!d.allowed) throw new PermissionDenied(d);
  return d;
}
