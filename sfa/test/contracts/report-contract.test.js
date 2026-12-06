// Every golden-case report must satisfy the contract validator, and the validator must reject broken reports.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cases } from '../integration/golden-cases.js';
import { runAudit } from '../../src/index.js';
import { validateReport } from '../../src/contracts/validate-report.js';
import { sumMinor, toMinor } from '../../src/contracts/currency.js';
for (const c of cases()) test(`contract: ${c.name} report is valid`, () => { assert.deepEqual(validateReport(runAudit(c.input)), []); });
test('validator rejects: claimable estimate, wrong total, missing does-not-prove, claimState mismatch', () => {
  const r = runAudit(cases().find((c) => c.name === 'gen-0-3').input); assert.ok(r.findings.length);
  const clone = () => JSON.parse(JSON.stringify(r));
  { const x = clone(); x.totalsByCurrency = { EUR: 999999 }; assert.ok(validateReport(x).some((m) => /totals/.test(m))); }
  { const x = clone(); x.findings[0].doesNotProve = ''; assert.ok(validateReport(x).some((m) => /does-not-prove/.test(m))); }
  { const x = clone(); x.findings[0].claimState = 'estimate_only'; x.findings[0].claimable = true; assert.ok(validateReport(x).some((m) => /claimState/.test(m))); }
  { const x = clone(); assert.ok(validateReport(x, { strict: true }).some((m) => /schemaVersion/.test(m))); }
  { const x = clone(); x.findings.push({ ...x.findings[0], id: 'D9:x', rule: 'D9', claimable: true, money: 5 }); assert.ok(validateReport(x).some((m) => /estimate/.test(m))); }
});
test('currency: integer minor units, no mixing', () => {
  assert.equal(sumMinor([{ money: 0.1, currency: 'EUR' }, { money: 0.2, currency: 'EUR' }]).money, 0.3);
  assert.equal(toMinor(500, 'JPY'), 500); assert.equal(toMinor(1.234, 'KWD'), 1234); assert.equal(toMinor(1.234, 'EUR'), null); // D9 ruling: more decimals than the currency has is refused, never rounded
  assert.throws(() => sumMinor([{ money: 1, currency: 'EUR' }, { money: 1, currency: 'GBP' }]));
});
