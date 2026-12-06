// The four size/weight limits appear for D3 and D9 in report.md, the case text and report.json, each with a check
// the seller can do, and never for a rule that does not use them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, GEN_AT } from './d-helpers.js';
import { buildBundle, readZip } from '../../src/report/index.js';
import { LIMITS } from '../../src/report/limits.js';

const dec = (ents, n) => new TextDecoder().decode(ents.find((e) => e.name === n).bytes);
test('size and weight limits: stated with a check, for the rules that use them only', async () => {
  const base = fixture({});
  const usReport = { ...base.report, findings: base.report.findings.map((f) => ({ ...f, marketplace: 'Amazon.com' })) }; // case text exists only for a verified store
  const ents = readZip((await buildBundle(usReport, { generatedAt: GEN_AT, sources: base.sources })).zip);
  const md = dec(ents, 'report.md'); const json = JSON.parse(dec(ents, 'report.json'));
  const sized = json.findings.filter((f) => ['D3', 'D9'].includes(f.rule));
  assert.ok(sized.length, 'vacuous: no D3 or D9 finding in the fixture');
  assert.equal(LIMITS.length, 4);
  for (const l of LIMITS) {
    assert.ok(l.check && l.check.length > 20, `${l.id} has no seller check`);
    assert.ok(md.includes(l.text.slice(0, 60)), `report.md does not state ${l.id}`);
    assert.ok(!/Amazon (says|requires)/.test(l.text), `${l.id} speaks for Amazon`);
  }
  for (const f of sized) {
    assert.equal(f.limits.length, 4, `finding ${f.rank} in report.json carries ${f.limits.length} limits`);
    const ct = dec(ents, `case-text-${f.rank}.txt`);
    for (const l of LIMITS) assert.ok(ct.includes(l.text), `case text ${f.rank} lacks ${l.id}`);
  }
  for (const f of json.findings.filter((x) => !['D3', 'D9', 'D7'].includes(x.rule))) assert.equal(f.limits.length, 0, `${f.rule} carries size limits`); // D7 carries its own unmatched-fee-type text (d-unmatched-fee-type)
});

test('tolerance sentences take their numbers from report.params, never from this code', async () => {
  const { limitsFor } = await import('../../src/report/limits.js');
  const a = limitsFor('D4', { previewTolPct: 7, previewTolAbs: 0.25 })[0].text;
  assert.match(a, /7 percent/); assert.match(a, /0\.25 per unit/);
  const b = limitsFor('D6', { surchargeTolAbs: 0.05 })[0].text;
  assert.match(b, /less than 0\.05 per line/);
  const none = limitsFor('D4', undefined)[0].text;
  assert.doesNotMatch(none, /\d/, 'no params: no number may be invented');
  assert.match(limitsFor('D6')[0].check, /rounding/);
  assert.equal(limitsFor('D1').length, 0);
});

test('report.md prints the D4 tolerance with the engine numbers when a D4 finding is present', async () => {
  const { reportMarkdown } = await import('../../src/report/report-md.js');
  const base = fixture({});
  const d4 = { ...base.report.findings[0], rule: 'D4' };
  const md = reportMarkdown({ ...base.report, findings: [d4], params: { previewTolPct: 9, previewTolAbs: 0.33 } }, {});
  assert.match(md, /exceeds 9 percent and 0\.33 per unit/);
  assert.match(md, /Limits that change how to read these findings/);
});

test('the flat "no bulky or girth check" sentence goes red the day anything wires oversize/lookup', async () => {
  const { readdirSync, readFileSync, statSync } = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const root = fileURLToPath(new URL('../../src/', import.meta.url));
  const walk = (d) => readdirSync(d).flatMap((n) => { const p = d + n; return statSync(p).isDirectory() ? walk(p + '/') : [p]; });
  const files = walk(root).filter((p) => p.endsWith('.js'));
  assert.ok(files.length > 20, 'vacuous: the source tree was not found');
  const wired = files.filter((p) => !p.startsWith(root + 'oversize/') && /from\s+['"][^'"]*oversize\/lookup(\.js)?['"]|import\(\s*['"][^'"]*oversize\/lookup/.test(readFileSync(p, 'utf8')));
  const flat = LIMITS.some((l) => l.id === 'derivedBulkyBox' && /does not classify items as bulky or oversize/.test(l.text));
  assert.ok(!(wired.length && flat), `oversize/lookup is imported by ${wired.join(', ')} but limits.js still says this audit does not classify size: update derivedBulkyBox (see the comment above LIMITS)`);
});
