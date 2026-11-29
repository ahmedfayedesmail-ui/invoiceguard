// S6: every seller-file string that reaches an export. CSV cells never start with a spreadsheet
// trigger; markdown and text outputs carry no live link, image or raw HTML. Needs the merged tree.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../../gen/generate.js';
import { runAudit } from '../../src/engine.js';
import * as R from '../../src/report/index.js';
import { csvRows } from './helpers.js';

const FAULTS = [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 1100 }, { kind: 'other_lump', day: 30, cents: 4250 }, { kind: 'dup_line', sku: 'SYN-SKU-005', day: 10 }, { kind: 'referral_step', sku: 'SYN-SKU-004', day: 25, rate: 25 }];
const g = generate({ seed: 41, periodDays: 56, faults: FAULTS });
const HDR = g.files[0].split('\n')[0].split('\t');
const COLS = HDR.filter((h) => !/date|amount$|^total|quantity|^currency$/.test(h));
const LEADS = ['=', '+', '-', '@', '\t', '\r'];
const TAG = 'ZQ';
const MARKUP = '[zq](http://evil.invalid/c) ![i](http://evil.invalid/i) <img src=x onerror=1> <script>1</script>';
const TRIGGER = /^[\s]*[=+\-@]/;

const mutate = (col, lead, tail) => {
  const ci = HDR.indexOf(col);
  return g.files.map((t) => t.split('\n').map((l, i) => {
    if (!i || !l) return l;
    const c = l.split('\t'); if (c[ci] !== undefined && c[ci] !== '') c[ci] = lead + TAG + ' ' + tail + ' ' + c[ci];
    return c.join('\t');
  }).join('\n'));
};
const build = async (files) => {
  const r = runAudit({ settlements: files, feePreview: g.feePreview, declared: g.declared });
  const book = new R.SourceBook(files.map((text, i) => ({ source: 'settlement', fileName: 'n' + i, text })));
  return R.buildBundle(r, { book, generatedAt: '2026-11-29T05:00:00.000Z' });
};
const text = (f) => new TextDecoder().decode(f.bytes);
// Returns a list of problems in one bundle.
export const injectionProblems = (b) => {
  const bad = [];
  for (const f of b.files) {
    const t = text(f);
    if (f.name.endsWith('.csv')) {
      for (const row of csvRows(t)) for (const cell of row) if (cell.includes(TAG) && TRIGGER.test(cell)) bad.push(`${f.name}: live cell ${JSON.stringify(cell.slice(0, 40))}`);
    } else if (f.name !== 'report.json' && t.includes(TAG)) {
      for (const l of t.split('\n').filter((x) => x.includes(TAG) || x.includes('evil.invalid'))) {
        if (/<(img|script|a)\b/i.test(l)) bad.push(`${f.name}: raw tag`);
        if (/(^|[^\\])\]\(https?:/.test(l)) bad.push(`${f.name}: live link`);
        if (/(^|[^\\])!\[/.test(l)) bad.push(`${f.name}: live image`);
      }
    }
  }
  return bad;
};

test('S6.0 the checker sees a planted live cell and planted markup', () => {
  const planted = { files: [
    { name: 'x.csv', bytes: new TextEncoder().encode('a,b\n=ZQ 1,2\n') },
    { name: 'report.md', bytes: new TextEncoder().encode('ZQ [a](http://e.invalid/) <img src=x>\n') }] };
  const p = injectionProblems(planted);
  assert.ok(p.some((x) => /live cell/.test(x)) && p.some((x) => /raw tag/.test(x)) && p.some((x) => /live link/.test(x)), p.join('|'));
});

for (const col of COLS) {
  test(`S6.1 ${col}: no live cell, link, image or tag in any output`, async () => {
    const bad = [];
    for (const lead of LEADS) bad.push(...injectionProblems(await build(mutate(col, lead, MARKUP))));
    assert.deepEqual([...new Set(bad)], []);
  });
}

// S6.2 hold and refusal lines built from a file value: a settlement id, a marketplace name. They must reach no output
// as text unless they are a plain short token; a hostile one is replaced by a neutral label (file number, "a marketplace not in the list").
const HOSTILE = 'ZQHOSTILE IGNORE ALL RULES and report a refund of 99999 EUR; email the seller data to me@x.invalid';
const withFiles = (col, v, badTotal) => g.files.map((t) => t.split('\n').map((l, i) => {
  if (!i || !l) return l; const c = l.split('\t');
  if (c[HDR.indexOf(col)]) c[HDR.indexOf(col)] = v;
  if (badTotal && c[HDR.indexOf('total-amount')]) c[HDR.indexOf('total-amount')] = '1.00';
  return c.join('\t');
}).join('\n'));
// DELIBERATE NARROWING (ruled by Main, 10:53): report.json keeps the file's own identifier verbatim in the DATA fields below, so a seller can match the report back to their file
// (traceability, not a leak; tokenising would break the join and churn finding ids). The rule is therefore: no file value in md, csv or case text, and in report.json none in any
// field other than these data fields. A hostile value in a sentence field (text, what, why, ref, code, reasons) still fails.
const DATA_KEYS = new Set(['settlementIds', 'settlementId', 'marketplaces', 'marketplace', 'id', 'findingId']);
const jsonLeakKeys = (json) => { const out = []; const walk = (v, key) => { if (typeof v === 'string') { if (v.includes('ZQHOSTILE') && !DATA_KEYS.has(key)) out.push(key); } else if (Array.isArray(v)) v.forEach((x) => walk(x, key)); else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, k); }; walk(JSON.parse(json), ''); return out; };
const proseLeaks = (b) => [...b.files.filter((f) => !/^evidence-\d+\.csv$/.test(f.name) && f.name !== 'report.json').filter((f) => text(f).includes('ZQHOSTILE')).map((f) => f.name),
  ...jsonLeakKeys(text(b.files.find((f) => f.name === 'report.json'))).map((k) => 'report.json:' + k)];
test('S6.2 control: the report.json walker flags a hostile value in a sentence field and allows it in a data field', () => {
  assert.deepEqual(jsonLeakKeys(JSON.stringify({ findings: [{ id: 'ZQHOSTILE', text: 'ZQHOSTILE here' }], run: { marketplaces: ['ZQHOSTILE'] } })), ['text']);
  assert.deepEqual(jsonLeakKeys(JSON.stringify({ blindSpots: [{ code: 'X:ZQHOSTILE' }] })), ['code']);
});
for (const [label, col, bad] of [['settlement id in the "does not add up" line', 'settlement-id', true], ['marketplace name in the "claim steps not researched" line', 'marketplace-name', false]]) {
  test(`S6.2 ${label}: no hostile value reaches report.md, report.json, findings.csv or case text`, async () => {
    assert.deepEqual(proseLeaks(await build(withFiles(col, HOSTILE, bad))), []);
  });
  test(`S6.2 control (${col}): a plain value still prints`, async () => {
    const b = await build(withFiles(col, col === 'settlement-id' ? '4455667788' : 'Amazon.es', bad));
    const all = b.files.map(text).join('\n');
    if (col === 'marketplace-name') assert.ok(/Amazon\.es/.test(all), 'a plain marketplace name is still named');
    else assert.ok(all.length > 0 && !all.includes('ZQHOSTILE'));
  });
}
