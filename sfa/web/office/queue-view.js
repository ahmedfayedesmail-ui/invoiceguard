// Pure view model for the Queue screen. No DOM, no I/O. It reads gate numbers and the decisions overlay and returns display strings.
// It never computes a verdict: every amount is the gate's own, shown with its state in words, one currency at a time.
import { buildQueue, LANES } from '../../src/office/queue.js';
import { indexFindings } from '../../src/office/findings.js';
import { moneyText } from '../../src/report/money.js';
import { clean } from '../../src/report/text.js';

export const STATE_LABEL = { claimable: 'Arithmetic on your rows', needs_review: 'Needs review', estimate_only: 'Estimate', listing_only: 'Listed for review. No amount.', advisory: 'Cost note. Not counted.', unreliable_file: 'File problem. Not counted.', unverified_file: 'File not checked. Not counted.', unknown: 'State not recognised. Not counted.' };
export const DISPOSITION_TEXT = { open: 'Open', accepted: 'Accepted by office', dismissed: 'Dismissed by office', deferred: 'Deferred', filed_outside: 'Filed outside (reported by the office, not checked here)', closed_reimbursed: 'Closed by office as reimbursed (rows named, not checked here)' };
export const STAGE_TEXT = { discovered: 'Discovered', in_review: 'In review', decided: 'Decided', closed: 'Closed (signed off)' };
export const LANE_LABEL = { review: 'Claimable, needs review, listed', estimates: 'Estimates', held: 'Held files' };
export const LANE_NOTE = {
  review: 'Amounts are arithmetic on the client\'s own rows. A decision here records what the office did. It does not change the amount and does not mean Amazon will pay.',
  estimates: 'Estimates need a table you loaded. They are not money we can point to in the client\'s files, and they are never added to any figure.',
  held: 'These files did not add up to their own total or had no readable total. Nothing from them is counted, and no number is shown.',
};
export const ACTION_TEXT = { accept: 'Accept', dismiss: 'Dismiss', defer: 'Defer', note: 'Add note', mark_filed_outside: 'Mark filed outside', close_reimbursed: 'Close as reimbursed' };
export const FORM_ACTIONS = ['accept', 'dismiss', 'defer', 'note', 'mark_filed_outside']; // close_reimbursed is offered only next to a proposal
export const ACTION_HELP = {
  accept: 'The office reviewed this and will include it in the client package. It does not mean Amazon will pay.',
  dismiss: 'The office will not act on this item. The reason is kept.',
  defer: 'Come back to this later. The item stays in the queue as deferred.',
  note: 'A note only. The item stays open.',
  mark_filed_outside: 'The office filed this somewhere else. This tool cannot check that.',
  close_reimbursed: 'The office read the reimbursement rows named in the proposal and closes this item. The amount and state do not change. This tool cannot check that Amazon paid this claim.',
};
export const stateLabel = (s) => STATE_LABEL[s] ?? STATE_LABEL.unknown;

export function rowOf(i) {
  const estimate = i.state === 'estimate_only';
  const value = i.valueMinor == null ? '\u2014' : moneyText(i.valueMinor, i.currency) + (estimate ? '*' : '');
  return { key: i.clientId + '|' + i.findingKey, clientId: i.clientId, findingKey: i.findingKey, client: clean(i.clientLabel ? `${i.clientId} ${i.clientLabel}` : i.clientId, 80), period: clean(i.periodId, 40), rule: clean(i.rule ?? '', 10), state: i.state, stateLabel: stateLabel(i.state), valueText: value, hasValue: i.valueMinor != null,
    reason: clean(i.reason, 200), rowsText: `${i.refsTotal} ${i.refsTotal === 1 ? 'row' : 'rows'}`, dispositionText: i.stale ? 'Open: an earlier decision no longer applies, the numbers changed' : DISPOSITION_TEXT[i.disposition] ?? i.disposition, stale: i.stale, stage: i.stage, stageText: STAGE_TEXT[i.stage], hasHistory: i.hasHistory, ruleVersionChanged: i.ruleVersionChanged };
}
/** world = {clients, decisions, signoffStates?}; filters = {lane, currency, disposition, clientId, rule}. */
export function queueView(world, filters = {}) {
  const q = buildQueue(world, filters); const lane = q.lane; const tabs = LANES.map((l) => ({ lane: l, label: LANE_LABEL[l], count: buildQueue(world, { ...filters, lane: l, currency: q.currency }).total, active: l === lane }));
  const currencies = new Set(); const rules = new Set(); for (const c of world.clients) for (const f of c.report?.findings ?? []) { if (f.currency) currencies.add(f.currency); if (f.rule) rules.add(f.rule); }
  const other = Object.entries(q.otherCurrencies).sort().map(([c, n]) => `${c} ${n}`).join(', ');
  const noun = q.disposition === 'open' ? 'open items' : q.disposition === 'all' ? 'items' : DISPOSITION_TEXT[q.disposition].toLowerCase() + ' items';
  return { lane, currency: q.currency, disposition: q.disposition, tabs, currencies: [...currencies].sort(), rules: [...rules].sort(), clients: world.clients.map((c) => ({ id: c.clientId, label: clean(c.label ? `${c.clientId} ${c.label}` : c.clientId, 80) })),
    rows: q.items.map(rowOf), note: LANE_NOTE[lane], showValue: lane !== 'held', footer: `Showing ${q.total} ${noun}${q.currency ? ' in ' + q.currency : ''}.` + (other ? ` Items in other currencies: ${other} (switch currency).` : ''), empty: q.total === 0 ? (q.disposition === 'open' ? 'Nothing is open in this lane for this currency and filter. Other lanes and currencies may have items.' : 'No items match this filter.') : null };
}
export function detailOf(world, row) {
  const c = world.clients.find((x) => x.clientId === row.clientId); const f = c && indexFindings(c.report).byKey.get(row.findingKey); if (!f) return null;
  const hist = (world.decisions?.[row.clientId] ?? []).filter((d) => d.findingKey === row.findingKey);
  return { title: clean(f.title ?? '', 300), formula: clean(f.formula ?? '', 600), doesNotProve: clean(f.doesNotProve ?? '', 600), reasons: (f.reasons ?? []).map((r) => clean(r.text, 400)), rows: (f.refs ?? []).slice(0, 50).map((r) => `file ${r.file + 1}, line ${r.line}`), rowsTotal: f.refsTotal ?? (f.refs?.length ?? 0),
    history: hist.map((d) => ({ id: d.id, at: d.at, by: clean(d.by, 80), action: ACTION_TEXT[d.action], reason: clean(d.reason, 500), runId: d.runId, ruleVersion: d.ruleVersion })), ruleVersion: c.ruleVersion, runId: c.runId };
}
