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
