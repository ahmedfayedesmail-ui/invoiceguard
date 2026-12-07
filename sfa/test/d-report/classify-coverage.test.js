// Coverage of the settlement reader's classification, measured on a SYNTHETIC corpus (tools/bench/classify-coverage.mjs).
// This is not a real-world accuracy claim: the corpus is generated from the engine's own observed value list, so what it
// pins is the reader's behaviour on the pairs it has a record of, on pairs it does not, and on a shape it refuses.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

const run = (lines) => {
  const out = join(mkdtempSync(join(tmpdir(), 'cc-')), 'cc.json');
  execFileSync(process.execPath, ['tools/bench/classify-coverage.mjs', '--seed', '20261207', '--lines', String(lines), '--json', out], { cwd: ROOT, encoding: 'utf8' });
  return JSON.parse(readFileSync(out, 'utf8'));
};

test('the reader classifies every audited pair in the synthetic corpus and never gives a line an audited class it does not carry', () => {
  const r = run(200);
  assert.equal(r.seed, 20261207);
  assert.equal(r.synthetic, true);
  assert.equal(r.totals.wrong, 0, 'a line was given an audited class its pair does not carry: ' + JSON.stringify(r.shapes.map((s) => s.byExpected)));
  const byName = new Map(r.shapes.map((s) => [s.shape, s]));
  for (const shape of ['settlement-v2-dot', 'settlement-v2-comma-eur', 'settlement-v2-case-and-space-variants']) {
    const s = byName.get(shape);
    assert.ok(s, 'shape missing: ' + shape);
    for (const [cls, v] of Object.entries(s.byExpected)) assert.equal(v.declined, 0, `${shape} declined ${v.declined} ${cls} lines although every pair in it is listed`);
    assert.ok(Object.values(s.byExpected).every((v) => v.correct > 0), shape + ' classified nothing: ' + JSON.stringify(s.byExpected));
  }
  const mixed = byName.get('settlement-v2-mixed-audited-other-unlisted');
  assert.equal(mixed.byExpected.unlisted.declined, 0, 'a pair that is in no list must be HELD, which counts as correct, not as declined');
  assert.equal(mixed.byExpected.unlisted.wrong, 0, 'an unlisted pair was given a class');
  const legacy = byName.get('settlement-v1-legacy');
  assert.ok(legacy.refused, 'the V1 shape must be refused as a whole, not classified line by line');
});

test('the same seed gives the same corpus and the same numbers', () => {
  const a = run(120), b = run(120);
  assert.deepEqual(a.totals, b.totals, 'two runs with the same seed gave different numbers');
});
