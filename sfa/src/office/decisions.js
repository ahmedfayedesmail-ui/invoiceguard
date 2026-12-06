// Decisions: an append-only overlay on gate findings (docs/ACCOUNTING-WORKFLOW.md 4.4).
// INVARIANT: nothing in this file writes claimState, money, extraMoney or any total. A decision event has a fixed set of fields and none of them is money or state.
import { clean } from '../report/text.js';
import { findingKey, fingerprint, indexFindings } from './findings.js';

export const ACTIONS = ['accept', 'dismiss', 'defer', 'note', 'mark_filed_outside'];
export const CLOSE_ACTION = 'close_reimbursed';
export const ALL_ACTIONS = [...ACTIONS, CLOSE_ACTION];
// close_reimbursed is recorded only through closing.js confirmClosing: it needs the matched reimbursement rows, and it never sets a claim state or an amount.
// Mandate says a reason is required; the spec text says accept may be one click. Both are the architect's call: this constant is the single switch (see report).
export const REASON_REQUIRED = ['accept', 'dismiss', 'defer', 'note', 'mark_filed_outside', CLOSE_ACTION];
const DISPOSITION = { accept: 'accepted', dismiss: 'dismissed', defer: 'deferred', mark_filed_outside: 'filed_outside', close_reimbursed: 'closed_reimbursed' };
const INPUT_FIELDS = ['findingKey', 'action', 'reason', 'by', 'matchedRows'];
const EVENT_FIELDS = ['id', 'clientId', 'findingKey', 'runId', 'at', 'by', 'action', 'reason', 'sourceRows', 'ruleVersion', 'fingerprint', 'supersedes', 'matchedRows'];
export const MAX_REASON = 500, MAX_LABEL = 80, MAX_ROWS = 200;

export function makeDecision({ decisions, clientId, run, input, at }) {
  for (const k of Object.keys(input ?? {})) if (!INPUT_FIELDS.includes(k)) throw new TypeError('decision: unknown field ' + k);
  if (!ALL_ACTIONS.includes(input.action)) throw new TypeError('decision: action must be one of ' + ACTIONS.join(', '));
  const by = clean(input.by, MAX_LABEL).trim(); if (!by) throw new TypeError('decision: by (who decided) is required');
  const reason = clean(input.reason, MAX_REASON).trim(); if (REASON_REQUIRED.includes(input.action) && !reason) throw new TypeError('decision: a reason is required for ' + input.action);
  if (!clientId || typeof clientId !== 'string') throw new TypeError('decision: clientId is required');
  if (!run?.runId || !run?.ruleVersion || !run?.report) throw new TypeError('decision: run needs runId, ruleVersion and report');
  if (typeof at !== 'string' || !at) throw new TypeError('decision: at is required (the caller supplies the clock)');
  const { byKey, ambiguous } = indexFindings(run.report);
  if (ambiguous.has(input.findingKey)) throw new TypeError('decision: finding id is ambiguous in this run; no decision can be recorded on it');
  const f = byKey.get(input.findingKey); if (!f) throw new TypeError('decision: finding is not in this run');
  const mr = input.matchedRows;
  if (input.action === 'close_reimbursed') { if (!Array.isArray(mr) || !mr.length || mr.length > MAX_ROWS) throw new TypeError('decision: close_reimbursed needs the matched reimbursement rows (use confirmClosing)'); } else if (mr !== undefined) throw new TypeError('decision: matched rows are only allowed on close_reimbursed');
  const refs = (f.refs ?? []).slice(0, MAX_ROWS).map((r) => ({ file: r.file, line: r.line }));
  const e = { id: 'D-' + (decisions.length + 1), clientId, findingKey: input.findingKey, runId: run.runId, at, by, action: input.action, reason, sourceRows: { refs, refsTotal: f.refsTotal ?? (f.refs?.length ?? 0) }, ruleVersion: run.ruleVersion, fingerprint: fingerprint(f) };
  if (mr) e.matchedRows = mr;
  const prev = effective(decisions, input.findingKey); if (prev && input.action !== 'note') e.supersedes = prev.id;
  return e;
}
export function validateEvent(e) {
  for (const k of Object.keys(e ?? {})) if (!EVENT_FIELDS.includes(k)) throw new TypeError('decision: unknown field ' + k);
  for (const k of ['id', 'clientId', 'findingKey', 'runId', 'at', 'by', 'action', 'ruleVersion', 'fingerprint']) if (typeof e[k] !== 'string' || !e[k]) throw new TypeError('decision: missing ' + k);
  if (!ALL_ACTIONS.includes(e.action)) throw new TypeError('decision: action');
  if (typeof e.reason !== 'string') throw new TypeError('decision: reason');
  return e;
}
export function appendDecision(list, e) {
  validateEvent(e);
  if (list.some((x) => x.id === e.id)) throw new TypeError('decision: duplicate id ' + e.id);
  if (e.supersedes !== undefined && !list.some((x) => x.id === e.supersedes && x.findingKey === e.findingKey)) throw new TypeError('decision: supersedes must name an earlier decision on the same finding');
  return [...list, e];
}
/** The decision in force for a finding key: the latest non-note one. Notes never replace it. */
function effective(list, key) { for (let i = list.length - 1; i >= 0; i--) if (list[i].findingKey === key && list[i].action !== 'note') return list[i]; return null; }

export function dispositionOf(list, finding, opts = {}) {
  const key = findingKey(finding); const history = list.filter((d) => d.findingKey === key); const notes = history.filter((d) => d.action === 'note');
  const d = effective(list, key);
  if (!d) return { state: 'open', stale: false, decision: null, staleDecision: null, notes, history };
  const stale = d.fingerprint !== fingerprint(finding);
  const ruleVersionChanged = opts.ruleVersion !== undefined && d.ruleVersion !== opts.ruleVersion;
  if (stale) return { state: 'open', stale: true, decision: null, staleDecision: d, notes, history, ruleVersionChanged };
  return { state: DISPOSITION[d.action], stale: false, decision: d, staleDecision: null, notes, history, ruleVersionChanged };
}
export function orphansOf(list, report) {
  const { byKey, ambiguous } = indexFindings(report); const out = []; const done = new Set();
  for (const d of list) { if (done.has(d.findingKey)) continue; done.add(d.findingKey); if (byKey.has(d.findingKey) || ambiguous.has(d.findingKey)) continue; const e = effective(list, d.findingKey); if (e) out.push({ findingKey: d.findingKey, decision: e }); }
  return out;
}
export { findingKey, fingerprint };
