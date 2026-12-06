// Synthetic Technical only. Direct D5 C8-style panel, defaults unchanged.
import { runD5 } from '../../src/engine/rules/d5-referral-rate.js';
import { DEFAULTS } from '../../src/engine/shared.js';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
const reps = Number(process.env.REPS ?? 320);
const bands = [[1, 3], [3, 5], [5, 10], [10, 20], [20, 50], [50, 100]];
function rng(seed) { let n = seed; return () => { n = (Math.imul(n, 1664525) + 1013904223) >>> 0; return n / 2 ** 32; }; }
export function rowsFor(seed, band, rate, drift) {
  const r = rng(seed); const rows = [];
  const anchor = band[0] + 0.1 * (band[1] - band[0]) + r() * 0.8 * (band[1] - band[0]);
  for (let i = 0; i < 30; i++) {
    const price = Math.round((Math.max(band[0], Math.min(band[1], anchor * (0.96 + r() * 0.08)))) * 100) / 100;
    const pct = rate + (i >= 15 ? drift : 0);
    const comm = Math.round((price * pct / 100 + 1e-10) * 100) / 100;
    const base = { sku: 'W3', orderId: 'O' + i, orderItemCode: 'I' + i, currency: 'EUR', marketplace: 'Amazon.de', t: i, day: '2026-01-' + String(i + 1).padStart(2, '0'), qty: 1, type: 'Order', file: 0, line: 2 * i + 2 };
    rows.push({ ...base, cls: 'item_price', desc: 'Principal', amount: price }, { ...base, line: base.line + 1, cls: 'referral_fee', desc: 'Commission', amount: -comm });
  }
  return rows;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
const cells = [];
for (const band of bands) for (const rate of [8, 15]) for (const drift of [0, 0.30, 0.40, 0.45, 0.50, 0.75, 1]) {
  let flagged = 0, listed = 0; const examples = [];
  for (let i = 0; i < reps; i++) {
    const out = runD5({ p: { ...DEFAULTS }, all: rowsFor(7919 + i * 31, band, rate, drift) });
    if (out.findings.length) { flagged++; if (examples.length < 3) examples.push(i); }
    if (out.unchecked.length) listed++;
  }
  cells.push({ band, rate, drift, n: reps, flagged, listed, examples });
}
console.log(JSON.stringify({ commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), srcDirty: !!execFileSync('git', ['status', '--porcelain', 'sfa/src'], { cwd: new URL('../../../', import.meta.url), encoding: 'utf8' }).trim(), validation: 'Synthetic Technical', cells }, null, 2));

}
