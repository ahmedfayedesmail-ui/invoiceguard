// Demo host for the Portfolio screen: a synthetic multi-client, multi-period workspace in memory plus the office
// store. The real workspace file is the workspace-store team's; this host only proves the screen.
import { mountPortfolio } from './portfolio-screen.js';
import { demoWorkspace } from './portfolio-demo.js';
import { createLocalStore, recordDecision } from '../../src/office/store.js';
import { findingKey } from '../../src/office/findings.js';
import { claimClock } from '../../src/office/claim-clock.js';

const clients = demoWorkspace(); let store = createLocalStore(); let dirty = false;
const TODAY = new Date().toISOString().slice(0, 10); // the host owns the clock; the office modules never read one
// SYNTHETIC claim-by window, a test value. Only the synthetic 'ES' market gets one; every other market shows that
// the window is not verified. Labelled as made-up in the page header.
const DEMO_WINDOW = { market: 'ES', days: 45, sourceId: 'demo.synthetic', source: ['https:', '', 'example.invalid', 'synthetic-demo-window'].join('/'), status: 'official-read', reviewedOn: '2026-12-01' };
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);

const periodOf = (clientId, periodId) => clients.find((c) => c.clientId === clientId)?.periods.find((p) => p.periodId === periodId);
const clockFor = ({ clientId, periodId, findingKey: key }) => {
  const c = clients.find((x) => x.clientId === clientId); const p = periodOf(clientId, periodId);
  if (!c || !p?.report) return null;
  const idx = p.report.findings.findIndex((f) => findingKey(f) === key); if (idx < 0) return null;
  return claimClock({ market: c.market, window: DEMO_WINDOW, anchorDay: addDays('2026-10-01', (idx % 5) * 9), asOf: TODAY });
};

const savedEl = document.getElementById('saved');
const mark = () => { dirty = true; savedEl.textContent = `Saved: NOT SAVED. ${store.log.length === 1 ? '1 change exists' : store.log.length + ' changes exist'} only in this page.`; };
addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

const screen = mountPortfolio(document.getElementById('portfolio'), {
  getWorld: () => ({ clients, decisions: store.decisions, clockFor }),
  onDecide: async ({ clientId, periodId, findingKey: key, action, reason, by }) => {
    const p = periodOf(clientId, periodId);
    store = recordDecision(store, { clientId, periodId, run: { runId: p.runId, ruleVersion: p.ruleVersion, report: p.report }, input: { findingKey: key, action, reason, by }, at: new Date().toISOString() });
    mark(); return `Decision saved (${action}). It is in the log; the amount and its state are unchanged.`;
  },
});
window.__sfaPortfolio = { screen, logLength: () => store.log.length }; // test hook only; nothing is stored
