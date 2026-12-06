// B6: the per-market source register. Every claim has a dated https source and a known status; only an
// official-read claim may be stated as fact; unverified and third-party items never reach shipped data.
// Imports outside sfa/ is not needed: the register lives under sfa/docs/research/data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const REG = JSON.parse(readFileSync(ROOT + 'docs/research/data/eu-market-sources.json', 'utf8'));

test('B6-1 every claim has an id, markets, an https source, an ISO asOf date, a known status and stated limits', () => {
  const ids = new Set();
  for (const c of REG.claims) {
    assert.ok(!ids.has(c.id), 'duplicate ' + c.id); ids.add(c.id);
    assert.ok(c.markets.length && c.claim && c.limits && c.scope, c.id);
    assert.match(c.reviewedOn, /^\d{4}-\d{2}-\d{2}$/, c.id + ' reviewedOn');
    assert.match(c.source, /^https:\/\//, c.id);
    assert.match(c.asOf, /^\d{4}-\d{2}-\d{2}$/, c.id);
    assert.ok(REG.statuses.includes(c.status), c.id + ' status');
  }
});

test('B6-2 a non-official claim says so in its limits and is never the only source of an EU window in shipped data', () => {
  for (const c of REG.claims.filter((x) => x.status !== 'official-read')) assert.ok(c.limits.length > 40, c.id + ' needs a stated limit');
  const unverified = REG.claims.find((c) => c.id === 'refund.wrong-dims-90-days.EU');
  assert.equal(unverified.status, 'unverified');
  const shipped = readFileSync(ROOT + 'src/report/eu-data.js', 'utf8');
  assert.ok(!/wrong[- ]dimensions?[^"]{0,80}90 days/i.test(shipped), 'EU 90-day fee refund must not be shipped as fact');
});

test('B6-3 the May 2026 claim is split by store: 2026-05-05 only UK/FR/IT/ES, 2026-02-17 for DE', () => {
  const uk = REG.claims.find((c) => c.id === 'certified-dims.UK-FR-IT-ES.effective');
  const de = REG.claims.find((c) => c.id === 'certified-dims.DE.effective');
  assert.deepEqual(uk.markets, ['UK', 'FR', 'IT', 'ES']);
  assert.match(uk.claim, /5 May 2026/); assert.match(de.claim, /17 February 2026/);
  assert.ok(!uk.markets.includes('DE') && !de.markets.some((m) => m !== 'DE'));
});

test('B6-4 markets without a rule pack claim no dispute route, and every market with a pack directory is registered with productPacks true', () => {
  const dirs = new Set(readdirSync(ROOT + 'src/rulepack/packs').filter((d) => !d.startsWith('.')).map((d) => d.toUpperCase()));
  for (const [m, v] of Object.entries(REG.markets)) {
    assert.equal(v.productPacks, dirs.has(m), m + ' productPacks must match src/rulepack/packs');
    assert.equal(v.windowsOfficial, false, m + ': no official EU window was found');
    if (!v.productPacks) assert.match(v.feeDisputeRoute, /no source found/);
  }
  for (const d of dirs) if (d !== 'US') assert.ok(REG.markets[d], d + ' pack has no register entry');
});

test('B6-5 each market is checked separately: the per-market claim list for each supported market is non-empty', () => {
  for (const m of ['ES', 'DE', 'FR', 'IT', 'UK']) assert.ok(REG.claims.some((c) => c.markets.includes(m) && c.status === 'official-read'), m);
});

test('B6-6 US reimbursement window is never stated as fact: unverified, no day count in the claim text', () => {
  const us = REG.claims.find((c) => c.id === 'reimbursement-window.US');
  assert.equal(us.status, 'unverified'); assert.ok(!/\d+ days/.test(us.claim));
});

test('B6-7 coverage matrix: markets x scope, and the matrix file lists every registered market', () => {
  const md = readFileSync(ROOT + 'docs/research/EU-MARKET-COVERAGE.md', 'utf8');
  for (const m of Object.keys(REG.markets)) assert.ok(md.includes('| ' + m + ' |'), m + ' row missing');
  for (const c of REG.claims) assert.ok(md.includes(c.id), c.id + ' not in matrix');
});

test('B6-8 settlement-format claim is registered and names Flat File V2', () => {
  const f = REG.claims.find((c) => c.id === 'settlement-format.flat-file-removal');
  assert.match(f.claim, /FLAT_FILE_V2/); assert.equal(f.status, 'official-read');
});
