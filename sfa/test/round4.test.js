// Round 4 tests: fixes for the round-3 verifier findings (P2-1 to P2-5 and the cheap P3s). SYNTHETIC data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../gen/generate.js';
import { runAudit } from '../src/engine.js';
import { parseDate } from '../src/parse.js';
import { validatePack, safePattern } from '../src/rulepack.js';

const PACK = { id: 'syn-pack', label: 'SYNTHETIC test pack, not Amazon values', source: 'synthetic test fixture', reviewedOn: '2026-11-01', expiresOn: '2027-01-01', currency: 'EUR', marketplacePattern: 'amazon\\.es',
  tiers: [{ name: 'SYN Small', maxLongestCm: 30, maxMedianCm: 20, maxShortestCm: 10, maxWeightKg: 0.6, fee: 2.5 }, { name: 'SYN Standard', maxLongestCm: 60, maxMedianCm: 40, maxShortestCm: 30, maxWeightKg: 2, fee: 3.5 }, { name: 'SYN Large', maxLongestCm: 120, maxMedianCm: 60, maxShortestCm: 60, maxWeightKg: 20, fee: 6 }] };
const MK = ['Amazon.es (SYNTHETIC)'];
const stepGen = () => generate({ seed: 51, refundRate: 0, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 1100 }] });
const run = (g, more = {}) => runAudit({ settlements: g.files, feePreview: g.feePreview, ...more });
const has = (r, rule) => r.findings.some((f) => f.rule === rule);

test('P2-1: a SKU listed for two marketplaces in the Fee Preview is held for D3/D4/D9, with a warning (it used to be decided by row order)', () => {
  const g = stepGen(); assert.ok(has(run(g), 'D4'), 'control: D4 is found with a clean preview');
  const L = g.feePreview.trimEnd().split('\n'); const h = L[0].split('\t'); const si = h.indexOf('sku'), st = h.indexOf('amazon-store'), ef = h.indexOf('expected-domestic-fulfilment-fee-per-unit');
  assert.ok(si >= 0 && st >= 0 && ef >= 0);
  const extra = L.slice(1).filter((l) => l.split('\t')[si] === 'SYN-SKU-002').map((l) => { const c = l.split('\t'); c[st] = 'Amazon.de (SYNTHETIC)'; c[ef] = '0.10'; return c.join('\t'); });
  assert.ok(extra.length);
  for (const order of [[...L, ...extra], [L[0], ...extra, ...L.slice(1)]]) {
    const r = run({ ...g, feePreview: order.join('\n') + '\n' });
    assert.ok(!has(r, 'D4') || !r.findings.some((f) => f.rule === 'D4' && f.sku === 'SYN-SKU-002'), 'no D4 decided by row order');
    assert.ok(r.dataQuality.some((d) => /more than once with different marketplace/.test(d)), 'warning shown');
    assert.ok(r.unchecked.some((u) => u.rule === 'D4' && u.sku === 'SYN-SKU-002' && /more than once/.test(u.reason)), 'listed as held with a reason');
  }
});

test('P2-2: a rule pack is held when it has no marketplacePattern, or when the files carry no marketplace name', () => {
  assert.equal(validatePack(PACK, '2026-10-30', MK).ok, true);
  const { marketplacePattern, ...noPat } = PACK; assert.match(validatePack(noPat, '2026-10-30', MK).reason, /no marketplacePattern/);
  assert.match(validatePack(PACK, '2026-10-30', []).reason, /no marketplace name/); assert.match(validatePack(PACK, '2026-10-30', ['', '  ']).reason, /no marketplace name/);
  const g = generate({ seed: 11, refundRate: 0, faults: [{ kind: 'dim_inflate', sku: 'SYN-SKU-002', factor: 2 }] });
  assert.ok(run(g, { declared: g.declared, rulePack: PACK }).findings.some((f) => f.rule === 'D9'), 'control: D9 runs with the matching marketplace');
  const noMk = g.files.map((t) => t.replaceAll('Amazon.es (SYNTHETIC)', '')); const r = runAudit({ settlements: noMk, feePreview: g.feePreview, declared: g.declared, rulePack: PACK });
  assert.ok(!r.findings.some((f) => f.rule === 'D9')); assert.ok(r.health.rulesNotRun.some((n) => n.rules.includes('D9') && /no marketplace name/.test(n.reason)));
});

test('P2-3: patterns that could backtrack badly are refused, quickly, in the rule pack and the surcharge input', () => {
  for (const bad of ['(a+)+$', '(a|a)*$', '(.*)*x', '(a+)+', '(?=a)a', '(a)\\1', 'x'.repeat(81), 'a+a+a+a+a+a+a+a+a+', '.*.*.*.*.*.*.*.*x', 'a*a*a*a*a*a*a*a*b', '.*.*.*x', 'a?a?a?a?a?a?b']) assert.equal(safePattern(bad), null, bad);
  const long = 'a'.repeat(500); for (const evil of ['.*.*.*.*.*.*.*.*x', 'a*a*a*a*a*a*a*a*b', '(a+)+$']) { const tt = Date.now(); const re = safePattern(evil); if (re) re.test(long); assert.ok(Date.now() - tt < 500, evil); }
  const tw = Date.now(); const rr = run(stepGen(), { surcharge: { descPattern: '.*.*.*.*.*.*.*.*x', ratePct: 3, startDate: '2026-09-01', source: 'synthetic test' } }); assert.ok(Date.now() - tw < 5000); assert.ok(rr.health.rulesNotRun.some((n) => n.rules.includes('D6')));
  for (const ok of ['amazon\\.es', 'Amazon\\.(es|de)', '^Amazon', '[a-z]+\\.es', 'Amazon.?es']) assert.ok(safePattern(ok) instanceof RegExp, ok);
  const t = Date.now(); const r = validatePack({ ...PACK, marketplacePattern: '(a+)+$' }, '2026-10-30', ['a'.repeat(40) + '!']); assert.equal(r.ok, false); assert.match(r.reason, /not accepted/); assert.ok(Date.now() - t < 500);
  const g = stepGen(); const t2 = Date.now(); const r2 = run(g, { surcharge: { descPattern: '(a+)+$', ratePct: 3, startDate: '2026-09-01', source: 'synthetic test' } });
  assert.ok(Date.now() - t2 < 5000); assert.ok(r2.health.rulesNotRun.some((n) => n.rules.includes('D6') && /not accepted/.test(n.reason)));
});

