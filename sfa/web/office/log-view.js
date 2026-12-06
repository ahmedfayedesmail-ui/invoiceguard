// Pure view model for the Log screen: the hash-chained audit log, in words. States what the chain does and does not do.
import { verifyChain } from '../../src/office/log.js';
import { clean } from '../../src/report/text.js';

export const LOG_NOTE = 'The chain detects accidental damage, edits, deletions and reordering inside this file. It does not stop someone who rewrites the whole chain: there is no signing key and no trusted clock. Times are this computer\'s clock.';
export const EVENT_TEXT = { import: 'Imported a file', run: 'Ran the audit', decision: 'Decision', signoff: 'Sign-off', export: 'Exported a package', open: 'Opened the workspace', save: 'Saved the workspace', prune: 'Pruned earlier periods' };
const summary = (e) => {
  const d = e.detail ?? {};
  if (e.event === 'decision') return `${d.action ?? ''}${d.reason ? ': ' + d.reason : ''}${d.matchedRows ? ` (${d.matchedRows.length} reimbursement ${d.matchedRows.length === 1 ? 'row' : 'rows'} named)` : ''}`;
  if (e.event === 'signoff') return `${d.action ?? ''} -> ${d.state ?? ''}`;
  return Object.keys(d).length ? Object.entries(d).slice(0, 4).map(([k, v]) => `${k}: ${typeof v === 'object' ? '...' : v}`).join(', ') : '';
};
export function logView(log, filters = {}) {
  const v = verifyChain(log); const rows = log.filter((e) => (!filters.event || e.event === filters.event) && (!filters.clientId || e.clientId === filters.clientId))
    .map((e) => ({ seq: e.seq, at: e.at, actor: clean(e.actor, 80), event: e.event, eventText: EVENT_TEXT[e.event] ?? e.event, client: e.clientId ?? '', period: e.periodId ?? '', summary: clean(summary(e), 300), rowsText: e.sourceRefs?.length ? `${e.sourceRefs.length} source ${e.sourceRefs.length === 1 ? 'row' : 'rows'}` : '', ruleVersion: e.ruleVersion }));
  return { chainOk: v.ok, chainText: v.ok ? `Chain intact: ${v.length} ${v.length === 1 ? 'entry' : 'entries'}.` : `Chain broken at entry ${v.brokenAt} (${v.reason}). Entries after it cannot be relied on.`, note: LOG_NOTE, rows, total: log.length, events: [...new Set(log.map((e) => e.event))].sort(), clients: [...new Set(log.map((e) => e.clientId).filter(Boolean))].sort(), empty: rows.length === 0 ? (log.length ? 'No entries match this filter.' : 'Nothing has been logged yet.') : null };
}
