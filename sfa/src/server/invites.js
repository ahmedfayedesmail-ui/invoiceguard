// Invitations. An invite is the only way a second person joins an organization without the owner typing their password.
//
// INVARIANTS (pinned by test/server/invites.test.js):
// - The token is 32 random bytes; only its SHA-256 is stored. It expires in 24 hours and works once.
// - The role and the organization are fixed when the invite is created, by an inviter who holds 'assign' at that scope and
//   outranks the role. The redeem request cannot name a role or an organization.
// - The inviter's authority is re-checked at redemption: an inviter who was demoted or revoked in between cannot mint the grant.
// - An unknown, expired, revoked and already-used token give one identical answer.
// - Consumption is atomic under the writer queue, so two simultaneous redemptions create one user.
import { normaliseScope } from './scope.js';
import { randomBytes, createHash } from 'node:crypto';
import { hashPassword } from './credentials.js';
import { grantRole, evaluate, ROLE_TEMPLATES } from '../office/permissions.js';
import { count, agree } from '../contracts/plural.js';

const sha = (t) => createHash('sha256').update(String(t)).digest('hex');
const TTL = 24 * 60 * 60 * 1000;
export class InviteRefused extends Error { constructor(rule, message) { super(message); this.name = 'InviteRefused'; this.rule = rule; } }

