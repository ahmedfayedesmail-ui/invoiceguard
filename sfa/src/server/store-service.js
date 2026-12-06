// The single writer. Every office write goes through one critical section: read the store, authorize, mutate, persist, swap.
//
// INVARIANTS (pinned by test/server/store-service.test.js):
// - One write at a time, in arrival order. Two requests can never both read the same store and overwrite each other's entry.
// - Authorization happens INSIDE the section, so a revocation that lands first is seen by the write that follows it.
// - A refusal is persisted too. The engine records the refusal in the store it returns; dropping it would erase the evidence.
// - The section contains no await: it is a synchronous read-authorize-mutate-swap, and persistence happens after the swap inside
//   the same queue turn, so a slow disk cannot interleave two writers.
import { PermissionDenied } from '../office/permissions.js';
import { writeDecision, writeSignoff, writeInvoice, writeConfirmation, writeOverlapDecision } from './store-facade.js';

export function createStoreService({ initial, persist = () => {}, now = () => Date.now() } = {}) {
  let store = initial;
  let queue = Promise.resolve();
  const run = (fn) => { const next = queue.then(fn, fn); queue = next.then(() => undefined, () => undefined); return next; };

  // The swap happens before the write, so a failed write must put memory back: otherwise the change a person was told had failed stays
  // in memory and the next successful write makes it durable, and the record holds a decision nobody was told about.
  const commit = (next) => {
    if (!next || next === store) return store;
    const prev = store; store = next;
    try { persist(store); } catch (e) { store = prev; throw e; }
    return store;
  };

  /** Any write: fn receives the current store and returns the next one (or the same one when nothing changed). */
  const write = (fn) => run(() => commit(fn(store)));

  const decide = (auth, args) => run(() => {
    try { return commit(writeDecision(store, auth, args)); }
    catch (e) { if (e instanceof PermissionDenied && e.store) { commit(e.store); } throw e; }
  });
  const signoff = (auth, args) => run(() => {
    try { return commit(writeSignoff(store, auth, args)); }
    catch (e) { if (e instanceof PermissionDenied && e.store) { commit(e.store); } throw e; }
  });
  const invoice = (auth, args) => run(() => {
    try { return commit(writeInvoice(store, auth, args)); }
    catch (e) { if (e instanceof PermissionDenied && e.store) { commit(e.store); } throw e; }
  });
  const confirmation = (auth, args) => run(() => {
    try { return commit(writeConfirmation(store, auth, args)); }
    catch (e) { if (e instanceof PermissionDenied && e.store) { commit(e.store); } throw e; }
  });
  const overlap = (auth, args) => run(() => {
    try { return commit(writeOverlapDecision(store, auth, args)); }
    catch (e) { if (e instanceof PermissionDenied && e.store) { commit(e.store); } throw e; }
  });
  const read = () => store;
  const idle = () => queue;
  return { write, decide, signoff, invoice, confirmation, overlap, read, idle };
}
