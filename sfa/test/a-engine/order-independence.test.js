// B3: the same files in any order give the same finding ids, dates, money, counts and totals. SYNTHETIC.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runAudit } from '../../src/engine.js';
import { cases } from '../integration/golden-cases.js';

const strip = (r) => r.findings.map((f) => JSON.stringify({ id: f.id, rule: f.rule, firstDay: f.firstDay, lastDay: f.lastDay, money: f.money, extraMoney: f.extraMoney, units: f.units, orders: f.orders, refsTotal: f.refsTotal, state: f.claimState, netAmount: f.netAmount })).sort();
const shuffles = (a) => { const out = [[...a].reverse()]; for (let k = 1; k < a.length; k++) out.push([...a.slice(k), ...a.slice(0, k)]); return out; };

test('every golden case: files reversed or rotated give identical finding ids, first and last dates, money, units, counts, states and totals', () => {
  let multi = 0;
  for (const c of cases()) {
    const inp = c.input ?? { settlements: c.texts }; if (!inp.settlements || inp.settlements.length < 2) continue; multi++;
    const base = runAudit(inp); const a = strip(base);
    for (const o of shuffles(inp.settlements)) { const r = runAudit({ ...inp, settlements: o }); assert.deepEqual(strip(r), a, `${c.name}: finding set changed with file order`); assert.deepEqual(r.totals, base.totals, `${c.name}: totals changed`); assert.deepEqual(r.totalsByCurrency, base.totalsByCurrency); }
  }
  assert.ok(multi >= 5, 'enough multi-file cases to mean something');
});

test('D8 is exercised by the golden cases, and a line repeated across two files is counted once upstream so it makes no cross-file D8', async () => {
  const withD8 = cases().filter((c) => runAudit(c.input ?? { settlements: c.texts }).findings.some((f) => f.rule === 'D8'));
  assert.ok(withD8.length >= 3, 'D8 must appear in the golden cases the order test covers');
  assert.ok(withD8.some((c) => (c.input ?? { settlements: c.texts }).settlements.length >= 2), 'at least one D8 case has several files');
  const { tsv, order } = await import('./redteam/gen.mjs');
  const a = tsv([...order(1, 4, 'S1', 3), ...order(2, 5, 'S1', 3)], { sid: '9001' });
  const b = tsv([...order(1, 4, 'S1', 3)], { sid: '9002' });
  const fwd = runAudit({ settlements: [a, b] }), rev = runAudit({ settlements: [b, a] });
  assert.equal(fwd.findings.filter((f) => f.rule === 'D8').length, 0);
  assert.deepEqual(strip(rev), strip(fwd));
});

test('the overlap note says what happened, not which file: its text is the same in either upload order', async () => {
  const { tsv, order } = await import('./redteam/gen.mjs');
  const a = tsv([...order(1, 4, 'S1', 3), ...order(2, 5, 'S1', 3)], { sid: '9001' });
  const b = tsv([...order(1, 4, 'S1', 3)], { sid: '9002' });
  const q = (r) => [...(r.health?.dataQuality ?? r.dataQuality ?? [])].sort();
  const f = q(runAudit({ settlements: [a, b] })), v = q(runAudit({ settlements: [b, a] }));
  assert.ok(f.some((s) => /counted once/.test(s)));
  assert.deepEqual(v, f);
  assert.ok(!f.some((s) => /counted once/.test(s) && /^file \d/.test(s)));
});
