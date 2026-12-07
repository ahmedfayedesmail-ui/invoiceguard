// Item 5: the peer's adversarial list as the input space. SYNTHETIC. Every case here is a value a real file can carry.
// The rules under test: a refused figure is never 0, never silent, never a smaller complete-looking number; a refusal in one currency
// leaves the other currencies alone; and the same finding reads the same in findings.csv, next-steps.csv, report.json and report.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { figureFor } from '../../src/report/figure.js';
import { deriveTotals, resolveTotals } from '../../src/report/totals.js';
import { feeTypeBreakdown, feeTypeSentence } from '../../src/report/fee-types.js';
import { reportMarkdown } from '../../src/report/report-md.js';
import { findingsCsv, FINDINGS_HEADER } from '../../src/report/findings-csv.js';
import { keyOf } from '../../src/report/text.js';
import { nextStepsCsv } from '../../src/report/next-steps-csv.js';
import { reportJson } from '../../src/report/report-json.js';

const F = (id, feeLine, currency, claimState, filingState, fig) => ({ id, feeLine, currency, claimState, filingState, refs: [{ file: 0, line: 2 }], refsTotal: 1, ...fig });
const R = (id, feeLine, c, m) => F(id, feeLine, c, 'claimable', 'ready', { money: m });
const report = (findings) => ({ ok: true, findings, health: { files: [{ file: 0, name: 'f.csv' }], rejected: [], rulesRun: [], rulesNotRun: [], notes: [], blindSpots: [], dictionary: '' }, dataQuality: [] });
const v = (x) => (x == null || x.unsafe ? null : x.minor);
// A real CSV reader: a naive split(',') misreads quoted cells and would make every assertion below meaningless.
const parseCsv = (text) => {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; continue; }
    if (ch === '"') q = true; else if (ch === ',') { row.push(cell); cell = ''; } else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; } else if (ch !== '\r') cell += ch;
  }
  if (cell.length || row.length) { row.push(cell); rows.push(row); }
  return rows;
};
const col = (row) => Object.fromEntries(FINDINGS_HEADER.map((h, i) => [h, row[i]]));

test('ADV-1 money and extraMoney edge values: exact or refused, never a zero and never silent', () => {
  const refusedValues = [1.005, 0.1 + 0.2, 1e-7, 1e21, 5e-324, '5', ' 5 ', '5.00', '0x10', '', true, [5], { valueOf: () => 5 }, 5n, new Number(5), Infinity, NaN];
  for (const value of refusedValues) {
    const g = figureFor({ money: value, currency: 'EUR' }, 'claimable');
    assert.equal(g.status, 'refused', `${String(value)} must be refused, not read as an amount`);
    assert.equal(g.minor, undefined, `${String(value)} must carry no minor figure`);
    // And the refusal is said out loud: the finding is named, never dropped and never counted as 0.
    const d = deriveTotals({ findings: [{ ...R('x', 'FBA', 'EUR', 5), money: value }] });
    assert.equal(d.excluded.filter((x) => x.refused).length, 1, `${String(value)} must be listed as refused`);
    assert.equal(v(d.byCurrency.EUR?.claimable), null, `${String(value)} must keep the EUR total unavailable`);
    const b = feeTypeBreakdown({ findings: [{ ...R('x', 'FBA', 'EUR', 5), money: value }] });
    assert.equal(b.refused.length, 1, `${String(value)} must be listed in the breakdown`);
  }
  // The values that ARE amounts stay exact.
  assert.deepEqual([figureFor({ money: -0, currency: 'EUR' }, 'claimable').status, figureFor({ money: -0, currency: 'EUR' }, 'claimable').minor], ['ok', 0]);
  assert.equal(figureFor({ money: 5, currency: 'EUR' }, 'claimable').minor, 500);
});

