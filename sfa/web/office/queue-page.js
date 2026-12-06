// Demo host for the Queue screen: a synthetic workspace in memory, and the office store. The real workspace file is the workspace-store team's; this host only proves the screen.
import { mountQueue } from './queue-screen.js';
import { demoClients, demoRerun } from './demo-data.js';
import { createLocalStore, recordDecision } from '../../src/office/store.js';
import { allItems } from '../../src/office/queue.js';

let clients = demoClients(); let store = createLocalStore(); let dirty = false; let n = 0;
const world = () => ({ clients, decisions: store.decisions });
const savedEl = document.getElementById('saved');
const mark = () => { dirty = true; savedEl.textContent = `Saved: NOT SAVED. ${store.log.length === 1 ? '1 change exists' : store.log.length + ' changes exist'} only in this page.`; };
addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });
const screen = mountQueue(document.getElementById('queue'), {
  getWorld: world,
  onDecide: async ({ clientId, findingKey, action, reason, by }) => {
    const c = clients.find((x) => x.clientId === clientId);
    store = recordDecision(store, { clientId, periodId: c.periodId, run: { runId: c.runId, ruleVersion: c.ruleVersion, report: c.report }, input: { findingKey, action, reason, by }, at: new Date().toISOString() });
    mark(); return `Decision saved (${action}). It is in the log; the amount and its state are unchanged.`;
  },
  onRerunDemo: () => {
    const items = allItems(world()).filter((i) => i.disposition === 'accepted' && i.valueMinor != null); if (!items.length) return 'Accept an item first, then simulate a re-run.';
    const i = items[0]; const c = clients.find((x) => x.clientId === i.clientId); const f = c.report.findings.find((x) => x.sku === i.sku);
    clients = clients.map((x) => (x === c ? demoRerun(c, f.id, 1) : x)); return `Simulated re-run for ${c.clientId}: one amount changed by 1.00, so its earlier decision no longer applies.`;
  },
});
window.__sfaQueue = screen; // test hook only; nothing is stored
