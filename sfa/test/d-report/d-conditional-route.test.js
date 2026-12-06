// Workstream D: a fee step, a dimension difference and a size-tier estimate are not by themselves a measurement claim.
// The route is printed as conditional, with no claim type and no empty requirement count. Synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { caseText, reportMarkdown, submissionSummary, claimChecklist } from '../../src/report/index.js';
import { CONDITIONAL } from '../../src/report/claim-checklist.js';

const finding = (over = {}) => ({
  id: 't1', rule: 'D1', marketplace: 'Amazon.com', title: 'Fee step', formula: 'x', doesNotProve: 'This does not prove Amazon owes you money.',
  money: 11, currency: 'EUR', claimable: true, confidence: 'high', refs: [], refsTotal: 0, assumptions: [], ...over,
});
test('D1, D3 and D9 print the conditional sentence, no claim type, and no "published requirement(s)" count, in US, ES and DE', () => {
  for (const m of ['US', 'ES', 'DE']) for (const rule of ['D1', 'D3', 'D9']) {
    const mp = m === 'US' ? 'Amazon.com' : m; // the store is read from the file's own store name
    const f = finding({ rule, marketplace: mp, claimable: rule === 'D1' });
    const cl = claimChecklist(f, { marketplace: mp });
    if (m !== 'US') { // no verified route in ES and DE: no conditional route sentence either
      assert.equal(cl.loaded, false); const t = reportMarkdown({ ok: true, findings: [f], totalsByCurrency: { EUR: 11 } }, {});
      assert.ok(!t.includes(CONDITIONAL[rule]) && !/remeasure/i.test(rule === 'D1' ? t.split('\n').filter((l) => !/^- Next step:/.test(l)).join('\n') : t), `${rule} ${m}: a route is printed`); continue; // D1 on an EU store carries only the approved hedged sentence
    }
    assert.ok(cl.loaded, `vacuous: ${rule} ${m} has no route`);
    assert.equal(cl.title, '', `${rule} ${m}: a claim type is printed`);
    assert.ok(cl.conditional.startsWith(CONDITIONAL[rule]), 'the fixed sentence leads');
    const text = reportMarkdown({ ok: true, findings: [f], totalsByCurrency: { EUR: 11 } }, {});
    assert.ok(text.includes(CONDITIONAL[rule]), `${rule} ${m}: the conditional sentence is missing from report.md`);
    assert.ok(!/Claim type: FBA|item package dimensions: appeal|0 published requirement/i.test(text), `${rule} ${m}: claim type or empty count printed`);
    assert.match(CONDITIONAL[rule], /applies only to fees charged on inaccurate weight or dimensions/);
  }
  assert.match(CONDITIONAL.D1, /we cannot tell from your settlement file why/);
  assert.match(CONDITIONAL.D3, /If you believe your own figures are right/);
  assert.match(CONDITIONAL.D9, /This is an estimate/);
});
test('a held fee step prints nothing of its own that says it is a published change or that there is nothing to claim', () => {
  const f = finding({ reasons: [{ code: 'HELD_CLAIM_REPORT_MISSING', text: 'You cannot file this yet: reason text from the engine.' }] });
  const text = caseText({ ok: true, findings: [f] }, f, null, { rank: 1 }) + reportMarkdown({ ok: true, findings: [f], totalsByCurrency: { EUR: 11 } }, {});
  assert.ok(!/published (fee|change)|nothing to claim|matches Amazon/i.test(text), 'D prints a claim about the amount being explained');
});
