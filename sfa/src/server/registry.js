// The organization registry: the one place an organization object comes from, and the one place a user's identity is minted.
//
// INVARIANTS (pinned by test/server/registry.test.js):
// - A user is identified by an opaque userKey generated here. A display name is a label for the screen and is never an identity.
//   Two organizations can each have a "sara" and they are two different people with two different keys; the permission engine
//   therefore cannot confuse them, because it only ever sees keys.
// - An organization object reaches a request handler only through orgFor(session), which loads by the session's own orgId.
//   There is no function that takes an organization id from a caller, so "pass a different org object" is not expressible.
// - assertOrg refuses a pair that does not match, so a bug that hands the wrong object to the engine fails closed.
// - The engine's org shape is kept as the permission module expects: users[].id is the userKey, and grants are keyed by userKey.
import { randomBytes } from 'node:crypto';
import { createOrg, addClient, addTeam } from '../office/permissions.js';

export class RegistryError extends Error { constructor(code, message) { super(message); this.name = 'RegistryError'; this.code = code; } }

const key = () => 'uk-' + randomBytes(12).toString('hex'); // 96 random bits, opaque, not derived from anything a user types
const isText = (v) => typeof v === 'string' && v.trim().length > 0;

export function createRegistry() {
  const orgs = new Map();          // orgId -> engine-shaped org
  const users = new Map();         // userKey -> { userKey, orgId, displayId }
  const byDisplay = new Map();     // orgId + '\u0000' + displayId(lower) -> userKey

  const addOrg = ({ id, name }) => {
    if (!isText(id) || !isText(name)) throw new RegistryError('BAD_ORG', 'An organization needs an id and a name.');
    if (orgs.has(id)) throw new RegistryError('ORG_EXISTS', 'That organization id is taken.');
    const org = createOrg({ id, name }); orgs.set(id, org); return org;
  };
  const orgOrThrow = (orgId) => { const o = orgs.get(orgId); if (!o) throw new RegistryError('UNKNOWN_ORG', 'No such organization.'); return o; };

  /** Create a person inside one organization. The key is minted here; the display name is only a label. */
  const addUser = ({ orgId, displayId, name }) => {
    const org = orgOrThrow(orgId);
    if (!isText(displayId)) throw new RegistryError('BAD_USER', 'A user needs a display id.');
    const dk = orgId + '\u0000' + displayId.trim().toLowerCase();
    if (byDisplay.has(dk)) throw new RegistryError('USER_EXISTS', 'That display id is already used in this organization.');
    const userKey = key();
    org.users.push({ id: userKey, name: name ?? displayId.trim() });
    users.set(userKey, { userKey, orgId, displayId: displayId.trim() });
    byDisplay.set(dk, userKey);
    return { userKey, org };
  };

  /** The ONLY way a request gets an organization: from its own session. */
  const orgFor = (session) => {
    if (!session || typeof session.orgId !== 'string') throw new RegistryError('NO_SESSION_ORG', 'No session organization.');
    return orgOrThrow(session.orgId);
  };
  const userFor = (session) => {
    if (!session || typeof session.userKey !== 'string') throw new RegistryError('NO_SESSION_USER', 'No session user.');
    const u = users.get(session.userKey);
    if (!u || u.orgId !== session.orgId) throw new RegistryError('UNKNOWN_USER', 'No such user in this organization.');
    return u;
  };
  /** A pair that does not match is refused. Defence in depth behind orgFor. */
  const assertOrg = (org, session) => {
    if (!org || !session || org.id !== session.orgId) throw new RegistryError('ORG_MISMATCH', 'The organization does not match the session.');
    return org;
  };
  /** Display-id lookup across organizations, for a login that must not reveal which organizations exist. */
  /** Undo a user that was created as part of a step that then failed. Nothing else removes a user. */
  const removeUser = (userKey) => {
    const u = users.get(userKey); if (!u) return false;
    const org = orgs.get(u.orgId); if (org) org.users = org.users.filter((x) => x.id !== userKey);
    users.delete(userKey); byDisplay.delete(u.orgId + '\u0000' + u.displayId.toLowerCase());
    return true;
  };
  /** Look up a display name, across organizations by default, or inside one organization when an orgId is given. A name is only a
   * label: two organizations may each hold the same one. */
  const findByDisplay = (displayId, orgId) => {
    const d = String(displayId ?? '').trim().toLowerCase();
    return [...users.values()].filter((u) => u.displayId.toLowerCase() === d && (orgId === undefined || u.orgId === orgId));
  };
  const listUsers = (orgId) => [...users.values()].filter((u) => u.orgId === orgId);
  const orgIds = () => [...orgs.keys()];
  const orgById = (id) => orgs.get(id) ?? null;

  /** Serialise the organizations and the key-to-organization map. Display names are included as labels only. */
  const toJSON = () => ({ format: 'sfa-registry.v1', orgs: [...orgs.values()], users: [...users.values()] });
  /** Rebuild a registry from a saved value. Nothing is trusted that the shape does not require. */
  const loadJSON = (data) => {
    if (!data || data.format !== 'sfa-registry.v1' || !Array.isArray(data.orgs) || !Array.isArray(data.users)) throw new RegistryError('BAD_FILE', 'The saved registry is not in a shape this server can read.');
    orgs.clear(); users.clear(); byDisplay.clear();
    for (const org of data.orgs) {
      if (!org || typeof org.id !== 'string' || !Array.isArray(org.users)) throw new RegistryError('BAD_FILE', 'An organization in the saved registry is not usable.');
      orgs.set(org.id, org);
      // Round 7 F7: this registered each person's screen label as a sign-in name, so after a restart another person's label occupied
      // that name in the index and adding a real sign-in name that matched a label answered 409. A label is a label: the index is
      // built from the sign-in names below, and nothing else.
    }
    for (const u of data.users) { if (typeof u?.userKey !== 'string' || typeof u.orgId !== 'string') throw new RegistryError('BAD_FILE', 'A user in the saved registry is not usable.'); users.set(u.userKey, u); byDisplay.set(u.orgId + '\u0000' + String(u.displayId).toLowerCase(), u.userKey); }
    return registry;
  };
  const registry = { addOrg, addUser, removeUser, orgFor, userFor, assertOrg, listUsers, orgIds, orgById, findByDisplay, toJSON, loadJSON };
  return registry;
}

/** Add a client to an organization through the registry, so no caller can reach the raw org object without a session. */
export function addClientThrough(registry, session, { id, name }) {
  const org = registry.orgFor(session); registry.assertOrg(org, session);
  addClient(org, { id, name }); return org;
}
/** Add a team the same way. */
export function addTeamThrough(registry, session, { id, name }) {
  const org = registry.orgFor(session); registry.assertOrg(org, session);
  addTeam(org, { id, name }); return org;
}
