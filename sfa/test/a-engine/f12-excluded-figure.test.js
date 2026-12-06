// A figure from files suspected of repeating each other is the same lines read twice. It is kept out of every total, and it must also carry no number:
// a number labelled "kept out" invites a reader to add it back. The duplicate sentence names the cause. Report text only: the counted totals are unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SCENARIOS } from './redteam/scenarios.mjs';
import { runAudit, findingsCsv, reportMarkdown } from '../../src/index.js';
import { deriveTotals } from '../../src/report/totals.js';

const run = (id) => runAudit(SCENARIOS.find((s) => s.id === id).build());
const csvRows = (t) => { const out = []; let row = [], c = '', q = false; for (let i = 0; i < t.length; i++) { const ch = t[i]; if (q) { if (ch === '"' && t[i + 1] === '"') { c += '"'; i++; } else if (ch === '"') q = false; else c += ch; } else if (ch === '"') q = true; else if (ch === ',') { row.push(c); c = ''; } else if (ch === '\n') { row.push(c); out.push(row); row = []; c = ''; } else c += ch; } if (c || row.length) { row.push(c); out.push(row); } return out; };

for (const id of ['F12bo', 'F12bp', 'F12bh', 'F12br', 'F12bs']) {
  test(`${id}: no figure in the excluded entry, the duplicate sentence names the cause, counted totals unchanged`, () => {
    const r = run(id);
    const d = deriveTotals(r);
    assert.deepEqual(d.byCurrency, {}, 'nothing counted');
    const ex = d.excluded.filter((x) => x.withheld === 'suspected_duplicate');
    assert.ok(ex.length >= 1, 'a withheld entry exists');
    for (const x of ex) assert.equal(x.minor, null, 'no figure');
    const P = csvRows(findingsCsv(r)); const h = P[0];
    const exRows = P.slice(1).filter((x) => x[h.indexOf('rule')] === 'EXCLUDED');
    assert.ok(exRows.length >= 1);
    for (const x of exRows) assert.equal(x[h.indexOf('money')], '', 'csv excluded row carries no money');
    const md = reportMarkdown(r);
    const line = md.split('\n').filter((l) => l.startsWith('- Kept out of every total:'));
    assert.ok(line.length >= 1);
    for (const l of line) assert.ok(!/\d+\.\d\d/.test(l.replace(/D\d+:[^ ]*/, '')), `no money figure in: ${l}`);
    assert.ok(/share \d+ of \d+ lines|may repeat each other/.test(md), 'the duplicate sentence is there');
    assert.ok(d.excluded.every((x) => x.withheld !== 'suspected_duplicate' || /may repeat each other/.test(x.why)), 'the entry names the cause');
  });
}

test('control: an unreliable-file figure that is not from a suspected duplicate keeps its figure', () => {
  const r = run('F12bo');
  const noDup = { ...r, findings: r.findings.filter((f) => f.rule !== 'D8') };
  const d = deriveTotals(noDup);
  const x = d.excluded.find((e) => e.state === 'unreliable_file');
  assert.ok(x && x.minor === 500, 'the figure stays when no duplicate is suspected');
  assert.equal(x.withheld, undefined);
});
