// S13 (security review): runAudit merged { ...DEFAULTS, ...userParams }. A parameter passed as undefined, null, NaN or text replaced its default,
// so a threshold became NaN and every comparison false: findings vanished with no note (stepPct, stepAbs, minBase, levelTol*, previewTol*) or the
// run changed (minRun). The report then says nothing was found. No UI path passes params today; this guards every other caller.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../../gen/generate.js';
import { runAudit } from '../../src/engine.js';
import { DEFAULTS } from '../../src/engine/index.js';

const g = generate({ seed: 41, periodDays: 56, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 1100 }, { kind: 'dup_line', sku: 'SYN-SKU-005', day: 10 }] });
const run = { settlements: g.files, feePreview: g.feePreview, declared: g.declared };
const sig = (r) => JSON.stringify([r.findings.map((f) => [f.rule, f.claimState, f.money]), r.totals]);
const base = runAudit(run, {});

test('S13 control: the baseline run has findings, and a real override still changes the run', () => {
  assert.ok(base.findings.length >= 2, 'baseline has ' + base.findings.length + ' findings');
  assert.notEqual(sig(runAudit(run, { stepAbs: 500000 })), sig(base), 'a valid parameter must still take effect');
});
const BAD = [undefined, null, NaN, 'abc', Infinity, -Infinity, {}, [], -1, 0, 1e12, '5'];
for (const k of [...Object.keys(DEFAULTS), 'maxRows']) {
  test(`S13 ${k}: undefined, null, NaN, text, Infinity, objects, negative, zero and huge values keep the default and say so (no silent change)`, () => {
    for (const bad of BAD) {
      if (bad === 1e12 && !/Pct$|Pts$|Abs$|maxRefs|minBase|minRun|globalMinSkus|renameMaxGapDays|maxRows/.test(k)) continue;
      const r = runAudit(run, { [k]: bad });
      assert.equal(sig(r), sig(base), `${k}=${JSON.stringify(bad) ?? String(bad)} changed the result`);
      assert.ok((r.dataQuality ?? []).some((m) => m.includes(`"${k}"`)), `${k}=${String(bad)}: the ignored value is not mentioned in dataQuality`);
    }
  });
}
test('S13 maxRows can lower the row cap but a huge value never lifts it, and a valid lower cap is applied', () => {
  const r = runAudit(run, { maxRows: 5 }); assert.ok((r.filesNotRead ?? []).length > 0 || r.ok === false || (r.health?.rejected ?? []).length > 0, 'a cap of 5 rows was not applied');
});
test('S13 the row cap boundary counts the summary line: 500,000 lines pass, 500,001 are refused (the message says so)', async () => {
  const { parseSettlement } = await import('../../src/ingest/index.js'); const { BUDGET } = await import('../../src/runtime/budget.js');
  const HDR = ['settlement-id', 'settlement-start-date', 'settlement-end-date', 'deposit-date', 'total-amount', 'currency', 'transaction-type', 'order-id', 'amount-type', 'amount-description', 'amount'].join('\t');
  const row = (i) => ['9', '', '', '', i === 0 ? '0.00' : '', 'USD', i === 0 ? '' : 'FBAFees', '', i === 0 ? '' : 'ItemFees', i === 0 ? '' : 'FBAPerUnitFulfillmentFee', i === 0 ? '' : (i % 2 ? '-1.00' : '1.00')].join('\t');
  const make = (n) => [HDR, ...Array.from({ length: n }, (_, i) => row(i))].join('\n');
  const at = parseSettlement(make(BUDGET.maxRows), { overCap: 'refuse' }); assert.notEqual(at.error, 'TOO_MANY_ROWS', 'exactly the cap was refused: ' + at.message);
  const over = parseSettlement(make(BUDGET.maxRows + 1), { overCap: 'refuse' }); assert.equal(over.error, 'TOO_MANY_ROWS'); assert.match(over.message, /summary/i, 'the message does not say the summary line counts');
});

// S13b (red team review 9): the parser itself must never throw on a bad maxRows, and the report shows a setting the seller changed.
import { parseSettlement } from '../../src/ingest/settlement.js';
import { validateDeclared } from '../../src/ingest/declared.js';
const TSV = g.files[0];
test('S13b parseSettlement: an invalid maxRows keeps the built-in cap and never throws', () => {
  for (const bad of [-5, 0, NaN, 'x', 1.5, null, Infinity, 1e12, {}, []]) {
    let r; assert.doesNotThrow(() => { r = parseSettlement(TSV, { maxRows: bad }); }, 'threw for ' + String(bad));
    assert.notEqual(r.error, 'NO_ROWS', 'misleading NO_ROWS for ' + String(bad));
    assert.equal(r.ok, true, 'refused for ' + String(bad));
  }
});
test('S13b validateDeclared: an invalid maxRows or maxBytes keeps the built-in limit, so a valid 200-row file is still read in full', () => {
  const csv = 'sku,longest,median,shortest,dimUnit,weight,weightUnit\n' + Array.from({ length: 200 }, (_, i) => 'S' + i + ',24,16,6,cm,0.4,kg').join('\n') + '\n';
  for (const bad of [null, -5, 0, NaN, 'x', '5', 1.5, 1e12]) for (const k of ['maxRows', 'maxBytes']) {
    const r = validateDeclared(csv, { [k]: bad });
    assert.equal(r.ok, true, `${k}=${String(bad)} gave ${r.error}`); assert.equal(r.rows.length, 200, `${k}=${String(bad)}`);
  }
});
test('S13b truncate note: with maxRows 3, the file is cut to 3 lines, and the note says so', () => {
  const r = parseSettlement(TSV, { maxRows: 3, overCap: 'truncate' });
  assert.equal(r.ok, true); const n = r.notes.join(' ');
  assert.match(n, /first 3 lines/); assert.match(n, /summary line counts as one/); assert.match(n, /up to 2 are data rows/);
});
test('S13b a non-default setting the seller chose is named in dataQuality; defaults add no line', () => {
  const one = (p) => runAudit({ settlements: g.files }, p).health.dataQuality.join(' | ');
  assert.match(one({ minBase: 7 }), /"minBase" = 7 is in use instead of the default/);
  assert.match(one({ maxRows: 50 }), /row limit of 50 lines per file/);
  assert.doesNotMatch(one({ minBase: DEFAULTS.minBase }), /is in use/);
  assert.doesNotMatch(one({}), /is in use|row limit/);
});