export function createInvites({ registry, audit, credentials, sessions = null, now = () => Date.now() }) {
  const byHash = new Map(); // hash -> { orgId, displayId, roleId, scope, createdBy, expiresAt, usedAt, revokedAt }
  // Invitations were memory-only, so a restart invalidated every token an admin had just handed out.
  let queue = Promise.resolve();
  const run = (fn) => { const p = queue.then(fn, fn); queue = p.then(() => undefined, () => undefined); return p; };

  const create = (session, { displayId, roleId, scope = { level: 'org' } }) => {
    const org = registry.orgFor(session); registry.userFor(session);
    // A blank or 250 KB sign-in name used to mint a live token that could never be redeemed, or one nobody could read back (M5).
    const wanted = typeof displayId === 'string' ? displayId.trim() : '';
    if (!wanted) throw new InviteRefused('display-id-required', 'An invitation needs the name the person will sign in with.');
    if (wanted.length > 64) throw new InviteRefused('display-id-too-long', 'A sign-in name can be at most 64 characters.');
    // Round 3 UX 6: a sign-in name of "x y!" was accepted. A name with a space or punctuation is one a person cannot type reliably and
    // one that reads as a different person beside "xy"; the same rule the rest of the server uses for ids applies here.
    if (!/^[A-Za-z0-9._-]{1,64}$/.test(wanted)) throw new InviteRefused('bad-display-id', 'A sign-in name is 1 to 64 letters, digits, dot, dash or underscore: no spaces or punctuation.');
    // UX round 6 M3: a name that already has an account was invited anyway, the page handed out a link, and redeeming it said the
    // invitation cannot be used. Nothing was harmed, but the owner was told it worked. The refusal says what to do instead.
    if (registry.findByDisplay(wanted, org.id).length > 0) throw new InviteRefused('name-taken', 'That sign-in name already has an account in this organization. To change their role, use Give someone a role on the People page.');
    // Two live invitations for one name are two ways in with two roles, and the second one is never what the admin meant.
    const live = [...byHash.values()].some((r) => r.orgId === org.id && !r.usedAt && !r.revokedAt && now() < r.expiresAt && String(r.displayId).toLowerCase() === wanted.toLowerCase());
    if (live) throw new InviteRefused('already-invited', 'There is already a live invitation for that sign-in name. Revoke it first, or wait for it to expire.');
    const role = org.roles.find((r) => r.id === roleId);
    if (!role) throw new InviteRefused('no-role', 'No such role.');
    // Round 5 LOW: the scope was read as `scope.level === 'client' ? ... : { level: 'org' }`, so a caller could send the string "client"
    // and be told the invitation was created while the stored scope was something nobody had checked. It is a shape or it is refused.
    // Round 7 F3: the same rule as the grants and users routes now, from one function, so a malformed scope is refused here and there
    // with the same rule instead of one path refusing and another widening it.
    let target;
    try { target = normaliseScope(scope); }
    catch (e) { if (e && e.name === 'ScopeRefused') throw new InviteRefused('bad-scope', 'An invitation is for the whole organization or for one client.'); throw e; }
    // UX round 6 M4: an unknown client code was answered with "the form was not filled in completely" or a rank message. It is a
    // wrong client code, and the refusal says so.
    if (target.level === 'client' && !org.clients.some((c) => c.id === target.id)) throw new InviteRefused('unknown-client', 'There is no client with the code ' + target.id + ' in this organization.');
    if (target.level === 'client' && !evaluate(org, session.userKey, 'assign', { orgId: org.id, clientId: target.id }).allowed) {
      audit.append({ event: 'invite_refused', actor: session.userKey, action: 'assign', target: displayId, outcome: 'refused', detail: { rule: 'no-assign' } });
      throw new InviteRefused('no-assign', 'You do not hold assign at that scope.');
    }
    // Round 8 security L5: this took the highest rank across all of the inviter's grants, so an org-level role at rank 30 that also
    // held a client-scoped finance_manager grant at rank 60 could mint an org invitation for a rank-50 role that redeem then refused:
    // the admin was told it worked and the person could never use the link. The rank that counts is the one covering the scope the
    // invitation is for, which is exactly what redeem checks.
    const covers = (g) => (g.scope?.level === 'org' ? true : target.level === 'client' && g.scope?.id === target.id);
    const mine = org.grants.filter((g) => g.userId === session.userKey && covers(g)).reduce((m, g) => Math.max(m, org.roles.find((r) => r.id === g.roleId)?.rank ?? 0), 0);
    if (!(mine > (role.rank ?? Infinity))) { audit.append({ event: 'invite_refused', actor: session.userKey, action: 'assign', target: displayId, outcome: 'refused', detail: { rule: 'rank' } }); throw new InviteRefused('rank', 'You cannot invite someone into a role at or above your own.'); }
    const token = randomBytes(32).toString('base64url');
    byHash.set(sha(token), { orgId: org.id, displayId: wanted, roleId, scope: target, createdBy: session.userKey, expiresAt: now() + TTL, usedAt: null, revokedAt: null });
    audit.append({ event: 'invite_created', actor: session.userKey, action: 'assign', target: displayId, outcome: 'ok', detail: { roleId } });
    return { token, expiresAt: now() + TTL };
  };

  /**
   * A one-time token for a person who already exists, so an admin who adds someone can hand them a way in. It sets a password and
   * nothing else: the role is whatever the admin already granted, and the token names only a user key inside the inviter's org.
   */
  const createForExisting = (session, { userKey }) => {
    const org = registry.orgFor(session); registry.userFor(session);
    const target = registry.userFor({ userKey, orgId: org.id });
    if (!target || target.orgId !== org.id) throw new InviteRefused('no-user', 'No such person in this organization.');
    const mine = org.grants.filter((g) => g.userId === session.userKey).reduce((m, g) => Math.max(m, org.roles.find((r) => r.id === g.roleId)?.rank ?? 0), 0);
    if (!(mine > 0)) throw new InviteRefused('rank', 'You cannot invite someone into a role at or above your own.');
    const token = randomBytes(32).toString('base64url');
    byHash.set(sha(token), { mode: 'existing', orgId: org.id, userKey, displayId: target.displayId, roleId: null, scope: { level: 'org' }, createdBy: session.userKey, expiresAt: now() + TTL, usedAt: null, revokedAt: null });
    audit.append({ event: 'invite_created', actor: session.userKey, action: 'assign', target: target.displayId, outcome: 'ok', detail: { mode: 'existing' } });
    return { token, expiresAt: now() + TTL };
  };

  /**
   * Redeem: the token and a new password. Never a role, never an organization.
   *
   * Every check that can refuse runs BEFORE the first write. The old order created the user, then failed on the grant or the
   * password, and left an orphan account holding the sign-in name with the token still live, so the invitation was dead and the
   * name was taken. Now a refusal writes nothing and the token stays usable for a correct attempt.
   */
  const redeem = ({ token, password }) => run(() => {
    const rec = byHash.get(sha(token ?? ''));
    const refuse = (rule) => { audit.append({ event: 'invite_redeemed', actor: 'unknown', action: 'redeem', target: null, outcome: 'refused', detail: { rule } }); throw new InviteRefused(rule, 'This invitation cannot be used.'); };
    const dead = !rec || rec.usedAt !== null || rec.revokedAt !== null || now() >= rec.expiresAt;
    if (dead) refuse('invalid-token');
    const org = registry.orgFor({ orgId: rec.orgId });
    const inviterRank = org.grants.filter((g) => g.userId === rec.createdBy).reduce((m, g) => Math.max(m, org.roles.find((r) => r.id === g.roleId)?.rank ?? 0), 0);
    if (!(inviterRank > 0)) { rec.revokedAt = now(); refuse('inviter-lost-authority'); }
    if (typeof password !== 'string' || password.length < 12) refuse('password-too-short');
    // A token for a person who already exists only sets their password: no user is created and no role is granted, so there is no
    // role to outrank.
    if (rec.mode === 'existing') {
      const user = registry.userFor({ userKey: rec.userKey, orgId: rec.orgId });
      if (!user) refuse('invalid-token');
      // Round 4 H1: a token that sets a password for someone who already has one is a second key to the same door. After a hard kill
      // the token could survive its own consumption on disk, so the same token set a new password again and locked the owner out. A
      // credential that exists makes the token dead: a person who forgot their password needs a fresh invitation, not a replay.
      if (credentials.get(rec.userKey)) { rec.usedAt = now(); refuse('already-set'); }
      credentials.set(rec.userKey, password);
      // A password change ends every session that was opened with the old one.
      if (sessions && typeof sessions.revokeAllForUser === 'function') sessions.revokeAllForUser(rec.userKey);
      rec.usedAt = now();
      audit.append({ event: 'invite_redeemed', actor: rec.userKey, action: 'redeem', target: rec.displayId, outcome: 'ok', detail: { mode: 'existing' } });
      return { userKey: rec.userKey, orgId: rec.orgId, displayId: rec.displayId };
    }
    // A token that creates a person must still be outranked by its inviter, and must not collide with a name already taken.
    const inviter = org.grants.find((g) => g.userId === rec.createdBy);
    const role = org.roles.find((r) => r.id === rec.roleId);
    if (!inviter || !role || !(inviterRank > (role.rank ?? Infinity))) { rec.revokedAt = now(); refuse('inviter-lost-authority'); }
    // Inside this organization only: a name held in another organization is that organization's, and treating it as taken let one
    // organization squat a name and block another's invitation.
    if (registry.findByDisplay(rec.displayId, rec.orgId).length > 0) refuse('name-taken');
    // Nothing above wrote anything. From here the redemption is one step: add, grant, credential, consume.
    const made = registry.addUser({ orgId: rec.orgId, displayId: rec.displayId });
    try {
      grantRole(org, made.userKey, rec.roleId, rec.scope, { by: rec.createdBy });
      credentials.set(made.userKey, password);
    } catch (e) {
      registry.removeUser(made.userKey);
      refuse('grant-refused');
    }
    rec.usedAt = now();
    if (sessions && typeof sessions.revokeAllForUser === 'function') sessions.revokeAllForUser(made.userKey);
    audit.append({ event: 'invite_redeemed', actor: made.userKey, action: 'redeem', target: rec.displayId, outcome: 'ok', detail: { roleId: rec.roleId } });
    return { userKey: made.userKey, orgId: rec.orgId, displayId: rec.displayId };
  });

  /**
   * Take an invitation back. Either the token (the person who created it has it) or the short id the list shows (the token is stored
   * only as a hash, so the list can never hand it back).
   */
  const revoke = (session, { token, id } = {}) => {
    const org = registry.orgFor(session);
    let hash = null;
    if (typeof token === 'string' && token) hash = sha(token);
    else if (typeof id === 'string' && /^[0-9a-f]{8,64}$/.test(id)) {
      const hits = [...byHash.keys()].filter((h) => h.startsWith(id));
      if (hits.length === 1) hash = hits[0];
    }
    const rec = hash ? byHash.get(hash) : null;
    if (!rec || rec.orgId !== org.id) throw new InviteRefused('invalid-token', 'This invitation cannot be used.');
    rec.revokedAt = now();
    audit.append({ event: 'invite_revoked', actor: session.userKey, action: 'assign', target: rec.displayId, outcome: 'ok', detail: null });
    return { revoked: true };
  };
  const dump = () => [...byHash.entries()].map(([hash, r]) => ({ hash, ...r }));
  /**
   * The invitations this organization is still waiting on, as the admin page shows them. Never the token: only its hash is stored, and
   * the short id here is a prefix of that hash, which is enough to revoke one and useless as a way in.
   */
  const list = (session) => {
    const org = registry.orgFor(session);
    return [...byHash.entries()]
      .filter(([, r]) => r.orgId === org.id && !r.usedAt && !r.revokedAt && now() < r.expiresAt)
      .map(([hash, r]) => ({ id: hash.slice(0, 16), displayId: r.displayId, roleId: r.roleId ?? null, scope: r.scope ?? { level: 'org' }, expiresAt: r.expiresAt, createdBy: r.createdBy ?? null }))
      .sort((a, b) => a.expiresAt - b.expiresAt);
  };
  /**
   * Adopt a saved table. A row that is not usable is refused, not dropped: silently dropping one invalidates an invitation an admin
   * handed out and hides that it ever existed, which is exactly the failure mode a missing file was refused for (round 4 M5).
   */
  const load = (rows) => {
    if (!Array.isArray(rows)) throw new InviteRefused('bad-file', 'The saved invitations are not a list.');
    byHash.clear();
    const rejected = [];
    for (const r of rows) {
      // A token that sets an existing person's password has no role to carry (mode 'existing' with a userKey), so a missing roleId is
      // only usable for that shape; a token that creates a person still needs one.
      const existing = r?.mode === 'existing' && typeof r?.userKey === 'string';
      const roleOk = typeof r?.roleId === 'string' || (existing && r?.roleId == null);
      if (typeof r?.hash !== 'string' || typeof r?.orgId !== 'string' || typeof r?.displayId !== 'string' || !roleOk || !Number.isFinite(r?.expiresAt)) { rejected.push(r); continue; }
      byHash.set(r.hash, { mode: r.mode === 'existing' ? 'existing' : 'new', orgId: r.orgId, userKey: r.userKey ?? null, displayId: r.displayId, roleId: r.roleId ?? null, scope: r.scope ?? { level: 'org' }, createdBy: r.createdBy ?? null, expiresAt: r.expiresAt, usedAt: r.usedAt ?? null, revokedAt: r.revokedAt ?? null });
    }
    if (rejected.length) throw new InviteRefused('bad-rows', `${count(rejected.length, 'saved invitation')} cannot be read. Refusing to start rather than dropping them: restore the invitations from a backup.`);
  };
  return { create, createForExisting, redeem, revoke, list, dump, load };
}
