// Demo host for Queue, Sign-off and Log on one synthetic workspace held in memory. The real workspace file is the workspace-store team's.
import { sumText } from '../../src/report/money.js';
import { el } from '../ui/dom.js';
import { demoClients, demoRerun, demoLaterPeriod, demoEarlierPeriod } from './demo-data.js';
import { mountCompare } from './compare-screen.js';
import { tabKeys } from './focus.js';
import { createWorkspace, openWorkspace } from '../../src/workspace/workspace.js';
import { saveOffice, loadOffice } from '../../src/office/persist.js';
import { mountQueue } from './queue-screen.js';
import { mountSignoff } from './signoff-screen.js';
import { mountLog } from './log-screen.js';
import { createLocalStore, recordDecision, recordSignoff, refreshSignoff } from '../../src/office/store.js';
import { findingKey } from '../../src/office/findings.js';
import { allItems } from '../../src/office/queue.js';
import { claimClock, clocksFor } from '../../src/office/claim-clock.js';
import { buildIcs } from '../../src/office/ics.js';
import { proposeClosings, confirmClosing } from '../../src/office/closing.js';
import { parseReimbursements } from '../../src/ingest/index.js';

// The demo clients are added to a real in-memory workspace, so decisions, sign-offs and the log can be saved to and opened from a .sfaws file.
const seqId = (() => { let n = 0; return (bytes) => String(++n).padStart(bytes * 2, '0').slice(-bytes * 2); })();
let ws = createWorkspace({ label: 'Office demo', randomId: seqId });
let clients = demoClients().map((c) => ({ ...c, clientId: ws.addClient(c.label) })); let store = createLocalStore(); let dirty = false; let savedAt = null;
const TODAY = new Date().toISOString().slice(0, 10); // the host owns the clock; the office modules never read one
const nowIso = () => new Date().toISOString();
// SYNTHETIC claim-by window, a test value. Only market ES gets one; every other demo market shows "window not verified".
const DEMO_WINDOW = { market: 'ES', days: 45, sourceId: 'demo.synthetic', source: ['https:', '', 'example.invalid', 'synthetic-demo-window'].join('/'), status: 'official-read', reviewedOn: '2026-12-01' };
const marketOf = (c) => (Number(c.clientId.slice(-1)) % 2 === 0 ? 'DE' : 'ES');
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const anchorsOf = (c) => Object.fromEntries(c.report.findings.map((f, i) => [findingKey(f), addDays('2026-10-01', (i % 5) * 9)]));
// SYNTHETIC reimbursement file: one later row for the first claimable item of each client, plus noise.
function demoReimb(c) {
  const head = 'approval-date\treimbursement-id\tcase-id\tamazon-order-id\treason\tsku\tfnsku\tasin\tcondition\tcurrency-unit\tamount-per-unit\tamount-total\tquantity-reimbursed-total';
  const f = c.report.findings.find((x) => x.claimState === 'claimable' && x.money != null); const rows = [];
  if (f) rows.push(['2026-12-01', 'SYN-RB-' + c.clientId, 'SYN-CASE', '', 'SYNTHETIC', f.sku, '', 'B0SYN', 'Sellable', f.currency, '1.00', sumText(f.money / 2, f.currency), '1'].join('\t'));
  rows.push(['2026-12-01', 'SYN-RB-OTHER', '', '', 'SYNTHETIC', 'SYN-NO-SUCH-SKU', '', 'B0SYN', 'Sellable', 'EUR', '1.00', '5.00', '1'].join('\t'));
  return parseReimbursements([head, ...rows].join('\n'));
}
const reimb = () => Object.fromEntries(clients.map((c) => [c.clientId, demoReimb(c)]));
const run = (c) => ({ runId: c.runId, ruleVersion: c.ruleVersion, report: c.report });
const world = () => ({ clients, decisions: store.decisions, signoffs: store.signoffs, clocks: Object.fromEntries(clients.map((c) => [c.clientId, clocksFor({ run: run(c), market: marketOf(c), window: DEMO_WINDOW, anchors: anchorsOf(c), asOf: TODAY })])) });
const clientOf = (row) => clients.find((c) => c.clientId === row.clientId);
const savedEl = document.getElementById('saved');
// Plain local time for people; ISO stays in the files themselves.
const fmtLocal = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? String(iso ?? '') : d.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) + ' local'; };
const notSaved = () => `Saved: NOT SAVED. ${store.log.length === 1 ? '1 change exists' : store.log.length + ' changes exist'} only in this page${savedAt ? ` (the last saved file is from ${fmtLocal(savedAt)})` : ''}.`;
const mark = () => { dirty = true; savedEl.textContent = notSaved(); signoff.refresh(); log.refresh(); };
const wsMsg = (t) => { document.getElementById('ws-msg').textContent = t; };
document.getElementById('ws-save').addEventListener('click', async () => {
  try {
    saveOffice(ws, store); const r = await ws.save(); download(r.suggestedName, r.bytes, 'application/octet-stream');
    dirty = false; savedAt = r.savedAt; savedEl.textContent = `Saved: ${fmtLocal(savedAt)}. The file was handed to your browser's downloads; this page cannot see where it went. It is client-confidential data.`;
    wsMsg(`Workspace file built (${r.size} bytes, ${r.entries} parts) and handed to your browser's downloads. ${r.warnings.join(' ')}`.trim());
  } catch (e) { wsMsg(`Not saved: ${String(e?.message ?? e)} Your changes are still only in this page.`); }
});
document.getElementById('ws-open').addEventListener('change', async (e) => {
  const f = e.target.files?.[0]; if (!f) return; e.target.value = '';
  try {
    const w2 = await openWorkspace(new Uint8Array(await f.arrayBuffer())); const s2 = await loadOffice(w2, { mode: 'local' });
    const have = new Set(w2.list().map((r) => r.id)); if (clients.some((c) => !have.has(c.clientId)) || have.size !== clients.length) throw new Error('This file belongs to other clients. This demo page only shows its own synthetic clients.');
    ws = w2; store = s2; dirty = false; savedAt = w2.status().savedAt;
    savedEl.textContent = `Saved: ${fmtLocal(savedAt)} (opened from file).`; wsMsg(`Opened. ${store.log.length} log ${store.log.length === 1 ? 'entry' : 'entries'}; the chain was checked and is intact; every part matched the file's record.`);
    queue.refresh(); signoff.refresh(); log.refresh(); compare.refresh();
  } catch (err) { wsMsg(`Refused: ${String(err?.message ?? err)}${err?.entry ? ` (${err.entry})` : ''} Nothing was loaded. The page still shows what it showed before.`); }
});
addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });
function download(name, text, type = 'text/calendar;charset=utf-8') { const url = URL.createObjectURL(new Blob([text], { type })); const a = el('a', { href: url, download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
function eventsFor(c) {
  const w = world().clocks[c.clientId]; const sels = c.report.findings.filter((f) => ['claimable', 'needs_review'].includes(f.claimState));
  return sels.map((f) => ({ f, clk: w.get(findingKey(f)) })).filter((x) => x.clk.deadlineDay).map(({ f, clk }) => ({ clientId: c.clientId, clientLabel: c.label, periodId: c.periodId, findingKey: findingKey(f), sku: f.sku, deadlineDay: clk.deadlineDay, windowSource: clk.source }));
}
const queue = mountQueue(document.getElementById('queue'), {
  getWorld: world,
  getClock: (row) => (['claimable', 'needs_review'].includes(row.state) ? world().clocks[row.clientId]?.get(row.findingKey) ?? null : null),
  getProposal: (row) => { const c = clientOf(row); return c ? proposeClosings({ run: run(c), decisions: store.decisions[c.clientId] ?? [], reimbursements: reimb()[c.clientId], anchors: anchorsOf(c) }).find((p) => p.findingKey === row.findingKey) ?? null : null; },
  onDownloadIcs: (row) => { const c = clientOf(row); const r = buildIcs({ events: eventsFor(c).filter((e) => e.findingKey === row.findingKey), at: nowIso() }); if (!r.count) return 'No reminder: this item has no verified claim-by date.'; download(`claim-by-${c.clientId}-${row.rule}.ics`, r.text); return 'Reminder file downloaded. It was built in this page; nothing was sent anywhere.'; },
  onDecide: async ({ clientId, findingKey: key, action, reason, by }) => {
    const c = clients.find((x) => x.clientId === clientId);
    if (action === 'close_reimbursed') store = confirmClosing(store, { clientId, periodId: c.periodId, run: run(c), reimbursements: reimb()[clientId], anchors: anchorsOf(c), findingKey: key, reason, by, at: nowIso() });
    else store = recordDecision(store, { clientId, periodId: c.periodId, run: run(c), input: { findingKey: key, action, reason, by }, at: nowIso() });
    mark(); return `Decision saved (${action}). It is in the log; the amount and its state are unchanged.`;
  },
  onRerunDemo: () => {
    const items = allItems({ clients, decisions: store.decisions }).filter((i) => i.disposition === 'accepted' && i.valueMinor != null); if (!items.length) return 'Accept an item first, then simulate a re-run.';
    const i = items[0]; const c = clients.find((x) => x.clientId === i.clientId); const f = c.report.findings.find((x) => x.sku === i.sku);
    clients = clients.map((x) => (x === c ? demoRerun(c, f.id, 1) : x)); return `Simulated re-run for ${c.clientId}: one amount changed by 1.00, so its earlier decision no longer applies.`;
  },
});
const signoff = mountSignoff(document.getElementById('signoff'), {
  getWorld: world,
  onAction: async ({ clientId, periodId, action, by, note }) => { const c = clients.find((x) => x.clientId === clientId); store = recordSignoff(store, { clientId, periodId, run: run(c), action, by, note, at: nowIso(), clocks: world().clocks[clientId] }); store = refreshSignoff(store, { clientId, periodId, run: run(c), at: nowIso() }); mark(); queue.refresh(); return `Recorded: ${action}.`; },
  onDownloadIcs: (clientId) => { const c = clients.find((x) => x.clientId === clientId); const r = buildIcs({ events: eventsFor(c), at: nowIso() }); if (!r.count) return 'No reminders: no item of this client has a verified claim-by date.'; download(`claim-by-${clientId}.ics`, r.text); return `${r.count} reminder${r.count === 1 ? '' : 's'} downloaded. Built in this page; nothing was sent anywhere.`; },
});
const log = mountLog(document.getElementById('log'), { getLog: () => store.log });
const compare = mountCompare(document.getElementById('compare'), {
  getClients: () => clients,
  getPeriods: (cid) => { const i = clients.findIndex((c) => c.clientId === cid); if (i < 0 || i === clients.length - 1) return i < 0 ? [] : [demoEarlierPeriod(clients[i])]; return [demoEarlierPeriod(clients[i]), demoLaterPeriod(clients[i], i === 3 ? { ruleVersion: 'demo-rv2' } : {})]; },
});
const tabs = { queue: ['t-queue', 'queue'], signoff: ['t-signoff', 'signoff'], compare: ['t-compare', 'compare'], log: ['t-log', 'log'] };
for (const [name, [btn, pane]] of Object.entries(tabs)) document.getElementById(btn).addEventListener('click', () => { for (const [n2, [b2, p2]] of Object.entries(tabs)) { const on = n2 === name; document.getElementById(b2).setAttribute('aria-selected', on ? 'true' : 'false'); document.getElementById(b2).setAttribute('tabindex', on ? '0' : '-1'); document.getElementById(b2).className = 'q-tab' + (on ? ' on' : ''); document.getElementById(p2).hidden = !on; } if (name === 'queue') queue.refresh(); if (name === 'signoff') signoff.refresh(); if (name === 'log') log.refresh(); if (name === 'compare') compare.refresh(); });
const tabEls = Object.values(tabs).map(([b]) => document.getElementById(b));
tabKeys(tabEls, (j) => tabEls[j].click());
window.__sfaOffice = { queue, signoff, log, compare };
