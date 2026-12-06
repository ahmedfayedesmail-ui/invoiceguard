// Workspace import and export, gated on the permission engine (auth design review R5: a .sfaws import used to write decisions
// into the store with no authorization at all).
//
// INVARIANTS (pinned by test/server/import-export.test.js):
// - Import requires the `import` action at org scope. No session, no import; a role without the action, no import.
// - An imported entry set is verified (hash chain, manifest agreement) before anything is written, and a client the org does not
//   list is refused rather than created by the import.
// - Every import and every export is one audit entry with the actor, the counts and the source label. A refused import is audited
//   too, and the store is untouched.
// - Export needs the `export` action; it returns the entries, it does not write them anywhere by itself.
import { toWorkspaceEntries, fromWorkspaceEntries, clientsInEntries } from './store-facade.js';
import { evaluateOrg, PermissionDenied } from '../office/permissions.js';
import { count as countOf } from '../contracts/plural.js';

export class ImportRefused extends Error { constructor(code, message, detail = {}) { super(message); this.name = 'ImportRefused'; this.code = code; this.detail = detail; } }

const decisionCount = (store) => Object.values(store?.decisions ?? {}).reduce((n, list) => n + list.length, 0);

export function createImportExport({ registry, audit, service, serviceFor = null }) {
  // One store per organization: the export must be the session's own organization's record, never the first one's.
  const storeOf = (org) => (serviceFor ? serviceFor(org.id) : service);
  const refuse = (org, userKey, what, source) => {
    audit.append({ event: 'permission_denied', actor: userKey, action: what, target: 'workspace', outcome: 'denied', detail: { orgId: org?.id, source } });
    throw new PermissionDenied(`${what} is not permitted for this user`);
  };

  return {
    /** Import office entries as this session's user. Returns {clients, entries}. */
    async import({ session, entries, source = 'workspace' }) {
      const org = session ? registry.orgFor({ orgId: session.orgId }) : null;
      if (!org) throw new PermissionDenied('no session, no import');
      if (!evaluateOrg(org, session.userKey, 'import').allowed) refuse(org, session.userKey, 'import', source);
      const store = fromWorkspaceEntries(entries, { mode: 'session' }); // verifies chain and manifest agreement
      const known = new Set((org.clients ?? []).map((c) => c.id));
      for (const c of clientsInEntries(entries)) if (!known.has(c)) throw new PermissionDenied(`client ${c} is not part of this organization`);
      // An import is also a way to roll the record back: an older entry set can be internally valid and still delete decisions made
      // after it. That is refused, with the count, rather than applied and discovered later.
      const before = decisionCount(storeOf(org).read());
      const after = decisionCount(store);
      if (after < before) {
        audit.append({ event: 'import_refused', actor: session.userKey, action: 'import', target: 'workspace', outcome: 'refused', detail: { orgId: org.id, source, rule: 'rollback', wouldRemove: before - after, decisionsBefore: before, decisionsAfter: after } });
        throw new ImportRefused('ROLLBACK', `this import would remove ${countOf(before - after, 'recorded decision')}; an import may add to the record, not shorten it`, { wouldRemove: before - after });
      }
      const next = await storeOf(org).write(() => store);
      const count = decisionCount(next);
      const n = Object.keys(entries ?? {}).length;
      audit.append({ event: 'import', actor: session.userKey, action: 'import', target: 'workspace', outcome: 'ok', detail: { orgId: org.id, source, entries: n, decisions: count, decisionsBefore: before, decisionsAfter: count } });
      return { clients: clientsInEntries(entries), entries: n };
    },

    /** Export the store's entries as this session's user. */
    export({ session, source = 'workspace' }) {
      const org = session ? registry.orgFor({ orgId: session.orgId }) : null;
      if (!org) throw new PermissionDenied('no session, no export');
      if (!evaluateOrg(org, session.userKey, 'export').allowed) refuse(org, session.userKey, 'export', source);
      const entries = toWorkspaceEntries(storeOf(org).read());
      audit.append({ event: 'export', actor: session.userKey, action: 'export', target: 'workspace', outcome: 'ok', detail: { orgId: org.id, source, entries: Object.keys(entries).length } });
      return { entries };
    },
  };
}
