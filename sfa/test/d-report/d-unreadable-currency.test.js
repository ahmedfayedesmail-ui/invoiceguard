// One unreadable currency among valid ones must not cost the seller the whole download. The gate holds that finding with its money intact;
// the bundle builds, lists it as held, leaves it out of every total, and says so. Building is refused only where it would misstate money.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../../gen/generate.js';
import { runAudit } from '../../src/index.js';
import { SourceBook, buildBundle, readZip, preflight } from '../../src/report/index.js';

const dec = (ents, n) => new TextDecoder().decode(ents.find((e) => e.name === n).bytes);
const spec = { seed: 41, periodDays: 56, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 1100 }, { kind: 'fee_step', sku: 'SYN-SKU-003', day: 22, newFee: 900 }, { kind: 'dup_line', sku: 'SYN-SKU-001', day: 5 }] };
const SENTENCE = '1 finding carries a money figure, but its currency could not be read, so that money is in no total.';

test('bundle builds with one unreadable currency: the finding is present and held, the totals leave it out, the sentence appears', async () => {
  const g = generate(spec);
  const ci = g.files[0].split('\n')[0].split('\t').indexOf('currency');
  const files = g.files.map((t) => t.split('\n').map((l, i) => { const c = l.split('\t'); if (i > 0 && c[ci] === 'EUR' && /SYN-SKU-002/.test(l)) c[ci] = 'EU$'; return c.join('\t'); }).join('\n'));
  const report = runAudit({ settlements: files });
  const bad = report.findings.filter((f) => typeof f.money === 'number' && !/^[A-Z]{3}$/.test(String(f.currency ?? '')));
  assert.ok(bad.length === 1 && report.findings.some((f) => /^[A-Z]{3}$/.test(String(f.currency ?? ''))), 'vacuous: need one unreadable and at least one valid currency');
  const book = new SourceBook(files.map((text, i) => ({ source: 'settlement', fileName: `settlement-${i + 1}.txt`, text })));
  const ents = readZip((await buildBundle(report, { book, generatedAt: '2026-11-29T05:00:00.000Z' })).zip);
  const json = JSON.parse(dec(ents, 'report.json'));
  const held = json.findings.find((f) => f.id === bad[0].id || f.money === bad[0].money);
  assert.ok(held, 'the finding is in report.json');
  assert.notEqual(held.claimState, 'claimable', 'it is held, never claimable');
  assert.equal(held.money, bad[0].money, 'its money is intact');
  const counted = Object.values(json.totals.byCurrency).reduce((n, c) => n + c.claimable.count + c.needsReview.count + c.estimate.count, 0);
  assert.ok(counted >= 1, 'vacuous: a valid finding must be in a total');
  const total = Object.values(json.totals.byCurrency).reduce((n, c) => n + c.claimable.minor + c.needsReview.minor, 0);
  assert.notEqual(total, 0, 'vacuous: the valid findings have money');
  const badMinor = Math.round(bad[0].money * 100);
  assert.ok(!Object.values(json.totals.byCurrency).some((c) => c.claimable.minor === badMinor || c.needsReview.minor === badMinor), 'the unreadable-currency money is in no total');
  assert.ok(!Object.keys(json.totals.byCurrency).some((k) => !/^[A-Z]{3}$/.test(k)), 'no total under a bad currency key');
  assert.equal(json.totals.heldNoCurrency.count, 1);
  assert.equal(json.totals.heldNoCurrency.text, SENTENCE);
  assert.ok(dec(ents, 'report.md').includes(SENTENCE), 'report.md says it');
});

test('building is still refused where it would misstate money: a claimable figure with no readable currency, or held money the totals do not count', () => {
  const g = generate(spec);
  const report = runAudit({ settlements: g.files });
  const f0 = report.findings[0];
  const claimBad = { ...report, findings: [{ ...f0, currency: 'EU$', claimState: 'claimable', claimable: true }, ...report.findings.slice(1)] };
  const c1 = preflight(claimBad, new SourceBook(g.files.map((text) => ({ source: 'settlement', text }))));
  assert.ok(c1.issues.some((i) => i.severity === 'fatal' && i.code === 'MONEY_WITHOUT_CURRENCY'), JSON.stringify(c1.issues.map((i) => i.code)));
  const uncounted = { ...report, findings: [{ ...f0, currency: null, claimState: 'needs_review', claimable: false }, ...report.findings.slice(1)], totals: { ...report.totals, heldNoCurrency: { count: 0 } } };
  const c2 = preflight(uncounted, new SourceBook(g.files.map((text) => ({ source: 'settlement', text }))));
  assert.ok(c2.issues.some((i) => i.severity === 'fatal' && i.code === 'HELD_NO_CURRENCY_NOT_COUNTED'), JSON.stringify(c2.issues.map((i) => i.code)));
});
