// src/engine/identity.js states a contract in words: the canonical id is an internal join key and never appears on a
// client-facing surface. Until this file existed, that contract was only a comment, which is the silent-guard pattern:
// nothing failed if a renderer started printing the key. This test builds the seller-facing bundle for the corpus cases
// that carry a D7 finding and asserts the key appears nowhere in it.
//
// The grammar comes from identity.js itself (isEngineId), never from a copy written here, so a change to the id shape
// changes what this test looks for. ISO-8601 timestamps are removed before the grammar scan because they legitimately
// contain a fragment the deliberately generous grammar matches ("T00:" in "2026-12-07T00:00:00.000Z"): that is the one
// false positive the grammar's own comment accepts, and a bundle is full of timestamps.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runAudit } from '../../src/engine.js';
import { isEngineId } from '../../src/engine/identity.js';
import * as R from '../../src/report/index.js';

const AT = '2026-12-07T00:00:00.000Z';
const corpus = JSON.parse(readFileSync(new URL('../../corpus/regression-v1.json', import.meta.url), 'utf8'));
const dec = new TextDecoder();
const ISO = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})/g;

// Every word that could be an engine id: a run of characters after a rule-code prefix, kept whole so a part with an
// escaped colon inside it is still one candidate.
const engineIdTokens = (text) => [...new Set([...text.replace(ISO, ' ').matchAll(/[A-Z]{1,3}\d{1,3}:[^\s"',;)\]]*/g)].map((m) => m[0]).filter(isEngineId))];

const withD7 = corpus.cases.filter((c) => runAudit(c.input).findings.some((f) => f.id.startsWith('D7:')));

test('ID-1 a canonical finding id never reaches a seller-facing surface: report.md, findings.csv, next-steps.csv, evidence csv, case text, report.json or MANIFEST.txt', async () => {
  assert.ok(withD7.length > 0, 'no corpus case carries a D7 finding, so this test would check nothing');
  let surfaces = 0, checkedIds = 0;
  for (const c of withD7) {
    const report = runAudit(c.input);
    const ids = report.findings.map((f) => f.id);
    assert.ok(ids.some((i) => i.startsWith('D7:')), `seed ${c.seed} was chosen for its D7 finding and has none`);
    const book = new R.SourceBook(c.input.settlements.map((text, i) => ({ source: 'settlement', fileName: `settlement-${i + 1}.txt`, text })));
    const b = await R.buildBundle(report, { book, generatedAt: AT });
    const files = b.files.map((f) => [f.name, dec.decode(f.bytes)]);
    files.push(['MANIFEST.txt', b.manifest]);
    for (const name of ['report.md', 'findings.csv', 'next-steps.csv', 'report.json', 'MANIFEST.txt']) assert.ok(files.some(([n]) => n === name), `seed ${c.seed}: the bundle has no ${name}`);
    for (const [name, text] of files) {
      surfaces += 1;
      for (const id of ids) { checkedIds += 1; assert.ok(!text.includes(id), `seed ${c.seed}: the canonical id ${id} is printed in ${name}`); }
      const tokens = engineIdTokens(text);
      assert.deepEqual(tokens, [], `seed ${c.seed}: ${name} carries text in the engine's id grammar: ${tokens.join(' | ')}`);
    }
  }
  assert.ok(surfaces >= withD7.length * 5 && checkedIds > 0, `checked ${surfaces} surfaces and ${checkedIds} ids`);
});
