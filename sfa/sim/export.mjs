// Writes sample cases as plain files for an independent reader: node sim/export.mjs OUTDIR N [maxBytesPerCase]
// Each case: settlement files (as the seller would upload), preview.txt when present, and inputs.json (what the seller typed in). Ground truth goes to OUTDIR-truth, a separate folder, held back until the reader has produced its answers. SYNTHETIC ONLY.
import { mkdirSync, writeFileSync } from 'node:fs';
import { generate } from '../gen/generate.js';
import { sellerCase } from './fleet.mjs';
import { shuffleRows, agreesPreview } from './overlays.mjs';
const [out, nArg, maxArg] = [process.argv[2], Number(process.argv[3] || 100), Number(process.argv[4] || 400000)];
mkdirSync(out, { recursive: true }); let n = 0, bytes = 0; const index = [];
for (let id = 1; id <= 10000 && n < nArg; id += 7) {
  const c = sellerCase(id); if (!['none', 'shuffle', 'previewAgrees', 'noPreview'].includes(c.overlay)) continue;
  const g = generate(c.config); const b = g.files.reduce((a, f) => a + f.length, 0); if (b > maxArg) continue;
  let prev = g.feePreview; if (c.overlay === 'previewAgrees') prev = agreesPreview(prev); const files = c.overlay === 'shuffle' ? shuffleRows(g.files, id) : g.files; const dir = `${out}/case-${String(id).padStart(5, '0')}`; mkdirSync(dir, { recursive: true });
  files.forEach((t, i) => writeFileSync(`${dir}/settlement-${i + 1}.txt`, t));
  if (prev && c.overlay !== 'noPreview') writeFileSync(`${dir}/fee-preview.txt`, typeof prev === 'string' ? prev : JSON.stringify(prev));
  const sur = c.config.faults.find((f) => f.kind === 'surcharge'); writeFileSync(`${dir}/inputs.json`, JSON.stringify({ declared: g.declared, surcharge: sur ? { descPattern: 'Surcharge', ratePct: 3.5, startDate: '2026-01-01', source: 'synthetic input' } : null }, null, 1));
  mkdirSync(`${out}-truth`, { recursive: true }); writeFileSync(`${out}-truth/case-${String(id).padStart(5, '0')}.json`, JSON.stringify({ id, overlay: c.overlay, profile: c.profile, ledger: g.ledger.map(({ rows, ...l }) => ({ ...l, rowCount: rows.length })) }, null, 1));
  index.push({ id, overlay: c.overlay, ...c.profile, bytes: b }); n++; bytes += b;
}
writeFileSync(`${out}/INDEX.json`, JSON.stringify(index, null, 1)); console.log(JSON.stringify({ cases: n, bytes }));
