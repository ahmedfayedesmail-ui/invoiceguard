// Defect class: a finding or total that adds money across two currencies or two marketplaces. One deliberate two-marketplace, two-currency case per rule. SYNTHETIC.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runAudit } from '../../src/engine.js';
import { tsv, run, rep, order } from './redteam/gen.mjs';

const fees = [...rep(3, 6), ...rep(3.5, 8)];
const two = (mkFile, extra = {}) => runAudit({ settlements: [mkFile('EUR', 'Amazon.es', '9001', 0), mkFile('GBP', 'Amazon.co.uk', '9002', 300)], ...extra });

test('D1: the same SKU in two marketplaces and currencies gives one finding per marketplace, each in its own currency, with its own money', () => {
  const r = two((cur, m, sid, n0) => tsv(run(fees, 'SAME', n0, 1), { sid, cur, mk: m }));
  const d1 = r.findings.filter((f) => f.rule === 'D1'); assert.equal(d1.length, 2);
  assert.deepEqual(d1.map((f) => f.currency).sort(), ['EUR', 'GBP']); for (const f of d1) assert.equal(f.money, 4);
  assert.equal(new Set(d1.map((f) => f.id)).size, 2);
  assert.equal(r.totals.byCurrency.EUR.claimable.minor, 400); assert.equal(r.totals.byCurrency.GBP.claimable.minor, 400);
});
test('D6: the same SKU surcharged in two currencies gives one finding per currency, never one sum under the first currency', () => {
  const mk = (cur, m, sid, n0) => { const L = []; for (let i = 0; i < 5; i++) { const o = order(n0 + i, 5 + i, 'SAME', 3.0, 1); const fee = o[1]; L.push(...o, { ...fee, 'amount-description': 'FuelSurcharge', amount: '-0.50' }); } return tsv(L, { sid, cur, mk: m }); };
  const r = two(mk, { surcharge: { descPattern: 'Surcharge', ratePct: 5, startDate: '2026-10-01', source: 'synthetic test' } });
  const d6 = r.findings.filter((f) => f.rule === 'D6');
  assert.equal(d6.length, 2, JSON.stringify(r.health.rulesNotRun) + JSON.stringify(d6.map((f) => f.id)));
  assert.deepEqual(d6.map((f) => f.currency).sort(), ['EUR', 'GBP']);
  const [a, b] = d6; assert.equal(a.money, b.money); assert.equal(a.orders, 5); assert.notEqual(a.id, b.id);
});
test('D8: identical lines in two currencies are counted per currency, never together', () => {
  const mk = (cur, m, sid, n0) => { const o = order(n0, 5, 'DUP', 3.0, 1); return tsv([...o, o[1]], { sid, cur, mk: m }); };
  const r = two(mk); const d8 = r.findings.filter((f) => f.rule === 'D8');
  assert.equal(d8.length, 2); assert.deepEqual(d8.map((f) => f.currency).sort(), ['EUR', 'GBP']); for (const f of d8) assert.equal(f.extraMoney, 3);
});
test('D7: unrecognised lines in two currencies are listed per currency', () => {
  const mk = (cur, m, sid, n0) => tsv(run(fees, 'U' + n0, n0, 1, 1, { desc: 'Totally Unknown Fee Name' }), { sid, cur, mk: m });
  const r = two(mk); const d7 = r.findings.filter((f) => f.rule === 'D7' && /Unknown/.test(f.title));
  assert.equal(d7.length, 2); assert.deepEqual(d7.map((f) => f.currency).sort(), ['EUR', 'GBP']); for (const f of d7) assert.equal(f.netAmount, -46);
});
test('totals never add across currencies and every finding carries exactly one currency', () => {
  const r = two((cur, m, sid, n0) => tsv(run(fees, 'T' + n0, n0, 1), { sid, cur, mk: m }));
  assert.deepEqual(Object.keys(r.totals.byCurrency).sort(), ['EUR', 'GBP']);
  for (const f of r.findings) assert.ok(typeof f.currency === 'string' && f.currency.length === 3, f.id);
});
test('finding ids are unique in every golden case', async () => {
  const { cases } = await import('../integration/golden-cases.js');
  for (const c of cases()) { const ids = runAudit(c.input ?? { settlements: c.texts }).findings.map((f) => f.id); assert.equal(new Set(ids).size, ids.length, c.name); }
});
