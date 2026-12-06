// NS ZIP: NOT an end-to-end proof (see NOT DEMONSTRATED below). The d-report fixture with two extra claimable JPY findings whose total crosses 2^53 builds the bundle ZIP and
// the client package ZIP. Every file in each archive prints the unavailable wording for that total, never a rounded sum; the safe EUR
// figure stays exact. If an exporter refuses instead, the refusal is explicit and carries no figure. Synthetic Technical only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, GEN_AT } from '../d-report/d-helpers.js';
import { readZip } from '../../src/report/index.js';
import { buildBundle } from '../../src/report/bundle.js';
import { buildClientPackage } from '../../src/package/build.js';
import { resolveTotals } from '../../src/report/totals.js';
import { makeExcerpt } from '../../src/package/excerpt.js';
import { UNSAFE_TOTAL_TEXT } from '../../src/report/money.js';

const { report: base, book } = fixture();
const eur = base.findings.find((f) => f.claimable && f.money);
const big = (id, money) => ({ ...eur, id, money, grossMoney: money, currency: 'JPY' });
const findings = [...base.findings, big('NS-J1', 4.5e15), big('NS-J2', 4.6e15)];
const derived = resolveTotals({ findings });
const report = { ...base, findings, totals: undefined, totalsByCurrency: Object.fromEntries(Object.entries(derived.byCurrency).map(([c, b]) => [c, b.claimable.unsafe ? null : b.claimable.minor / (c === 'JPY' ? 1 : 100)])) };
const dec = (b) => new TextDecoder().decode(b);
const BAD = /9100000000000000|9\.1e\+?15|9,100,000,000,000,000/;
const ctx = { generatedAt: GEN_AT, book };

test('NS-ZIP-0 derived totals mark the JPY claimable unavailable, EUR exact', () => {
  assert.equal(derived.byCurrency.JPY.claimable.unsafe, true);
  assert.equal(derived.byCurrency.JPY.claimable.minor, null);
  assert.equal(derived.byCurrency.EUR.claimable.minor, 41595);
});

// NOT DEMONSTRATED: no archive with a total above 2^53 can be built, because both exporters require each finding's amount to be
// reproduced from its cited rows (all safe numbers). These tests pin the SPECIFIC refusals; they are not a ZIP end-to-end proof.
test('NS-ZIP-refusal bundle: ExportIntegrityError, cited rows do not back the amount, no figure leaks', async () => {
  await assert.rejects(buildBundle(report, ctx), (e) => {
    assert.equal(e.name, 'ExportIntegrityError');
    assert.ok(e.issues.some((i) => i.severity === 'fatal' && /cited rows add up/.test(i.text)));
    assert.doesNotMatch(String(e.message), BAD);
    return true;
  });
});
test('NS-ZIP-refusal client package with an excerpt: ExcerptError PREFLIGHT (money not reproducible), no figure leaks', async () => {
  await assert.rejects(async () => { const ex = await makeExcerpt(report, book, { generatedAt: GEN_AT }); return buildClientPackage(report, { ...ctx, clientRef: 'C014', period: '2026-10', grade: 'excerpt', excerpt: ex }); }, (e) => {
    assert.equal(e.name, 'ExcerptError'); assert.equal(e.code, 'PREFLIGHT');
    assert.match(e.message, /MONEY_NOT_REPRODUCIBLE/); assert.doesNotMatch(String(e.message), BAD);
    return true;
  });
});