test('ADV-2 money and extraMoney together: equal is one figure, a 1-minor difference is refused, and a missing figure is never 0', () => {
  assert.equal(figureFor({ money: 5, extraMoney: 5, currency: 'EUR' }, 'claimable').minor, 500);
  // 06:08 ruled that a claimable row reads money only. 12:15 (parent ruling) supersedes that for ONE case: two different NUMBERS are a conflict and the row is refused,
  // never one of the two picked. A broken (non-number) extraMoney beside money is still not a second opinion and does not refuse the row.
  for (const [m, e] of [[5, 5.01], [0, 5]]) { const g = figureFor({ money: m, extraMoney: e, currency: 'EUR' }, 'claimable'); assert.equal(g.status, 'refused', `${m} vs ${e}`); assert.equal(g.why, 'this record carries two different figures, so none is used'); }
  for (const bad of ['5', 5n, [5], {}, true]) assert.equal(figureFor({ money: 5, extraMoney: bad, currency: 'EUR' }, 'claimable').status, 'refused', String(typeof bad)); // a string beside a number is a silent pick of the same kind (parent ruling, Dec 6)
  // NaN, Infinity and -Infinity are numbers that are not finite: the record is corrupt and is refused, never read as the other field (parent ruling, Dec 6, after the red team).
  for (const bad of [NaN, Infinity, -Infinity]) assert.equal(figureFor({ money: 5, extraMoney: bad, currency: 'EUR' }, 'claimable').status, 'refused', String(bad));
  // ...and an estimate-only row with two different numbers is refused too (12:15).
  assert.equal(figureFor({ money: 500, extraMoney: 7.77, currency: 'EUR' }, 'estimate_only').status, 'refused');
  // money null with extraMoney set, and an absent money key, both mean "no figure of this kind": listed, counted nowhere, never 0.
  for (const fig of [{ money: null, extraMoney: 5 }, { extraMoney: 5 }]) {
    const g = figureFor({ ...fig, currency: 'EUR' }, 'claimable');
    assert.equal(g.status, 'none', `${JSON.stringify(fig)} has no claimable figure`);
    const f = { id: 'n', feeLine: 'FBA', currency: 'EUR', claimState: 'claimable', filingState: 'ready', refs: [{ file: 0, line: 2 }], ...fig };
    const d = deriveTotals({ findings: [f] });
    // Nothing was counted in EUR, so the claimable total is 0: a true statement about an empty sum, not a missing figure dressed as a number.
    // What must never happen is the figure itself being counted or silently dropped.
    // Changed with the C2 ruling (parent, 06:06): a currency that contributed nothing is ABSENT, not a bucket of zeros. A zero has to
    // mean we looked and found none; here there was no figure of this kind to look at, so the currency never appears and the row is
    // named in excluded instead. The old assertion here was `=== 0`, which is the confident zero C2 removed.
    assert.equal(d.byCurrency.EUR, undefined, 'a currency that contributed nothing must not appear at all');
    assert.equal(d.excluded.length, 1, 'a finding with no figure is still listed');
    assert.ok(!JSON.stringify(d.byCurrency).includes('500'), 'the figure with no kind is in no total');
  }
});

test('ADV-3 currency spellings: a lower-case code is read, everything that is not a three-letter code is refused with a reason', () => {
  const ok = { eur: 'EUR', XXX: 'XXX', XTS: 'XTS' };
  for (const [given, want] of Object.entries(ok)) assert.equal(figureFor({ money: 5, currency: given }, 'claimable').currency, want);
  for (const bad of [' EUR', 'EUR\n', 'EU', 'EURO', 'E1R', '\u0415UR', '\uFF25\uFF35\uFF32', 5, {}, ['EUR']]) {
    const g = figureFor({ money: 5, currency: bad }, 'claimable');
    assert.equal(g.status, 'refused', `${JSON.stringify(bad)} must be refused`);
    assert.ok(String(g.why ?? '').length > 0, `${JSON.stringify(bad)} must carry a reason`);
  }
});

