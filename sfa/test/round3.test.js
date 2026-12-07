// Round 3 tests: rule pack and tier crossing (D9), deadline tracker, encoding, coverage, hostile and edge inputs. SYNTHETIC data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../gen/generate.js';
import { runAudit } from '../src/engine.js';
import { parseSettlement, parseAmount, decodeBytes } from '../src/parse.js';
import { validatePack, tierOf } from '../src/rulepack.js';

const PACK = { id: 'syn-pack', label: 'SYNTHETIC test pack, not Amazon values', source: 'synthetic test fixture', reviewedOn: '2026-11-01', expiresOn: '2027-01-01', currency: 'EUR', marketplacePattern: 'amazon\\.es',
  tiers: [{ name: 'SYN Small', maxLongestCm: 30, maxMedianCm: 20, maxShortestCm: 10, maxWeightKg: 0.6, fee: 2.5 }, { name: 'SYN Standard', maxLongestCm: 60, maxMedianCm: 40, maxShortestCm: 30, maxWeightKg: 2, fee: 3.5 }, { name: 'SYN Large', maxLongestCm: 120, maxMedianCm: 60, maxShortestCm: 60, maxWeightKg: 20, fee: 6 }] };
const gen = (factor = 2, extra = {}) => generate({ seed: 11, refundRate: 0, faults: [{ kind: 'dim_inflate', sku: 'SYN-SKU-002', factor }], ...extra });
const go = (g, more = {}) => runAudit({ settlements: g.files, feePreview: g.feePreview, declared: g.declared, ...more });
const feeUnits = (g, sku) => { let n = 0; for (const t of g.files) { const L = t.split('\n'); const h = L[0].split('\t'); const [si, di, ai, qi] = ['sku', 'amount-description', 'amount', 'quantity-purchased'].map((k) => h.indexOf(k)); for (const l of L.slice(2)) { const c = l.split('\t'); if (c[si] === sku && /^FBAPerUnit/.test(c[di] ?? '') && parseFloat(c[ai]) < 0) n += Number(c[qi] || 1); } } return n; };

