// The only door from the server to the office store. A write needs a session-derived auth context, and a missing one is a
// programming error that throws here rather than reaching a store that might treat absence as permission.
//
// This exists because a convention is not a guarantee. The office store still carries a declared single-user mode for the static
// app; the server must not be able to reach a write function that does not demand an identity. test/server/graph.test.js fails if
// any file under src/server imports the office store directly, or if any function here can be called without an auth context.
import { createStore, recordDecision, recordSignoff, recordInvoice, recordConfirmation, recordOverlapDecision, toEntries, fromEntries } from '../office/store.js';

const needAuth = (auth) => {
  if (!auth || typeof auth !== 'object' || Array.isArray(auth)) throw new TypeError('server store: a write needs a session-derived auth context, and none was given');
  if (typeof auth.userId !== 'string' || !auth.userId) throw new TypeError('server store: the auth context carries no user id');
  if (!auth.org || typeof auth.org !== 'object' || typeof auth.org.id !== 'string') throw new TypeError('server store: the auth context carries no organization');
  return auth;
};

/**
 * A new, empty store. Constructing one is not a write, but it lives here so that the store module itself is reachable from exactly one
 * file under src/server (round 4 L1): the graph test now fails on any import of the store anywhere else, in any file extension and in
 * any import shape, and a single door is what makes that check worth having.
 */
export const newStore = () => createStore();

/** Record a decision. `auth` is required and must come from the request's session. */
export const writeDecision = (store, auth, args) => recordDecision(store, { ...args, auth: needAuth(auth) });
/** Record a sign-off event. `auth` is required and must come from the request's session. */
export const writeSignoff = (store, auth, args) => recordSignoff(store, { ...args, auth: needAuth(auth) });
/** Record one change in the e-invoice tracking ledger. `auth` is required and must come from the request's session. */
export const writeInvoice = (store, auth, args) => recordInvoice(store, { ...args, auth: needAuth(auth) });
/** Record a settlement confirmation or its withdrawal. `auth` is required and must come from the request's session. */
export const writeConfirmation = (store, auth, args) => recordConfirmation(store, { ...args, auth: needAuth(auth) });
/** Record a person's decision about a suspected pair of files, or its withdrawal. `auth` is required and must come from the request's session. */
export const writeOverlapDecision = (store, auth, args) => recordOverlapDecision(store, { ...args, auth: needAuth(auth) });

// Workspace entries for import and export. Conversion lives here with the rest of the store's door, so import-export.js never
// touches the store's own module and the graph test keeps its meaning.
/** The store as workspace entries: `{path: text}`. */
export const toWorkspaceEntries = (store) => toEntries(store);
/** A verified store from workspace entries. Throws StoreIntegrityError on a broken chain, a bad row or a missing manifest agreement. */
export const fromWorkspaceEntries = (entries, opts = {}) => fromEntries(entries, opts);
/** The client ids an entry set names, from its paths. */
export const clientsInEntries = (entries) => [...new Set(Object.keys(entries ?? {}).map((n) => /^clients\/([^/]+)\//.exec(n)?.[1]).filter(Boolean))];