test('ADV-4 a refusal in one currency leaves the others alone; unavailable plus refused in one currency says both', () => {
  // The refused row is money that is not a number: a differing extraMoney no longer refuses a claimable row (parent ruling, 06:08).
  const findings = [R('ok', 'FBA', 'EUR', 9.99), F('r', 'FBA', 'EUR', 'claimable', 'ready', { money: '5' }), R('g', 'Storage', 'GBP', 2), R('j', 'Storage', 'JPY', 1500)];
  const d = deriveTotals({ findings });
  assert.equal(v(d.byCurrency.EUR.claimable), null, 'EUR is unavailable');
  assert.equal(v(d.byCurrency.GBP.claimable), 200, 'GBP is untouched');
  assert.equal(v(d.byCurrency.JPY.claimable), 1500, 'JPY is untouched');
  // The sentence at 1 refused and at 2 refused: the count is stated and the plural is right.
  const one = feeTypeSentence(feeTypeBreakdown({ findings, totals: resolveTotals({ findings }) }));
  assert.match(one, /1 finding was left out/, one);
  const two = feeTypeSentence(feeTypeBreakdown({ findings: [...findings, F('r2', 'FBA', 'EUR', 'claimable', 'ready', { money: '5' })], totals: resolveTotals({ findings: [...findings, F('r2', 'FBA', 'EUR', 'claimable', 'ready', { money: '5' })] }) }));
  assert.match(two, /2 findings were left out/, two);
  // A refused figure in a held finding and in an estimate: each stays out of every total.
  const held = [F('h', 'FBA', 'EUR', 'unreliable_file', null, { money: 50 }), F('hr', 'FBA', 'EUR', 'unreliable_file', null, { money: 1.005 })];
  const dh = deriveTotals({ findings: held });
  assert.equal(dh.excluded.filter((x) => x.refused).length, 1, 'the refused held figure is named');
  // Same C2 change: held money is in no total, and a currency with no contributing row and no unavailable bucket is absent rather than 0.
  assert.equal(dh.byCurrency.EUR, undefined, 'held money is in no claimable total, and the currency is not invented to say so');
  assert.ok(!JSON.stringify(dh.byCurrency).includes('5000'), 'the held 50.00 is in no total');
  const est = [F('e', 'Storage', 'EUR', 'estimate_only', null, { extraMoney: 6 }), F('er', 'Storage', 'EUR', 'estimate_only', null, { extraMoney: 1.005 })];
  const de = deriveTotals({ findings: est });
  assert.equal(de.excluded.filter((x) => x.refused).length, 1);
});

