// R3: independent re-run of the W3 D5 panel with a fresh seed family (not 7919+31i). Synthetic Technical. usage: REPS=200 SEED0=104729 node d5-fresh.mjs
import { runD5 } from '../../src/engine/rules/d5-referral-rate.js';
import { DEFAULTS } from '../../src/engine/shared.js';
import { rowsFor } from '../../bench/w3/d5-panel.mjs';
const reps = Number(process.env.REPS ?? 200), s0 = Number(process.env.SEED0 ?? 104729);
const bands = [[1, 3], [3, 5], [5, 10]], drifts = [0, 0.30, 0.40, 0.45, 0.50];
const cells = [];
for (const band of bands) for (const drift of drifts) { const row = { band: band.join('-'), drift }; for (const rate of [8, 15]) { let f = 0; for (let i = 0; i < reps; i++) if (runD5({ p: { ...DEFAULTS }, all: rowsFor(s0 + i * 53, band, rate, drift) }).findings.length) f++; row['r' + rate] = f; } row.n = reps; row.pooled = row.r8 + row.r15; cells.push(row); }
console.log(JSON.stringify(cells));
