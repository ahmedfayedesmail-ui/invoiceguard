// Nothing internal may appear on a surface the client reads. Two leaks reached a client document before this test
// existed: a raw engine id in the markdown report and a paste marker in the evidence panel.
//
// The test renders the human-readable surfaces from a synthetic run and scans every line. It prints how many
// artefacts and lines it examined, and fails when that count is zero, so a scan that never ran cannot read as clean.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../../gen/generate.js';
import { runAudit } from '../../src/engine.js';
import { reportMarkdown, evidencePack } from '../../src/export.js';
import { observed } from '../../tools/lib/observed.mjs';

const FORBIDDEN = [
  [/^=+/, 'a marker line of equals signs'],
  [/PASTE FROM/i, 'a paste hand-off marker'],
  [/\bD(?:[1-9]|10)\b/, 'a rule code'],
  [/\bD(?:[1-9]|10):\S*:/, 'an engine id'],
  [/finding-\d+-[0-9a-f]{6,}/, 'a finding hash reference'],
];

// A marketplace name is the connector boundary showing through a sentence the client reads. The wording pass that
// removes it is open; this count is a ratchet so the number can only go down. Lower the number here when it does.
const MARKETPLACE_BASELINE = 6; // measured today: 6 of 136 lines on the rendered surfaces
const MARKETPLACE = /amazon/i;

function surfaces() {
  const g = generate({ seed: 5, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 1100 }] });
  const input = { settlements: g.files };
  const report = runAudit(input);
  assert.equal(report.ok, true, 'the synthetic run must succeed for the scan to mean anything');
  const texts = g.files;
  const out = [{ name: 'report.md', text: reportMarkdown(report) }];
  for (const [i, f] of (report.findings ?? []).entries()) {
    const pack = evidencePack(report, f, texts);
    out.push({ name: `evidence ${i + 1}`, text: pack.text });
  }
  return out;
}

test('no client-readable surface carries an internal marker, a rule code, an engine id or a finding hash', () => {
  const arts = surfaces();
  assert.equal(observed(arts.length, 'client surfaces rendered'), arts.length);
  let lines = 0;
  const hits = [];
  for (const a of arts) {
    for (const [n, line] of a.text.split('\n').entries()) {
      lines++;
      for (const [re, what] of FORBIDDEN) if (re.test(line)) hits.push(`${a.name} line ${n + 1}: ${what} -> ${line.slice(0, 120)}`);
    }
  }
  assert.equal(observed(lines, 'client surface lines scanned'), lines);
  assert.deepEqual(hits, [], `internal text reached a client surface:\n${hits.join('\n')}`);
});

test('marketplace names on a client surface do not grow while the wording pass is open', () => {
  const arts = surfaces();
  assert.equal(observed(arts.length, 'client surfaces rendered'), arts.length);
  let lines = 0; let hits = 0; const where = [];
  for (const a of arts) {
    for (const line of a.text.split('\n')) {
      lines++;
      if (MARKETPLACE.test(line)) { hits++; if (where.length < 5) where.push(`${a.name}: ${line.slice(0, 90)}`); }
    }
  }
  assert.equal(observed(lines, 'client surface lines scanned'), lines);
  console.log(`marketplace names on client surfaces: ${hits} of a limit of ${MARKETPLACE_BASELINE} (${lines} lines scanned)`);
  assert.ok(hits <= MARKETPLACE_BASELINE, `marketplace names on client surfaces grew from ${MARKETPLACE_BASELINE} to ${hits}:\n${where.join('\n')}`);
});
