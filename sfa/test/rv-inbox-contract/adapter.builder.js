// RV1 adapter onto the builder's modules (Attention Inbox, local/attention-inbox). Documented in ADAPTER.md.
import { normalizeItems, itemsFromChecks, coverageFromChecks } from '../../src/office/attention-items.js';
import { makeCaseEvent, caseOf, exportStatus as xs, importStatus as is, rowKey } from '../../src/office/case-state.js';
import { buildInbox } from '../../src/office/attention-inbox.js';
import { attentionView } from '../../web/office/attention-view.js';
import { toMinor, formatMinor } from '../../src/report/money.js';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ACTION = { resolved: 'resolve', 'accepted-as-is': 'accept_as_is', open: 'reopen', asked_client: 'ask_client' };
const STATE = { new: 'open', asked_client: 'asked_client', resolved: 'resolved', accepted_as_is: 'accepted-as-is' };
const HIST = { ask_client: 'asked_client', resolve: 'resolved', accept_as_is: 'accepted-as-is', reopen: 'open' };
const world = (inbox) => ({ items: inbox.items, events: inbox.events, coverage: inbox.coverage ?? [], asOf: inbox.now.slice(0, 10) });

export default {
  capabilities: { dates: false, workspaceFile: false, reopenSameItem: false },
  makeResult({ key, client, period, currency, amount, confirmed, runId }) {
    let a = null;
    if (amount !== null && amount !== undefined) { const m = toMinor(amount, currency); a = m === null ? { minor: null, currency, unsafe: true } : { minor: m, currency }; }
    return { itemId: key, source: 'finding', clientId: client, clientLabel: null, periodId: period, periodLabel: period, runId: runId ?? 'run-' + period, title: 'synthetic ' + key,
      evidence: confirmed ? 'confirmed' : 'needs_review', confidence: 'unknown', amount: a, rowsTotal: 1, fingerprint: 'fp-' + key, checkedOn: null };
  },
  newInbox({ now, covered }) { return { items: [], events: [], coverage: covered ? [{ clientId: 'C', periodId: '2026-02', settlementsChecked: 1, nothingFound: 1, notRead: 0 }] : [], now, rejected: [] }; },
  ingest(inbox, results, { now }) {
    inbox.now = now ?? inbox.now;
    const all = [...inbox.items.filter((i) => !results.some((r) => r && rowKey(r) === rowKey(i) && r.clientId)), ...results];
    const n = normalizeItems(all); inbox.items = n.items; inbox.rejected = n.rejected;
  },
  list(inbox) {
    const b = buildInbox(world(inbox)); const rows = [...b.needsYou, ...b.waiting, ...b.closed];
    return rows.map((r) => ({ id: r.key, key: r.item.itemId, client: r.item.clientId, period: r.item.periodId, state: STATE[r.case.state], reason: r.case.decision?.reason ?? null,
      currency: r.item.amount?.currency ?? null, amount: r.item.amount && r.item.amount.minor !== null ? formatMinor(r.item.amount.minor, r.item.amount.currency) : null, confirmed: r.item.evidence === 'confirmed',
      dueDate: null, dueSource: null, reopened: r.case.reopened ? { why: r.case.reopened.why, previous: r.case.reopened.previous } : null,
      history: r.case.history.filter((e) => e.action !== 'note').map((e) => ({ state: HIST[e.action], reason: e.reason, at: e.at })) }))
      .sort((x, y) => (x.client + '|' + x.period + '|' + x.key < y.client + '|' + y.period + '|' + y.key ? -1 : 1));
  },
  transition(inbox, id, state, { reason, now } = {}) {
    const action = ACTION[state]; if (!action) throw new TypeError('unknown state ' + state);
    const item = inbox.items.find((i) => rowKey(i) === id); if (!item) throw new TypeError('no such item');
    inbox.events = [...inbox.events, makeCaseEvent({ item, input: { action, by: 'tester', reason }, at: now })];
  },
  setUserDate() { throw new Error('UNSUPPORTED: the builder has no due dates or user-set dates'); },
  // The builder persists only the status file; the item list is the caller's (host) data. Round trip = items + status file.
  saveToWorkspace(inbox) { return JSON.stringify({ items: inbox.items, status: xs(inbox.events), now: inbox.now }); },
  loadFromWorkspace(bytes) { const j = JSON.parse(bytes); const events = is([], j.status).events; return { items: j.items, events, coverage: [], now: j.now, rejected: [] }; },
  exportStatus(inbox) { return xs(inbox.events); },
  importStatus(inbox, text) { inbox.events = is(inbox.events, text).events; return inbox; },
  summary(inbox) {
    const b = buildInbox(world(inbox)); const byCurrency = {};
    for (const [cur, t] of Object.entries(b.totalsByCurrency)) { const o = {}; for (const [k, v] of [['confirmed', t.confirmed], ['needsReview', t.needsReview]]) if (v.count) o[k] = v.minor === null ? null : formatMinor(v.minor, cur); byCurrency[cur] = o; }
    return { confirmed: b.counts.needsYou.confirmed, needsReview: b.counts.needsYou.needsReview, byCurrency, nothingNeedsYou: b.nothingNeedsYou };
  },
  order(inbox) { return buildInbox(world(inbox)).needsYou.map((r) => r.key); },
  renderText(inbox) {
    const v = attentionView(world(inbox)); const out = [];
    const SKIP = new Set(['key', 'clientId', 'periodId', 'itemId', 'evidence', 'state', 'confidence']);
    const walk = (x, k) => { if (typeof x === 'string') { if (!SKIP.has(k)) out.push(x); } else if (Array.isArray(x)) x.forEach((y) => walk(y, k)); else if (x && typeof x === 'object') for (const [kk, y] of Object.entries(x)) walk(y, kk); };
    walk(v);
    const html = readFileSync(fileURLToPath(new URL('../../web/office/attention.html', import.meta.url)), 'utf8').replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>|<head>[\s\S]*?<\/head>/g, ' ').replace(/<[^>]+>/g, ' ');
    return out.join('\n') + '\n' + html;
  },
  f1: { itemsFromChecks, coverageFromChecks },
};
