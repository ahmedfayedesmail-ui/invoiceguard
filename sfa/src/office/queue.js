// The cross-client queue (docs/ACCOUNTING-WORKFLOW.md S2). Read-only over gate reports plus the decisions overlay.
// Value shown is the gate's own money for the finding, as integer minor units. Currencies are never mixed. Estimates have their own lane.
import { toMinor } from '../report/money.js';
import { figureFor } from '../report/figure.js';
import { STATE_TEXT } from '../report/state.js';
import { clean } from '../report/text.js';
import { findingKey, fingerprint, indexFindings } from './findings.js';
import { dispositionOf } from './decisions.js';

export const LANES = ['review', 'estimates', 'held'];
const LANE_OF = { claimable: 'review', needs_review: 'review', listing_only: 'review', advisory: 'review', estimate_only: 'estimates', unreliable_file: 'held', unverified_file: 'held' };
const laneOf = (state) => LANE_OF[state] ?? 'held';
function valueOf(f, state) {
  if (state !== 'claimable' && state !== 'needs_review' && state !== 'estimate_only') return null; // listing, advisory, held: no number, by design
  if (state === 'needs_review' && f.money == null) return null; // extraMoney on a needs-review item is an estimate figure, never needs-review money (N2, RN2 D2)
  // The amount is figure.js's decision, one definition for every view: a refused figure (two different amounts, a money field that is not a number,
  // a currency that is not three letters, an amount not exact in minor units) is carried as no number, so the lane's sum becomes unavailable, never smaller.
  const g = figureFor(f, state);
  const kind = state === 'estimate_only' ? 'extraMoney' : 'money';
  if (g.status === 'refused') return { kind, minor: null };
  if (g.status !== 'ok' || g.minor == null) return null;
  return { kind, minor: g.minor };
}
/** discovered -> in_review -> decided -> closed. A sign-off closes only items that carry a decision. */
export function caseStage(disp, signoffState) {
  if (disp.state === 'accepted' || disp.state === 'dismissed' || disp.state === 'filed_outside' || disp.state === 'closed_reimbursed') return signoffState === 'signed_off' ? 'closed' : 'decided';
  if (disp.state === 'deferred' || disp.stale || (disp.notes?.length ?? 0) > 0) return 'in_review';
  return 'discovered';
}
function reasonSentence(f, state) {
  const r = (f.reasons ?? []).find((x) => x && x.text); if (r) return clean(r.text, 240);
  return clean(f.title ?? STATE_TEXT[state] ?? '', 240);
}
/** All items of all clients, before filters. */
export function allItems({ clients, decisions, signoffStates = {} }) {
  const out = [];
  for (const c of clients) {
    const { ambiguous } = indexFindings(c.report); const list = decisions?.[c.clientId] ?? [];
    for (const f of c.report?.findings ?? []) {
      const key = findingKey(f); if (ambiguous.has(key)) continue;
      const state = f.claimState ?? 'unknown'; const disp = dispositionOf(list, f, { ruleVersion: c.ruleVersion }); const v = valueOf(f, state);
      out.push({ clientId: c.clientId, clientLabel: c.label ?? null, periodId: c.periodId, runId: c.runId, findingKey: key, rule: f.rule ?? null, sku: f.sku ?? null, state, stateText: STATE_TEXT[state] ?? 'claim state not recognised; nothing is counted', lane: laneOf(state),
        currency: f.currency ?? null, valueMinor: v ? v.minor : null, valueKind: v ? v.kind : null, valueRefused: !!v && v.minor === null, reason: reasonSentence(f, state), refsTotal: f.refsTotal ?? (f.refs?.length ?? 0), fingerprint: fingerprint(f),
        disposition: disp.state, stale: disp.stale, hasHistory: disp.history.length > 0, noteCount: disp.notes.length, ruleVersionChanged: !!disp.ruleVersionChanged, stage: caseStage(disp, signoffStates[c.clientId + '/' + c.periodId]) });
    }
  }
  return out;
}
const cmp = (a, b) => {
  const av = a.valueMinor, bv = b.valueMinor;
  if ((av == null) !== (bv == null)) return av == null ? 1 : -1;
  if (av != null && av !== bv) return bv - av;
  return a.clientId < b.clientId ? -1 : a.clientId > b.clientId ? 1 : a.findingKey < b.findingKey ? -1 : a.findingKey > b.findingKey ? 1 : 0;
};
export function buildQueue(world, filters = {}) {
  const all = allItems(world); const lane = LANES.includes(filters.lane) ? filters.lane : 'review'; const disposition = filters.disposition ?? 'open';
  const counts = {}; for (const i of all) if (i.currency) counts[i.currency] = (counts[i.currency] ?? 0) + 1;
  const currency = filters.currency ?? Object.keys(counts).sort((a, b) => counts[b] - counts[a] || (a < b ? -1 : 1))[0] ?? null;
  const base = all.filter((i) => i.lane === lane && (disposition === 'all' || i.disposition === disposition) && (!filters.clientId || i.clientId === filters.clientId) && (!filters.rule || i.rule === filters.rule));
  const otherCurrencies = {}; for (const i of base) if (i.currency && i.currency !== currency) otherCurrencies[i.currency] = (otherCurrencies[i.currency] ?? 0) + 1;
  const items = base.filter((i) => i.currency === null || i.currency === currency).sort(cmp);
  return { items, currency, lane, disposition, otherCurrencies, total: items.length };
}
/** Minor-unit sums per currency and state. Only items that carry a number are added; held, listing and advisory items add to nothing. */
export function queueTotals(items) {
  // Fail closed (NS): a sum that crosses the exact range becomes null plus an Unsafe flag, never a rounded Number.
  const t = {};
  for (const i of items) {
    if (i.valueRefused && i.currency) { const c = (t[i.currency] ??= {}); c[i.state] = null; c[i.state + 'Unsafe'] = true; continue; } // a refused figure makes the sum unknown, never a smaller number
    if (i.valueMinor == null || !i.currency) continue;
    const c = (t[i.currency] ??= {});
    if (c[i.state + 'Unsafe']) continue;
    const sum = (c[i.state] ?? 0) + i.valueMinor;
    if (!Number.isSafeInteger(sum)) { c[i.state] = null; c[i.state + 'Unsafe'] = true; continue; }
    c[i.state] = sum;
  }
  return t;
}