test('P2-4: a file with no summary row is not reliable, its findings are not claimable and not in the totals', () => {
  const g = generate({ seed: 51, refundRate: 0, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 1100 }], marketplace: 'Amazon.com (SYNTHETIC)' }); // a verified-route store, so the control is claimable
  const ok = run(g); assert.equal(ok.reliable, true); assert.equal(ok.completenessChecked, true);
  const claimable0 = ok.findings.filter((f) => f.claimable); assert.ok(claimable0.length && Object.keys(ok.totalsByCurrency).length, 'control: claimable findings exist with the summary row');
  const strip = (t) => { const L = t.split('\n'); return [L[0], ...L.slice(1).filter((l) => l.split('\t')[0] && l.split('\t')[4] === '' || !l.split('\t')[4])].join('\n'); };
  const noSum = g.files.map((t) => { const L = t.split('\n'); const h = L[0].split('\t'); const ti = h.indexOf('total-amount'); return L.filter((l, i) => i === 0 || !(l.split('\t')[ti] ?? '').trim()).join('\n'); });
  const r = runAudit({ settlements: noSum, feePreview: g.feePreview });
  assert.equal(r.reliable, false); assert.equal(r.completenessChecked, false); assert.ok(r.findings.length > 0);
  for (const f of r.findings) { assert.equal(f.claimable, false); assert.equal(f.unverified, true); }
  assert.deepEqual(r.totalsByCurrency, {}); assert.ok(r.dataQuality.some((d) => /completeness could not be checked/.test(d)));
});

test('P2-5: a surcharge rate of 0, a negative or absurd rate, or a bad start date holds D6 instead of making the whole surcharge claimable', () => {
  const g = stepGen(); const mk = (o) => run(g, { surcharge: { descPattern: 'Commission', ratePct: 3.5, startDate: '2026-09-01', source: 'synthetic test', ...o } });
  const held = (r) => r.health.rulesNotRun.some((n) => n.rules.includes('D6'));
  assert.ok(!held(mk({})), 'control: valid inputs run');
  for (const o of [{ ratePct: 0 }, { ratePct: '0' }, { ratePct: -1 }, { ratePct: 51 }, { ratePct: 'x' }, { startDate: '9999-12-31' }, { startDate: '1999-01-01' }, { startDate: '2026-02-30' }]) { const r = mk(o); assert.ok(held(r), JSON.stringify(o)); assert.ok(!r.findings.some((f) => f.rule === 'D6'), JSON.stringify(o)); }
});

test('P3: absurd dates are unreadable; the claim window ignores a bad as-of date and reports a passed window', () => {
  for (const s of ['9999-01-01', '+010009-11-01', '1900-05-05', '2101-01-01', '2026-02-30', '31.02.2026']) assert.equal(parseDate(s).day, null, s);
  assert.equal(parseDate('2026-11-28T10:00:00Z').day, '2026-11-28');
  const g = stepGen(); const w = (o) => run(g, { claimWindow: { days: 60, asOf: '2026-11-28', source: 'synthetic test', ...o } });
  assert.ok(w({ asOf: '9999-01-01' }).dataQuality.some((d) => /as of/.test(d))); assert.ok(w({ asOf: '2026-02-30' }).findings.every((f) => !f.deadline));
  const late = w({ asOf: '2027-06-01' }).findings.filter((f) => f.deadline); assert.ok(late.length); for (const f of late) { assert.ok(!('daysLeft' in f.deadline), 'no day count is produced'); assert.equal(f.deadline.windowPassed, true); }
  const early = w({ asOf: '2026-10-05' }).findings.filter((f) => f.deadline); for (const f of early) { assert.ok(!('daysLeft' in f.deadline)); assert.equal(f.deadline.windowPassed, false); }
});

test('P3: tier order is validated, a pack currency different from the files is held, and a negative D9 estimate is not flagged', () => {
  const unreachable = { ...PACK, tiers: [PACK.tiers[1], { ...PACK.tiers[0] }] }; assert.match(validatePack(unreachable, '2026-10-30', MK).reason, /never be chosen/);
  assert.equal(validatePack(PACK, '2026-10-30', MK).ok, true);
  const g = generate({ seed: 11, refundRate: 0, faults: [{ kind: 'dim_inflate', sku: 'SYN-SKU-002', factor: 2 }] });
  const usd = run(g, { declared: g.declared, rulePack: { ...PACK, currency: 'USD' } }); assert.ok(!usd.findings.some((f) => f.rule === 'D9')); assert.ok(usd.health.rulesNotRun.some((n) => n.rules.includes('D9') && /different currency/.test(n.reason)));
  const cheaperLarge = { ...PACK, tiers: [{ ...PACK.tiers[0], fee: 4 }, { ...PACK.tiers[1], fee: 3.5 }, PACK.tiers[2]] };
  const neg = run(g, { declared: g.declared, rulePack: cheaperLarge }); assert.ok(!neg.findings.some((f) => f.rule === 'D9' && (f.extraMoney ?? 0) <= 0), 'no zero or negative estimate shown');
});
