// QA: on runs WITH findings the page card said "This engine version does not list its gaps" and showed no count. The page does not
// read reportJson: it reads exportView(report), and that view carried no blindSpots, so blindSpotList found nothing structured.
// This test goes through the same path as web/app.js (runAudit -> exportView -> blindSpotsEl) and checks the card the reader sees.
import test from 'node:test';
import assert from 'node:assert/strict';
import { blindSpotList } from '../../web/ui/claim.js';
import { runAudit } from '../../src/engine.js';
import { exportView } from '../../src/report/view.js';
import { reportJson } from '../../src/report/report-json.js';
import { SourceBook } from '../../src/report/index.js';
import { tsv, run, rep } from '../a-engine/redteam/gen.mjs';

const withFindings = () => runAudit({ settlements: [tsv([...run(rep(6.2, 5), 'S1', 0, 1), ...run(rep(9, 5), 'S1', 100, 10)], { mk: 'Amazon.com' })] });
const noFindings = () => runAudit({ settlements: [tsv([...run(rep(6.2, 5), 'S1', 0, 1)], { mk: 'Amazon.com' })] });

for (const [name, make] of [['a run with findings', withFindings], ['a run with no findings', noFindings]]) {
  test(`${name}: the page view carries the structured gap list, the same one report.json holds`, () => {
    const report = make();
    if (name.includes('with findings')) assert.ok(report.findings.length >= 1, 'vacuous: the fixture has no finding');
    const view = exportView(report, new SourceBook([]), { generatedAt: '2026-11-30T00:00:00Z' });
    const list = blindSpotList(view);
    assert.ok(Array.isArray(list), 'the page got no list: it would print "This engine version does not list its gaps"');
    const json = reportJson(report, {});
    assert.equal(list.length, json.blindSpots.length, 'the page count must equal the report.json count');
    assert.ok(list.every((b) => b && typeof b.what === 'string' && b.what), 'every entry has plain words');
  });
}