test('ADV-5 CSV cells: a formula-looking value never starts a cell as a live formula, and quotes, commas, tabs and newlines stay inside one cell', () => {
  const hostile = ['=1+1', '+5', '-5', '@SUM(A1)', 'a,b', 'a"b', 'a\nb', 'a\tb', '\uFEFFa', 'a '];
  const rep = report(hostile.map((h, i) => ({ ...R('h' + i, 'FBA', 'EUR', 5), sku: h })));
  const rows = parseCsv(findingsCsv(rep, { generatedAt: '2026-01-01T00:00:00Z' }));
  assert.equal(rows[0].length, FINDINGS_HEADER.length, 'the header has one cell per column');
  const body = rows.slice(1).map(col);
  // Text is cleaned before it is written (BOM and trailing space dropped, newlines and tabs collapsed to a space), so the expectation
  // is the cleaned form, never the raw bytes: the check is that nothing becomes a formula and no cell splits a row.
  const cleaned = (h) => h.replace(/^\uFEFF/, '').replace(/[\n\t]/g, ' ').replace(/\s+$/, '');
  for (const h of hostile) {
    const row = body.find((r) => r.sku === cleaned(h) || r.sku === "'" + cleaned(h));
    assert.ok(row, `the row for ${JSON.stringify(h)} is present`);
    // Every text column neutralises a leading =, +, -, @, tab or CR (parent ruling, 11:36 PM), so a text cell can never start a formula even
    // when the value happens to look like an amount. Only the amount columns keep the bytes a number was written with.
    if (['=1+1', '+5', '-5', '@SUM(A1)'].includes(h)) assert.equal(row.sku, "'" + cleaned(h), `${JSON.stringify(h)} must be neutralised in a text column: ${JSON.stringify(row.sku)}`);
    else assert.equal(row.sku, cleaned(h), `${JSON.stringify(h)} is cleaned to its visible text`);
    assert.equal(rows.every((r) => r.length === FINDINGS_HEADER.length), true, 'no cell split a row');
  }
  // A refused figure writes an empty figure cell and a reason, never 0.00.
  const refusedRows = parseCsv(findingsCsv(report([R('ok', 'FBA', 'EUR', 9.99), F('r', 'FBA', 'EUR', 'claimable', 'ready', { money: 1.005 })]), { generatedAt: '2026-01-01T00:00:00Z' })).slice(1).map(col);
  const bad = refusedRows.find((r) => r.finding_key === keyOf('r')); // the machine key, not the client reference in finding_id
  assert.equal(bad.money, '', 'a refused figure has no money cell');
  assert.equal(bad.money_minor, '', 'a refused figure has no minor cell');
  assert.ok(bad.state_meaning && bad.state_meaning.length > 0, 'the refusal is said in words');
  assert.ok(!refusedRows.some((r) => r.money === '0.00' || r.money_minor === '0'), 'nothing reads as 0.00');
  assert.ok(nextStepsCsv(report([R('ok', 'FBA', 'EUR', 9.99), F('r', 'FBA', 'EUR', 'claimable', 'ready', { money: 1.005 })]), { generatedAt: '2026-01-01T00:00:00Z' }).length > 0);
  // The amount columns are untouched: a real figure still reads as a number, and a negative one keeps its sign.
  const amountRows = parseCsv(findingsCsv(report([R('ok', 'FBA', 'EUR', 9.99), R('neg', 'FBA', 'EUR', -2.5)]), { generatedAt: '2026-01-01T00:00:00Z' })).slice(1).map(col);
  assert.equal(amountRows.find((r) => r.finding_key === keyOf('ok')).money, '9.99', 'a positive amount keeps its bytes');
  assert.equal(amountRows.find((r) => r.finding_key === keyOf('ok')).money_minor, '999', 'a positive amount keeps its minor units');
  assert.equal(amountRows.find((r) => r.finding_key === keyOf('neg')).money, '-2.50', 'a negative amount keeps its sign, never an apostrophe');
});

test('ADV-6 round trip through report.json: a refused figure exports no minor number and comes back refused, never 0', () => {
  // Same change: the refused row is a sub-minor figure, not a conflicting pair. It is numeric, so the raw value survives the round
  // trip - a non-numeric string is normalised to null by the JSON writer, which is a separate question about raw-value preservation.
  const findings = [R('ok', 'FBA', 'EUR', 9.99), F('r', 'FBA', 'EUR', 'claimable', 'ready', { money: 1.005 }), R('g', 'Storage', 'GBP', 2)];
  const json = JSON.parse(JSON.stringify(reportJson(report(findings), { generatedAt: '2026-01-01T00:00:00Z' })));
  // Located by finding_key: report.json carries no engine id (F1), and the key is what the file itself uses to name a finding.
  const r = json.findings.find((f) => f.finding_key === keyOf('r'));
  assert.equal(r.moneyMinor, null, 'a refused figure carries no minor number in report.json');
  assert.equal(r.money, 1.005, 'the raw figure stays, so the refusal can be re-derived');
  const d = deriveTotals({ findings: json.findings });
  assert.equal(v(d.byCurrency.EUR?.claimable), null, 're-derived EUR total is unavailable, not 999');
  assert.equal(d.excluded.filter((x) => x.refused).length, 1, 're-derived refusal count is 1');
  assert.equal(v(d.byCurrency.GBP?.claimable), 200, 're-derived GBP is untouched');
  // The same finding reads the same in report.md: the refusal is named there too.
  const md = reportMarkdown(report(findings), { generatedAt: '2026-01-01T00:00:00Z' });
  assert.match(md, /refused/, 'report.md names the refusal');
});
