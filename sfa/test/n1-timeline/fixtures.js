// N1 fixtures: SYNTHETIC only (gen/generate.js). Three consecutive months for one client, with true boundary steps.
import { generate } from '../../gen/generate.js';
import { runAudit } from '../../src/index.js';
export { newWs, clock, ids, openWorkspace, zipStore, readZip, sha256Hex, rezip } from '../b2-workspace/fixtures.js';

const cache = new Map();
/** One synthetic month: { report, sources, start, end }. faults are generate() faults with day relative to the month start. */
export function month(seed, startDate, days, { faults = [], currency = 'EUR', marketplace } = {}) {
  const key = JSON.stringify([seed, startDate, days, faults, currency, marketplace]);
  if (!cache.has(key)) {
    const g = generate({ seed, periodDays: days, days, startDate, currency, faults, ...(marketplace ? { marketplace } : {}) });
    const end = new Date(Date.parse(startDate + 'T00:00:00Z') + (days - 1) * 86400000).toISOString().slice(0, 10);
    cache.set(key, { report: runAudit({ settlements: g.files }), sources: g.files.map((text) => ({ source: 'settlement', text })), start: startDate, end, files: g.files });
  }
  return cache.get(key);
}
export const step = (sku, newFee, day = 0) => ({ kind: 'fee_step', sku, day, newFee });
export async function store(ws, clientId, label, m, extra = {}) {
  return ws.addPeriod(clientId, { label, report: m.report, sources: m.sources, periodStart: m.start, periodEnd: m.end, ...extra });
}
/** Sep (no step), Oct (SKU-002 steps to 1100 on day 0), Nov (SKU-002 stays; SKU-003 steps to 900 on day 0). */
export const SEP = () => month(11, '2026-09-01', 30);
export const OCT = () => month(12, '2026-10-01', 31, { faults: [step('SYN-SKU-002', 1100)] });
export const NOV = () => month(13, '2026-11-01', 30, { faults: [step('SYN-SKU-002', 1100), step('SYN-SKU-003', 900)] });