test('rule pack: validation holds a pack with no source, no dates, expired, wrong marketplace, or broken tiers', () => {
  assert.equal(validatePack(PACK, '2026-10-30', ['Amazon.es (SYNTHETIC)']).ok, true);
  const bad = (m, why) => { const r = validatePack({ ...PACK, ...m }, '2026-10-30', ['Amazon.es (SYNTHETIC)']); assert.equal(r.ok, false, why); return r.reason; };
  assert.match(bad({ source: '' }, 'no source'), /no source/); assert.match(bad({ reviewedOn: undefined }, 'no review date'), /reviewedOn/); assert.match(bad({ reviewedOn: '2026-09-01', expiresOn: '2026-10-01' }, 'expired'), /expired/);
  assert.match(bad({ expiresOn: undefined }, 'no expiry'), /expiresOn/); assert.match(bad({ marketplacePattern: 'amazon\\.de' }, 'other marketplace'), /different marketplace/);
  assert.match(bad({ tiers: [] }, 'no tiers'), /no tiers/); assert.match(bad({ tiers: [{ name: 'x', maxLongestCm: -1, maxMedianCm: 1, maxShortestCm: 1, maxWeightKg: 1, fee: 1 }] }, 'bad tier'), /tier/);
  assert.equal(validatePack('{not json', '2026-10-30').ok, false); assert.equal(validatePack(null, '2026-10-30').ok, false); assert.equal(validatePack(PACK, 'not a day').ok, false);
  assert.equal(validatePack({ ...PACK, marketplacePattern: '(' }, '2026-10-30', ['x']).ok, false);
  assert.equal(tierOf(validatePack(PACK, '2026-10-30', ['Amazon.es (SYNTHETIC)']).pack, [10, 20, 30], 0.5).name, 'SYN Small', 'sides are sorted before comparing');
  assert.equal(tierOf(validatePack(PACK, '2026-10-30', ['Amazon.es (SYNTHETIC)']).pack, [10, 20, 30], 0.6000000000000001).name, 'SYN Small', 'float noise at a boundary does not change the tier'); assert.equal(tierOf(validatePack(PACK, '2026-10-30', ['Amazon.es (SYNTHETIC)']).pack, [10, 20, 30], 0.61).name, 'SYN Standard');
});
test('D9: tier crossing is found with exact tiers, estimate computed from file units, never claimable, never in totals', () => {
  const g = gen(2); const r = go(g, { rulePack: PACK }); const f = r.findings.find((x) => x.rule === 'D9');
  assert.ok(f, 'found'); assert.equal(f.sku, 'SYN-SKU-002'); assert.equal(f.tierFromFeePreview, 'SYN Standard'); assert.equal(f.tierFromYourMeasurements, 'SYN Small'); assert.ok(!/SYN S/.test(f.title));
  const units = feeUnits(g, 'SYN-SKU-002'); assert.ok(units > 20); assert.equal(f.units, units); assert.equal(f.extraMoney, Math.round(units * 1.0 * 100) / 100);
  assert.equal(f.money, null); assert.equal(f.claimable, false); assert.ok(f.refsTotal > 0); assert.match(f.doesNotProve, /estimate/); assert.match(f.formula, /estimate/);
  assert.ok(f.assumptions.some((a) => /synthetic test fixture/.test(a)));
  assert.ok(!Object.values(r.totalsByCurrency).some((v) => v === f.extraMoney && !r.findings.some((x) => x.claimable && x.money === v)), 'estimate not added to totals');
  assert.ok(r.health.rulesRun.includes('D9'));
});
test('D9: a small mismatch inside the same tier is not a tier crossing', () => {
  const r = go(gen(1.1), { rulePack: PACK }); assert.ok(!r.findings.some((x) => x.rule === 'D9'));
});
test('D9: held (does not run) without a pack, with an expired pack, a pack with no source, or the wrong marketplace; other rules unchanged', () => {
  const g = gen(2); const plain = go(g); assert.ok(!plain.findings.some((x) => x.rule === 'D9')); assert.ok(plain.health.rulesNotRun.some((n) => n.rules.includes('D9') && /No dated, sourced/.test(n.reason)));
  for (const [m, re] of [[{ reviewedOn: '2026-09-01', expiresOn: '2026-10-01' }, /expired/], [{ source: '' }, /no source/], [{ marketplacePattern: 'amazon\\.de' }, /different marketplace/]]) {
    const r = go(g, { rulePack: { ...PACK, ...m } }); assert.ok(!r.findings.some((x) => x.rule === 'D9'), JSON.stringify(m)); assert.ok(r.health.rulesNotRun.some((n) => n.rules.includes('D9') && re.test(n.reason)));
    assert.deepEqual(r.findings.filter((x) => x.rule !== 'D9').map((x) => x.id), plain.findings.map((x) => x.id));
  }
});
test('D9: dimensions outside every tier are listed as not checked, not guessed', () => {
  const g = gen(2); const small = { ...PACK, tiers: [PACK.tiers[0]] }; const r = go(g, { rulePack: small });
  assert.ok(!r.findings.some((x) => x.rule === 'D9')); assert.ok(r.unchecked.some((u) => u.rule === 'D9' && /outside every tier/.test(u.reason)));
});
test('deadline tracker: the date and days left come only from the window the seller entered; absurd windows are ignored and disclosed', () => {
  const g = gen(2, { faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 1100 }, { kind: 'dim_inflate', sku: 'SYN-SKU-002', factor: 2 }] }); const day = (r) => r.findings.find((f) => f.rule === 'D1' || f.rule === 'D4');
  const base = go(g); const f0 = day(base); assert.ok(f0.firstDay);
  const r = go(g, { claimWindow: { days: 60, asOf: '2026-11-10', source: 'seller entered' } }); const f = r.findings.find((x) => x.id === f0.id);
  const exp = new Date(Date.parse(f.firstDay + 'T00:00:00Z') + 60 * 86400000).toISOString().slice(0, 10); assert.equal(f.deadline.date, exp);
  assert.ok(!('daysLeft' in f.deadline), 'no day count is produced'); assert.equal(f.deadline.windowPassed, Date.parse('2026-11-10T00:00:00Z') > Date.parse(exp + 'T00:00:00Z')); assert.match(f.deadline.basis, /does not know Amazon's real window/);
  const none = go(g); assert.ok(none.findings.every((x) => x.deadline === undefined), 'no window entered, no deadline invented');
  const huge = go(g, { claimWindow: { days: 1e9, asOf: '2026-11-10', source: 'x' } }); assert.ok(huge.dataQuality.some((x) => /outside 1 to 3650/.test(x))); assert.ok(huge.findings.every((x) => x.deadline === undefined));
  assert.ok(go(g, { claimWindow: { days: 60, asOf: 'garbage', source: 'x' } }).ok, 'bad date does not crash');
});
test('encoding: UTF-16 files are decoded, UTF-16 read as UTF-8 is refused, undecodable characters are reported', () => {
  const g = gen(2); const t = g.files[0];
  const le = new Uint8Array([0xFF, 0xFE, ...new Uint8Array(Buffer.from(t, 'utf16le'))]); const d = decodeBytes(le); assert.equal(d.encoding, 'utf-16le'); assert.equal(d.text, t);
  const be = Buffer.from(t, 'utf16le'); be.swap16(); const dbe = decodeBytes(new Uint8Array([0xFE, 0xFF, ...be])); assert.equal(dbe.text, t);
  const asUtf8 = Buffer.from(t, 'utf16le').toString('utf8'); const p = parseSettlement(asUtf8); assert.equal(p.ok, false); assert.equal(p.error, 'ENCODING');
  const garbled = t.replace('SYN-SKU-003', 'SYN-SK\uFFFD-003'); const r = runAudit({ settlements: [garbled, ...g.files.slice(1)] }); assert.ok(r.dataQuality.some((x) => /could not be decoded/.test(x)));
  assert.equal(decodeBytes(new Uint8Array(Buffer.from('a\tb'))).text, 'a\tb');
});
test('coverage: a Fee Preview from another account or currency is called out', () => {
  const g = gen(2); const other = g.feePreview.replaceAll('SYN-SKU-', 'OTHER-SKU-'); const r = go({ ...g, feePreview: other });
  assert.ok(r.dataQuality.some((x) => /None of the \d+ SKUs/.test(x))); assert.equal(r.health.coverage.settlementSkusMissingFromPreview, r.health.coverage.settlementSkus);
  const usd = g.feePreview.replaceAll('\tEUR\t', '\tUSD\t'); assert.ok(go({ ...g, feePreview: usd }).dataQuality.some((x) => /Fee Preview is in USD/.test(x)));
  const ok = go(g); assert.ok(!ok.dataQuality.some((x) => /Fee Preview/.test(x)));
});
test('hostile and edge inputs: empty, header-only, too large, too many rows, wrong-locale numbers, wrong report type', () => {
  const g = gen(2); const head = g.files[0].split('\n')[0];
  assert.equal(runAudit({ settlements: [''] }).ok, false); assert.equal(runAudit({ settlements: [] }).ok, false); assert.equal(runAudit({}).ok, false);
  assert.equal(runAudit({ settlements: [head + '\n'] }).error, 'NO_ROWS');
  assert.equal(parseSettlement(g.files[0], { maxBytes: 100 }).error, 'TOO_LARGE');
  const lim = runAudit({ settlements: g.files }, { maxRows: 50 }); assert.equal(lim.ok, false); assert.equal(lim.error, 'TOO_MANY_ROWS'); assert.match(lim.message, /Nothing was checked, and nothing was cut off silently\. Split the report/); // A: over-cap is now refused whole by the ingest parser (v2 contract), never half-read
  assert.equal(parseAmount('1.234,56', 'comma'), 1234.56); assert.equal(parseAmount('1,234.56', 'dot'), 1234.56); assert.equal(parseAmount('1.234,56', 'dot'), null); assert.equal(parseAmount('12,34', 'dot'), null); assert.equal(parseAmount('1e3', 'dot'), null); assert.equal(parseAmount('NaN', 'dot'), null);
  const fp = g.feePreview; assert.equal(runAudit({ settlements: [fp] }).ok, false, 'a Fee Preview uploaded as a settlement file is refused');
  const emptyPrev = runAudit({ settlements: g.files, feePreview: '' }); assert.ok(emptyPrev.ok); assert.ok(emptyPrev.health.rulesNotRun.some((n) => n.rules.includes('D4')));
  const noPrev = runAudit({ settlements: g.files, feePreview: 'foo\tbar\n1\t2\n' }); assert.ok(noPrev.health.rulesNotRun.some((n) => /no sku column/.test(n.reason)));
});
test('hostile: huge or odd numbers in the file cannot produce an invented money figure', () => {
  const g = gen(2); const lines = g.files[0].split('\n'); const h = lines[0].split('\t'); const ai = h.indexOf('amount');
  const bad = lines.map((l, i) => { if (i < 2 || !l) return l; const c = l.split('\t'); if (i % 9 === 0) c[ai] = '9'.repeat(40); if (i % 13 === 0) c[ai] = 'Infinity'; return c.join('\t'); }).join('\n');
  const r = runAudit({ settlements: [bad, ...g.files.slice(1)] }); for (const f of r.findings) if (f.money != null) assert.ok(Number.isFinite(f.money) && Math.abs(f.money) < 1e7, f.id);
  assert.equal(r.reliable, false);
});
