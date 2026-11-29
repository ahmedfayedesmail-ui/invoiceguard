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
