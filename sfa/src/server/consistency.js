// Cross-file consistency at startup.
//
// INVARIANTS (pinned by test/server/consistency.test.js):
// - The registry, the credentials and the grants have to describe one installation. A registry whose people were removed, an emptied
//   credentials file and an organization whose owner grant is gone each started without complaint before this, and each one is a
//   running server nobody can use, announced as healthy.
// - A problem that leaves nobody able to sign in or nobody able to administer an organization refuses the start, with the file named.
// - A problem one person inside the app can fix (a person who holds no credential and no live invitation) is reported at start and
//   does not stop the server: refusing the start would take away the screen where they are re-invited.
//
// Round 4 M5: "starts without complaint (no cross-file consistency)". The reviewer's script 05 edited each file and watched the
// server come up.
import { ROLE_TEMPLATES } from '../office/permissions.js';

const rankOf = (org, roleId) => org.roles?.find?.((r) => r.id === roleId)?.rank ?? 0;

/**
 * Check a loaded installation. Returns { problems, warnings }; every entry is { code, message }. A problem is a refusal, a warning
 * is printed and the server runs.
 */
export function checkStartupConsistency({ registry, credentials, invites, now = Date.now() }) {
  const problems = [];
  const warnings = [];
  const data = registry.toJSON();
  const people = Array.isArray(data.users) ? data.users : [];
  const byKey = new Map(people.map((u) => [u.userKey, u]));
  if (!people.length) {
    problems.push({ code: 'no-people', message: 'the registry holds no people: nobody can sign in. On a new installation run the bootstrap; otherwise restore registry.json from a backup.' });
  }
  // The organization's own list of people and the registry's key-to-organization map are written together and must agree. An emptied
  // `users` array leaves the organizations still naming people who no longer exist; an emptied organization leaves people who belong
  // to an organization that does not list them. Either way the two halves of registry.json disagree with each other.
  for (const org of data.orgs ?? []) {
    const listed = new Set((org.users ?? []).filter((u) => typeof u?.id === 'string').map((u) => u.id));
    for (const id of listed) {
      const u = byKey.get(id);
      if (!u || u.orgId !== org.id) problems.push({ code: 'org-person-unknown', message: `registry.json: organization ${org.id} lists a person (${id}) that the registry does not hold in it. The two halves of the file disagree; restore it from a backup.` });
    }
    for (const u of people.filter((x) => x.orgId === org.id)) {
      if (!listed.has(u.userKey)) problems.push({ code: 'person-not-listed', message: `registry.json: the registry holds person ${u.userKey} in organization ${org.id}, but that organization does not list them. The two halves of the file disagree; restore it from a backup.` });
    }
  }
  // Credentials. A credential whose person is gone is a leftover of a half-written change, and it is exactly what a killed write used
  // to leave behind. Zero credentials is nobody able to sign in.
  const credKeys = new Set((credentials.toJSON().users ?? []).map((u) => u.userKey));
  if (!credKeys.size) {
    problems.push({ code: 'no-credentials', message: 'the credentials file holds no credentials: nobody can sign in. Restore credentials.json from a backup; a lost password is reset by a fresh invitation, not by an empty file.' });
  }
  for (const k of credKeys) {
    if (!byKey.has(k)) problems.push({ code: 'credential-orphan', message: `credentials.json holds a credential for person ${k}, whom the registry does not hold. The files disagree; restore the one that is wrong from a backup.` });
  }
  // An organization nobody owns answers 403 to every administrative action, and the last-owner rule means nobody inside it can fix
  // that either.
  for (const org of data.orgs ?? []) {
    const grants = org.grants ?? [];
    const owners = grants.filter((g) => g.scope?.level === 'org' && rankOf(org, g.roleId) >= ROLE_TEMPLATES.super_admin.rank);
    if (!owners.length) {
      problems.push({ code: 'no-owner', message: `organization ${org.id} has no organization owner: nobody can administer it, and the last-owner rule means nobody inside it can grant one. Restore registry.json from a backup.` });
    }
    for (const g of grants) {
      const holder = byKey.get(g.userId);
      if (!holder || holder.orgId !== org.id) problems.push({ code: 'grant-unknown-person', message: `organization ${org.id} holds a grant (${g.id}) for person ${g.userId}, whom it does not have. Restore registry.json from a backup.` });
      if (!(org.roles ?? []).some((r) => r.id === g.roleId)) problems.push({ code: 'grant-unknown-role', message: `organization ${org.id} holds a grant (${g.id}) for role ${g.roleId}, which the organization does not define. Restore registry.json from a backup.` });
    }
  }
  // A person with no credential can still get in through a live invitation. With neither, they can never sign in and nobody can hand
  // them a way in from the outside. Said out loud; not a refusal, because the app is where they are re-invited.
  const live = (invites?.dump?.() ?? []).filter((r) => !r.usedAt && !r.revokedAt && now < r.expiresAt);
  const invitedKeys = new Set(live.map((r) => r.userKey).filter(Boolean));
  const invitedNames = new Set(live.map((r) => `${r.orgId}\u0000${String(r.displayId ?? '').toLowerCase()}`));
  for (const u of people) {
    if (credKeys.has(u.userKey)) continue;
    if (invitedKeys.has(u.userKey) || invitedNames.has(`${u.orgId}\u0000${String(u.displayId ?? '').toLowerCase()}`)) continue;
    warnings.push({ code: 'person-cannot-sign-in', message: `person ${u.displayId} (${u.userKey}) has no password and no live invitation: they cannot sign in until an admin invites them again.` });
  }
  return { problems, warnings };
}
