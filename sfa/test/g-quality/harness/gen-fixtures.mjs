// Writes every scenario to test/harness/fixtures/<id>/ : settlement-N.txt, feepreview.txt, input.json (other inputs), expected.json (complaint + expectations).
// Run after changing scenarios.js:  node test/harness/gen-fixtures.mjs   (the scenario test fails if fixtures and builders disagree)
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { SCENARIOS } from './scenarios.js';
const FIX = fileURLToPath(new URL('./fixtures/', import.meta.url)); rmSync(FIX, { recursive: true, force: true }); mkdirSync(FIX, { recursive: true });
for (const s of SCENARIOS) {
  const b = s.build(); const d = FIX + s.id + '/'; mkdirSync(d);
  b.input.settlements.forEach((t, i) => writeFileSync(d + `settlement-${i + 1}.txt`, t));
  if (b.input.feePreview) writeFileSync(d + 'feepreview.txt', b.input.feePreview);
  const { settlements, feePreview, ...rest } = b.input; writeFileSync(d + 'input.json', JSON.stringify(rest, null, 1) + '\n');
  writeFileSync(d + 'expected.json', JSON.stringify({ id: s.id, synthetic: true, complaint: s.complaint, expect: s.expect }, (k, x) => (x instanceof RegExp ? { re: x.source } : x), 1) + '\n');
}
console.log(`wrote ${SCENARIOS.length} scenarios to ${FIX}`);
