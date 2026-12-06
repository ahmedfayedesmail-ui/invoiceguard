// Merge chunk results into one table. Violations of kind duplicate_input_raised_amount whose finding is unreliable_file are reclassified: that state is excluded from totals.
import { readdirSync, readFileSync } from 'node:fs';
const dir = new URL('./out/', import.meta.url); const T = { cases: 0, rows: 0, bytes: 0, ms: { gen: 0, engine: 0, bundle: 0 }, rules: {}, viol: {}, exact: { d1: 0, d1n: 0 }, claimableCases: 0, claimableMinor: 0, peakRssMB: 0, byOverlay: {}, bySize: {}, errors: 0 };
const add = (o, k, n) => { o[k] = (o[k] || 0) + n; };
for (const f of readdirSync(dir).filter((x) => x.startsWith('chunk-'))) {
  const S = JSON.parse(readFileSync(new URL(f, dir), 'utf8'));
  for (const k of ['cases', 'rows', 'bytes', 'claimableCases', 'claimableMinor']) T[k] += S[k]; for (const k of ['gen', 'engine', 'bundle']) T.ms[k] += S.ms[k];
  for (const [r, v] of Object.entries(S.rules)) for (const k of ['tp', 'fp', 'fn']) { T.rules[r] ??= { tp: 0, fp: 0, fn: 0 }; T.rules[r][k] += v[k]; }
  T.exact.d1 += S.exact.d1; T.exact.d1n += S.exact.d1n; T.peakRssMB = Math.max(T.peakRssMB, S.peakRssMB); T.errors += S.skippedErrors.length;
  for (const [o, v] of Object.entries(S.byOverlay)) { T.byOverlay[o] ??= { cases: 0 }; T.byOverlay[o].cases += v.cases; } for (const [o, v] of Object.entries(S.bySize)) { T.bySize[o] ??= { cases: 0, rows: 0 }; T.bySize[o].cases += v.cases; T.bySize[o].rows += v.rows; }
}
const dets = {}; for (const f of readdirSync(dir).filter((x) => x.startsWith('viol-'))) for (const l of readFileSync(new URL(f, dir), 'utf8').split('\n').filter(Boolean)) { const v = JSON.parse(l); if (v.kind === 'duplicate_input_raised_amount' && /unreliable_file|unverified_file/.test(v.info)) v.kind = 'dup_raised_in_unreliable_file (excluded from totals, informational)'; if (v.kind === 'missed' || v.kind === 'false_positive') { add(dets, v.kind + ' ' + String(v.info).split(' ')[0] + ' ' + String(v.info).split(' ')[1]?.split(':')[0], 1); continue; } add(T.viol, v.kind, 1); }
T.missedFpDetail = dets; console.log(JSON.stringify(T, null, 1));
