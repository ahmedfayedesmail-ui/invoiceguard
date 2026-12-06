// Office data in the workspace file: decisions, sign-off events and the log, saved as the .sfaws entries the office store names.
// Opening checks every entry against MANIFEST.json (damage), then the hash chain and the agreement of the three files (edits).
// Limit, stated: a consistent rewrite of the whole chain, or of all three files plus the manifest, is not detectable here (no signing key).
import { toEntries, fromEntries, StoreIntegrityError } from './store.js';

const clientsIn = (entries) => [...new Set(Object.keys(entries).map((n) => /^clients\/([^/]+)\//.exec(n)?.[1]).filter(Boolean))];
/** Put the store into the workspace (marks it unsaved until ws.save()). Refuses a client the workspace does not list. */
export function saveOffice(ws, store) {
  const entries = toEntries(store); const known = new Set(ws.list().map((r) => r.id));
  for (const c of clientsIn(entries)) if (!known.has(c)) throw new StoreIntegrityError(`client ${c} is not in this workspace`);
  ws.setOfficeEntries(entries);
}
/** Read, verify and return the store. Throws WorkspaceError (entry damaged or missing) or StoreIntegrityError (chain or agreement broken). */
export async function loadOffice(ws, { mode = 'session' } = {}) {
  const entries = await ws.officeEntries(); const store = fromEntries(entries, { mode }); const known = new Set(ws.list().map((r) => r.id));
  for (const c of clientsIn(entries)) if (!known.has(c)) throw new StoreIntegrityError(`client ${c} is not in this workspace index`);
  return store;
}
