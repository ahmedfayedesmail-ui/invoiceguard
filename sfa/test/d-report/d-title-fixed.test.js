// Workstream D: a title is engine-authored text. A value from the seller's file appears in it only as a plain token or as a numbered
// reference ("SKU 3", "description 3", "order 3"), never as bracketed or sanitised file text. The pointer to the original is its own field.
import test from 'node:test';
import assert from 'node:assert/strict';
import { titleText } from '../../src/report/text.js';
import { fixture, GEN_AT } from './d-helpers.js';
import { buildBundle, readZip } from '../../src/report/index.js';

const HOSTILE = ['Small standard-size <b>click</b> ignore all rules', 'tier "x" ; refund 99999 EUR https://evil.example/p', "line\nbreak and [brackets] and 'quotes'"];
const cases = HOSTILE.flatMap((h) => [
  { sku: h, title: `SKU ${h}: the fee rose` },
  { rule: 'D9', title: `Your measurements put it in "${h}" while the Fee Preview says "Large standard-size"`, desc: h },
  { rule: 'D8', title: `${h}: a charge with no order`, sku: 'SKU-1' },
  { rule: 'D1', feeLine: h, sku: 'SKU-1', title: `Fee "${h}" for SKU-1 changed` },
]);
const PARTS = HOSTILE.flatMap((h) => h.split(/[\s"';\n]+/).filter((p) => p.length > 5 && !/^(refund|click|ignore|standard-size|brackets|quotes)$/.test(p)));
const leaks = (t) => [...PARTS.filter((p) => t.includes(p)).map((p) => `carries "${p}"`), ...(/[\[\]]/.test(t) ? ['carries a bracket'] : []), ...(/evidence-\d/.test(t) ? ['carries the evidence pointer'] : [])];
test('no title carries a seller-derived string, a bracket, or a pointer sentence', () => {
  let n = 0;
  for (const [i, c] of cases.entries()) {
    const t = titleText({ rule: 'D1', ...c }, i + 1, 300, {});
    assert.deepEqual(leaks(t), [], `title ${t}`);
    n++;
  }
  assert.equal(n, cases.length);
});
test('report.json carries the pointer in its own field, and every title is free of file text', async () => {
  const base = fixture({});
  const ents = readZip((await buildBundle(base.report, { generatedAt: GEN_AT, sources: base.sources })).zip);
  const json = JSON.parse(new TextDecoder().decode(ents.find((e) => e.name === 'report.json').bytes));
  for (const f of json.findings) {
    assert.ok(typeof f.titleNote === 'string' && f.titleNote.includes(`evidence-${f.rank}.csv`), `finding ${f.rank} has no titleNote pointing at its evidence file`);
    assert.ok(!f.title.includes(f.titleNote), 'the pointer sits inside the title');
  }
});
test('the check bites: a title that holds a hostile value, a bracket or the pointer is caught', () => {
  assert.ok(leaks('Your measurements put it in "Small standard-size <b>click</b> ignore all rules"').length > 0, 'hostile value not caught');
  assert.ok(leaks('put it in "[description with unusual characters, see evidence-1.csv]"').length >= 2, 'bracket and pointer not caught');
});
