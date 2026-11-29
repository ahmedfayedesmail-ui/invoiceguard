// W3: D9 picks the rate table per settlement row (its own posted day and marketplace), not once for the whole run.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runAudit } from '../../src/engine.js';
import { generate } from '../../gen/generate.js';
const TIERS = (k) => [{ name: 'SYN Small', maxLongestCm: 30, maxMedianCm: 20, maxShortestCm: 10, maxWeightKg: 0.6, fee: 2.5 * k }, { name: 'SYN Standard', maxLongestCm: 60, maxMedianCm: 40, maxShortestCm: 30, maxWeightKg: 2, fee: 3.5 * k }, { name: 'SYN Large', maxLongestCm: 120, maxMedianCm: 60, maxShortestCm: 60, maxWeightKg: 20, fee: 6 * k }];
const P = (id, from, to, k = 1) => ({ id, feeType: 'fulfilment', label: 'SYNTHETIC test pack, not Amazon values', source: 'synthetic test fixture', reviewedOn: from, expiresOn: to, validFrom: from, validTo: to, currency: 'EUR', marketplacePattern: 'amazon\\.', tiers: TIERS(k) });
const g = generate({ seed: 11, refundRate: 0, faults: [{ kind: 'dim_inflate', sku: 'SYN-SKU-002', factor: 2 }] });
const days = [...new Set(g.files.join('\n').split('\n').filter((l) => /SYN-SKU-002/.test(l) && /PerUnit/i.test(l)).map((l) => l.split('\t')[16]))].sort();
const first = days[0], last = days[days.length - 1], split = days[Math.floor(days.length / 2) - 1], next = days[Math.floor(days.length / 2)];
const d9 = (rulePack) => runAudit({ settlements: g.files, feePreview: g.feePreview, declared: g.declared, rulePack }).findings.find((f) => f.rule === 'D9');
const full = d9(P('full', '2026-01-01', '2027-01-01'));
test('W3-5 fixture spans at least two days with per-unit lines', () => { assert.ok(full && days.length >= 2 && split < next); });
test('W3-6 a pack that covers only the first days is used for those rows only; later rows are not given it', () => {
  const a = d9(P('early', '2026-01-01', split));
  assert.ok(a, 'estimate for the covered rows'); assert.ok(a.units > 0 && a.units < full.units, `units ${a.units} must be only the covered rows, not all ${full.units}`);
});
test('W3-7 two packs for two periods: each row is priced by its own period pack', () => {
  const a = d9(P('early', '2026-01-01', split)), b = d9(P('late', next, '2027-01-01'));
  const both = d9([P('early', '2026-01-01', split), P('late', next, '2027-01-01', 2)]);
  assert.ok(a && b && both); assert.equal(both.units, a.units + b.units);
  const d = a.extraMoney / a.units; assert.ok(Math.abs(both.extraMoney - (a.units * d + b.units * d * 2)) < 0.02, `extra ${both.extraMoney}`);
});
test('W3-8 rows outside every pack period are listed as not checked, never estimated with the nearest pack', () => {
  const r = runAudit({ settlements: g.files, feePreview: g.feePreview, declared: g.declared, rulePack: P('early', '2026-01-01', split) });
  assert.ok(r.unchecked.some((u) => u.rule === 'D9'), 'later rows are reported as not checked');
});
test('W3-9 same tier but different weight bands is not a tier crossing', () => {
  const one = { id: 'one', feeType: 'fulfilment', source: 'synthetic test fixture', reviewedOn: '2026-01-01', expiresOn: '2027-01-01', validFrom: '2026-01-01', validTo: '2027-01-01', currency: 'EUR', marketplacePattern: 'amazon\\.',
    tiers: [{ name: 'SYN One', maxLongest: 200, maxMedian: 200, maxShortest: 200, maxWeight: 20, feeBands: [{ overWeight: 0, upToWeight: 0.75, fee: 2.5 }, { overWeight: 0.75, upToWeight: 20, fee: 5 }] }] };
  const r = runAudit({ settlements: g.files, feePreview: g.feePreview, declared: g.declared, rulePack: one });
  assert.equal(r.findings.filter((f) => f.rule === 'D9').length, 0);
});
// ---- Review 11 fixes ----
const FULL = [2026, 1, 1], mkPack = (id, feeType, k = 1, extra = {}) => ({ ...P(id, '2026-01-01', '2027-01-01', k), feeType, ...extra });
const ctl = d9(mkPack('ful', 'fba-fulfilment-standard'));
const toDe = (t) => { const L = t.split('\n'); const h = L[0].split('\t'); const [mi, oi, si] = ['marketplace-name', 'order-id', 'settlement-id'].map((k) => h.indexOf(k)); return L.map((l, i) => { if (i < 1 || !l) return l; const c = l.split('\t'); if (c[mi]) c[mi] = 'Amazon.de (SYNTHETIC)'; if (oi >= 0 && c[oi]) c[oi] = 'D' + c[oi]; if (si >= 0 && c[si]) c[si] = 'D' + c[si]; return c.join('\t'); }).join('\n'); };
test('W3-10 a storage pack is never used for the per-unit tier estimate, alone or in any list order', () => {
  assert.ok(ctl);
  const sto = mkPack('sto', 'storage', 10), ful = mkPack('ful', 'fba-fulfilment-standard');
  assert.equal(d9(sto), undefined, 'a storage pack alone does not run D9');
  for (const list of [[sto, ful], [ful, sto]]) { const f = d9(list); assert.ok(f); assert.equal(f.extraMoney, ctl.extraMoney); assert.equal(f.packId, 'ful'); }
  const cov = runAudit({ settlements: g.files, feePreview: g.feePreview, declared: g.declared, rulePack: [sto, ful] }).coverage.packs;
  assert.equal(cov.find((p) => p.id === 'sto').disposition, 'valid_not_used'); assert.equal(cov.find((p) => p.id === 'ful').disposition, 'selected');
});
test('W3-11 standard and low-price fulfilment tables that both apply are a clash: nothing is chosen', () => {
  const r = runAudit({ settlements: g.files, feePreview: g.feePreview, declared: g.declared, rulePack: [mkPack('std', 'fba-fulfilment-standard'), mkPack('low', 'fba-fulfilment-low-price', 0.5)] });
  assert.equal(r.findings.filter((f) => f.rule === 'D9').length, 0);
  assert.ok(r.unchecked.some((u) => u.rule === 'D9') || r.health.rulesNotRun.some((x) => x.rules?.includes('D9')));
});
test('W3-12 per-unit lines with no usable date are counted as not checked by D9', () => {
  const cut = g.files.map((t) => { const L = t.split('\n'); const h = L[0].split('\t'); const [di, dt, si, ai] = ['posted-date', 'posted-date-time', 'sku', 'amount-description'].map((k) => h.indexOf(k)); let n = 0; return L.map((l, i) => { const c = l.split('\t'); if (i > 0 && c[si] === 'SYN-SKU-002' && /perunit/i.test(String(c[ai]).replace(/[^a-z]/gi, '')) && n < 3) { n += 1; c[di] = ''; c[dt] = ''; return c.join('\t'); } return l; }).join('\n'); });
  const r = runAudit({ settlements: cut, feePreview: g.feePreview, declared: g.declared, rulePack: P('full', '2026-01-01', '2027-01-01') });
  const u = r.unchecked.filter((x) => x.rule === 'D9' && /no usable date|no date/i.test(x.reason));
  assert.equal(u.length, 1, 'one D9 unchecked entry for the undated lines'); assert.match(u[0].reason, new RegExp(`^${3 * g.files.length} per-unit fee lines`)); // 3 rows cut in each file
});
test('W3-13 two packs of one fee type covering the same days say they clash, not that none covers', () => {
  const r = runAudit({ settlements: g.files, feePreview: g.feePreview, declared: g.declared, rulePack: [mkPack('a', 'fba-fulfilment-standard'), mkPack('b', 'fba-fulfilment-standard', 2)] });
  const n = r.health.rulesNotRun.find((x) => x.rules?.includes('D9')); assert.ok(n);
  assert.match(n.reason, /two rule packs/i); assert.doesNotMatch(n.reason, /No rule pack in the list covers/);
});
test('W3-14 a multi-marketplace list: each marketplace row uses the pack of its own store, other-store lines never feed the estimate', () => {
  const es = mkPack('es', 'fba-fulfilment-standard', 1, { marketplacePattern: 'amazon\\.es' }), de = mkPack('de', 'fba-fulfilment-standard', 2, { marketplacePattern: 'amazon\\.de' });
  const both = [...g.files, ...g.files.map(toDe)];
  const f = runAudit({ settlements: both, feePreview: g.feePreview, declared: g.declared, rulePack: [de, es] }).findings.find((x) => x.rule === 'D9');
  assert.ok(f); assert.equal(f.packId, 'es'); assert.equal(f.units, ctl.units); assert.equal(f.extraMoney, ctl.extraMoney);
  assert.equal(d9([de]), undefined, 'a pack for another store does not apply to the Fee Preview row');
});
test('W3-15 a pack with only an expiresOn is a freshness date for the whole table: past it, no row is priced; a pack with its own period is per row', () => {
  const legacy = { ...P('old', '2026-01-01', split) }; delete legacy.validFrom; delete legacy.validTo; legacy.reviewedOn = '2026-01-01'; legacy.expiresOn = split;
  const r = runAudit({ settlements: g.files, feePreview: g.feePreview, declared: g.declared, rulePack: legacy });
  assert.equal(r.findings.filter((f) => f.rule === 'D9').length, 0);
  assert.ok(r.health.rulesNotRun.some((n) => n.rules?.includes('D9') && /expired/.test(n.reason)));
});
// ---- Review 12: fee-type matching ----
test('W3-16 any fulfilment spelling is a fulfilment table: two of them clash, none is silently ignored', () => {
  for (const t of ['fulfilment-low-price', 'fulfilment_low_price', 'fulfillment', 'Fulfillment Low-Price', 'FBA_Fulfillment_Standard']) {
    const r = runAudit({ settlements: g.files, feePreview: g.feePreview, declared: g.declared, rulePack: [mkPack('std', 'fba-fulfilment-standard'), mkPack('low', t, 0.5)] });
    assert.equal(r.findings.filter((f) => f.rule === 'D9').length, 0, t);
    assert.ok(r.health.rulesNotRun.some((x) => x.rules?.includes('D9') && /two rule packs/i.test(x.reason)), t);
    assert.equal(d9(mkPack('only', t))?.packId, 'only', `${t} alone is read`);
  }
});
test('W3-17 a fee type that looks like a fulfilment variant but is not matched is named in a note, never dropped silently', () => {
  const r = runAudit({ settlements: g.files, feePreview: g.feePreview, declared: g.declared, rulePack: [mkPack('std', 'fba-fulfilment-standard'), mkPack('odd', 'fba-size-tier-fee', 0.5)] });
  assert.equal(r.findings.find((f) => f.rule === 'D9')?.packId, 'std');
  assert.ok(r.health.notes.some((n) => /not read/.test(n) && /odd/.test(n)));
  const q = runAudit({ settlements: g.files, feePreview: g.feePreview, declared: g.declared, rulePack: [mkPack('std', 'fba-fulfilment-standard'), mkPack('sto', 'storage', 10)] });
  assert.ok(!q.health.notes.some((n) => /not read/.test(n)), 'storage is not a lookalike');
});
// ---- Review 13 ----
test('W3-18 per-unit lines on another marketplace than the Fee Preview row are counted as not checked, never dropped silently', () => {
  const half = g.files.map((t, fi) => { const L = t.split('\n'); const h = L[0].split('\t'); const [mi, si, ai] = ['marketplace-name', 'sku', 'amount-description'].map((k) => h.indexOf(k)); let n = 0; return L.map((l, i) => { const c = l.split('\t'); if (i > 0 && c[si] === 'SYN-SKU-002' && /perunit/i.test(String(c[ai]).replace(/[^a-z]/gi, '')) && n++ % 2 === 1) { c[mi] = 'Amazon.de (SYNTHETIC)'; return c.join('\t'); } return l; }).join('\n'); });
  const r = runAudit({ settlements: half, feePreview: g.feePreview, declared: g.declared, rulePack: P('full', '2026-01-01', '2027-01-01') });
  const f = r.findings.find((x) => x.rule === 'D9'); assert.ok(f && f.units < ctl.units);
  const u = r.unchecked.filter((x) => x.rule === 'D9' && /different marketplace/.test(x.reason)); assert.equal(u.length, 1);
  assert.match(u[0].reason, /^\d+ per-unit fee lines? /); assert.match(u[0].reason, /not in the estimate/);
  assert.equal(runAudit({ settlements: g.files, feePreview: g.feePreview, declared: g.declared, rulePack: P('full', '2026-01-01', '2027-01-01') }).unchecked.filter((x) => /different marketplace/.test(x.reason)).length, 0, 'single-store run has no such entry');
});
