// Synthetic helpers for the office-layer tests. Findings here are shaped like the gate's output; nothing is a real fee.
export function deepFreeze(o) { if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); for (const k of Object.keys(o)) deepFreeze(o[k]); } return o; }
let n = 0;
export function mkFinding(over = {}) {
  n += 1;
  const f = { id: `D1:SYN-SKU-${String(n).padStart(3, '0')}:FBAPerUnitFulfillmentFee:EUR:Amazon.es (SYNTHETIC):2026-09-21`, rule: 'D1', kind: 'sku_fee_step', sku: `SYN-SKU-${String(n).padStart(3, '0')}`, currency: 'EUR', money: 100.5, units: 10, title: 'synthetic finding', formula: 'synthetic formula', refs: [{ file: 0, line: 10 + n }, { file: 0, line: 40 + n }], refsTotal: 2, claimState: 'claimable', claimable: true, reasons: [], doesNotProve: 'synthetic', evidenceClass: null, ...over };
  if (over.claimState && over.claimable === undefined) f.claimable = over.claimState === 'claimable';
  return f;
}
export function mkReport(findings, over = {}) { return { ok: true, reliable: true, findings, explained: [], unchecked: [], health: {}, ...over }; }
export const NOW = (i = 0) => new Date(Date.UTC(2026, 11, 2, 8, 0, i)).toISOString();
