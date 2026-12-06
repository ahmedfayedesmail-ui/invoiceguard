// Synthetic order case log with faults planted on purpose. The truth comes from the plan, never from the analysis.
// Seeded: the same seed gives the same log. All of it is synthetic; it is never real, anonymised or representative.
import { SYNTHETIC_LABEL } from './event-log.js';
const MIN = 60000, DAY = 86400000, HOUR = 3600000;
function prng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const PATH = ['Order placed', 'Approved', 'Picked', 'Shipped', 'Invoiced', 'Paid'];
// Planted: the wait from Picked to Shipped is long (2 to 5 days), every other wait is under 3 hours.
// Planted: every 10th order has two Approved lines at one moment (a same-moment repeat); every 25th has Approved again 20 minutes later (a later repeat).
export function makePlantedLog({ seed = 5, cases = 300 } = {}) {
  const rnd = prng(seed), between = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));
  const events = []; let line = 0, start = Date.UTC(2026, 0, 5, 8, 0, 0);
  const sameMoment = [], later = [];
  const gap = { Approved: [5 * MIN, 60 * MIN], Picked: [10 * MIN, 120 * MIN], Shipped: [2 * DAY, 5 * DAY], Invoiced: [10 * MIN, 60 * MIN], Paid: [10 * MIN, 150 * MIN] };
  const waits = [];
  for (let i = 0; i < cases; i++) {
    const id = 'SYN-' + String(i + 1).padStart(5, '0'); let t = start;
    PATH.forEach((a, k) => {
      if (k > 0) { const g = between(...gap[a]); t += g; if (a === 'Shipped') waits.push(g); }
      const ev = (at) => events.push({ caseId: id, activity: a, timestamp: at, precision: 'time', actor: null, amountCents: 0, currency: null, source: { file: 0, line: ++line, settlementId: '' }, synthetic: true });
      ev(t);
      if (a === 'Approved' && i % 10 === 4) { ev(t); sameMoment.push(id); }
      if (a === 'Approved' && i % 25 === 7) { ev(t + 20 * MIN); t += 20 * MIN; later.push(id); }
    });
    start += between(1, 6) * MIN;
  }
  const s = waits.slice().sort((x, y) => x - y);
  const med = s.length % 2 ? s[(s.length - 1) / 2] : Math.round((s[s.length / 2 - 1] + s[s.length / 2]) / 2);
  return { log: { meta: { origin: 'synthetic', label: SYNTHETIC_LABEL }, events },
    truth: { cases, events: events.length, slowStep: { from: 'Picked', to: 'Shipped', medianMs: med }, sameMomentRepeatCases: sameMoment, laterRepeatCases: later } };
}
