// One definition of "the figure": figure.js. This file puts one finding at a time through every place that shows or totals a figure and fails
// when two places decide differently. It reads the cell each place writes, not the whole file: a total row's prose ("never counted") makes a
// whole-file scan say "refused" about a file that counted the figure, which is how a coarse check hides a real disagreement.
//
// Two places are compared with a stated limit, not skipped:
//  - next-steps.csv has no amount column by design (NEXT_STEPS_HEADER in next-steps-csv.js), so it cannot show or hide a figure.
//  - summaryOf prints one headline per currency. A figure with no stated currency has no headline there; it is said in the totals section and
//    in the finding's own row. The comparison below therefore requires that the summary never claims a no-currency figure in a currency.
import test from 'node:test';
import assert from 'node:assert/strict';
import { findingsCsv, reportMarkdown, reportJson, resolveTotals, feeTypeBreakdown, summaryOf } from '../../src/report/index.js';
import { clientReportModel } from '../../src/package/client-report.js';
import { parseCsv } from '../../src/report/csv.js';
import { SourceBook } from '../../src/report/sources.js';
import { figureFor } from '../../src/report/figure.js';

const GEN = '2026-11-29T05:00:00.000Z';
const META = { clientRef: 'SYN-1', period: '2026-10-01 to 2026-10-31', grade: 'full', clientName: 'Synthetic Client', preparedBy: 'Synthetic Office', officeName: 'Synthetic Office' };
const BOOK = new SourceBook([]);

const F = (o = {}) => ({
  id: 'D1:SYN-SKU-002:FBA:2026-10-20', rule: 'D1', kind: 'fee_step', sku: 'SYN-SKU-002', firstDay: '2026-10-20', lastDay: '2026-10-20',
  currency: 'EUR', money: 7.77, units: 5, orders: 5, title: 'Fee charged above the level the file itself shows', formula: 'sum of 5 line(s)',
  confidence: 'high', doesNotProve: 'This does not show Amazon agrees.', assumptions: [], refs: [{ file: 0, line: 2 }], refsTotal: 1,
  refsTruncated: false, claimable: true, claimState: 'claimable', filingState: 'ready', ...o,
});
const R = (findings) => ({ ok: true, params: { periodDays: 56 }, findings, health: { files: [], rejected: [], rulesRun: ['D1'], rulesNotRun: [], notes: [], blindSpots: [], dictionary: '' }, dataQuality: [], totalsByCurrency: {} });

// [name, patch, expected figureFor class]
const CASES = [
  ['valid EUR', {}, 'ok'],
  ['lowercase eur', { currency: 'eur' }, 'ok'],
  ['credit -7.77', { money: -7.77 }, 'ok'],
  ['extraMoney only (review)', { money: undefined, extraMoney: 7.77, claimable: false, claimState: 'needs_review', filingState: undefined }, 'ok'],
  ['currency EURO', { currency: 'EURO' }, 'refused'],
  [' EUR spaced', { currency: ' EUR ' }, 'refused'],
  ['currency E1R', { currency: 'E1R' }, 'refused'],
  ['currency number', { currency: 5 }, 'refused'],
  ['Cyrillic E', { currency: '\u0415UR' }, 'refused'],
  ['money+extra differ', { money: 7.77, extraMoney: 8.88 }, 'refused'],
  ['money string', { money: '7.77' }, 'refused'],
  ['money NaN', { money: NaN }, 'refused'],
  ['money Infinity', { money: Infinity }, 'refused'],
  ['sub-minor 7.775', { money: 7.775 }, 'refused'],
  ['float artefact', { money: 0.1 + 0.2 }, 'refused'],
  ['1e21', { money: 1e21 }, 'refused'],
  ['BigInt', { money: 5n }, 'refused'],
  ['array', { money: [7.77] }, 'refused'],
  ['currency empty', { currency: '' }, 'nocur'],
  ['currency missing', { currency: undefined }, 'nocur'],
];

const stateOf = (f) => (f.claimable === false ? 'needs_review' : 'claimable');
const caseFinding = (patch) => { const f = F(patch); for (const k of Object.keys(patch)) if (patch[k] === undefined) delete f[k]; return f; };

// --- one reader per place, each returning the class that place decided -------------------------------------------------------------
const csvRowOf = (rep) => {
  const table = parseCsv(findingsCsv(rep, { generatedAt: GEN })); const head = table[0]; const at = head.indexOf('finding_id');
  const row = table.slice(1).find((r) => /^finding \d+$/.test(r[at] ?? ''));
  return row ? Object.fromEntries(head.map((h, i) => [h, row[i]])) : {};
};
const classOfCsv = (rep) => {
  const r = csvRowOf(rep); const amount = `${r.money ?? ''} ${r.extra_money ?? ''}`; const words = r.state_meaning ?? '';
  if (/no currency stated/.test(amount)) return 'nocur';
  if ((r.money ?? '') !== '' || (r.extra_money ?? '') !== '') return 'counted';
  if (/not shown/.test(words)) return 'refused';
  if (/no currency/.test(words)) return 'nocur';
  return 'blank';
};
const classOfMd = (rep) => {
  const md = reportMarkdown(rep, { generatedAt: GEN });
  const line = md.split('\n').find((l) => l.startsWith('- Money:') || l.startsWith('- Estimate:') || l.startsWith('- Cost observation:')) ?? '';
  if (/no currency stated/.test(line)) return 'nocur';
  if (/not shown/.test(line)) return 'refused';
  if (/\d/.test(line)) return 'counted';
  return 'blank';
};
const classOfJson = (rep) => {
  const j = reportJson(rep, { generatedAt: GEN }); const f = j.findings[0] ?? {};
  if (f.moneyMinor != null || f.extraMoneyMinor != null) return 'counted';
  if (f.money != null && (f.currency == null || f.currency === '')) return 'nocur';
  return 'refused';
};
const classOfPage = (rep) => {
  const row = clientReportModel(rep, { book: BOOK, meta: META, generatedAt: GEN }).groups.flatMap((g) => g.rows)[0] ?? {};
  const text = `${row.amount ?? ''} ${row.estimate ?? ''}`;
  if (/no currency stated/.test(text)) return 'nocur';
  if (/no amount is given|cannot be stated exactly/.test(text)) return 'refused';
  if (/\d/.test(text)) return 'counted';
  return 'blank';
};
const classOfTotals = (rep) => {
  const t = resolveTotals(rep); const buckets = Object.values(t.byCurrency);
  const minor = buckets.some((c) => ['claimable', 'needsReview', 'estimate'].some((k) => c[k] && c[k].minor != null && c[k].minor !== 0));
  if (minor) return 'counted';
  if (buckets.some((c) => ['claimable', 'needsReview', 'estimate'].some((k) => c[k] && c[k].unsafe))) return 'refused';
  if ((t.excluded ?? []).some((x) => x.refused)) return 'refused';
  if ((t.heldNoCurrency?.count ?? 0) > 0) return 'nocur';
  return 'refused';
};
const classOfFeeTypes = (rep) => {
  const totals = resolveTotals(rep); const b = feeTypeBreakdown({ findings: rep.findings, totals });
  if ((b.refused ?? []).length) return 'refused';
  if (b.unknownCurrency) return 'nocur';
  const counted = Object.values(b.totalsByCurrency ?? {}).some((c) => Object.values(c).some((v) => v));
  return counted ? 'counted' : 'blank';
};
const classOfSummary = (rep) => {
  const sm = summaryOf(rep, { book: BOOK, generatedAt: GEN });
  const text = Object.values(sm.byCurrency ?? {}).map((v) => `${v.headline} ${v.deadline ?? ''}`).join(' ') + ` ${sm.note ?? ''} ${JSON.stringify(sm.warnings ?? {})}`;
  if (/no currency/i.test(text)) return 'nocur';
  if (/unavailable|not shown/i.test(text)) return 'refused';
  if (/\d/.test(text)) return 'counted';
  return 'blank';
};

const PLACES = {
  'totals': classOfTotals, 'fee types': classOfFeeTypes, 'summary': classOfSummary, 'findings.csv': classOfCsv,
  'report.md': classOfMd, 'report.json': classOfJson, 'client page': classOfPage,
};

test('C the conformance table: every place decides the figure the way figure.js does', () => {
  const disagreements = [];
  for (const [name, patch, want] of CASES) {
    const f = caseFinding(patch);
    const fig = figureFor(f, stateOf(f));
    const got = fig.status === 'ok' && fig.currency == null ? 'nocur' : fig.status;
    assert.equal(got, want, `${name}: figureFor says ${got}, the table expects ${want}`);
    const rep = R([f]);
    const expect = want === 'ok' ? 'counted' : want; // a place shows an accepted figure as an amount; that is what "counted" means here
    for (const [place, read] of Object.entries(PLACES)) {
      let cls; try { cls = read(rep); } catch (e) { disagreements.push(`${name} @ ${place}: THREW ${e.message}`); continue; }
      // summaryOf prints one headline per currency. A figure it refuses, or one with no stated currency, belongs to no currency bucket, so the
      // summary prints no headline for it; it must never claim such a figure inside a currency. The refusal is said in the totals section, in the
      // finding's own row and in the CSV. This is a stated limit of the summary, not a pass.
      if (place === 'summary' && expect !== 'counted') { if (cls === 'counted') disagreements.push(`${name} @ summary: claims a figure it should not, inside a currency`); continue; }
      if (cls !== expect) disagreements.push(`${name} @ ${place}: ${cls}, but figure.js says ${want}`);
    }
  }
  assert.deepEqual(disagreements, [], `the places disagree about the figure:\n${disagreements.join('\n')}`);
});

test('F1 findings.csv refuses what figure.js refuses, and says why in state_meaning', () => {
  for (const patch of [{ currency: 'EURO' }, { money: 7.77, extraMoney: 8.88 }, { currency: 'E1R' }]) {
    const rep = R([caseFinding(patch)]);
    const row = csvRowOf(rep);
    assert.equal(row.money, '', `${JSON.stringify(patch)}: the CSV printed a figure figure.js refuses`);
    assert.equal(row.money_minor, '', `${JSON.stringify(patch)}: the CSV printed minor units for a refused figure`);
    assert.equal(row.extra_money, '', `${JSON.stringify(patch)}: the CSV printed an estimate figure.js refuses`);
    assert.match(row.state_meaning ?? '', /^.*The figure is not shown: /, `${JSON.stringify(patch)}: the refusal is silent`);
  }
});

test('F2 a money figure that is not a number is refused with a sentence, never a silent empty cell', () => {
  for (const patch of [{ money: '7.77' }, { money: NaN }, { money: 5n }, { money: [7.77] }]) {
    const row = csvRowOf(R([caseFinding(patch)]));
    assert.equal(row.money, '', `${String(patch.money)}: the CSV printed it as an amount`);
    assert.match(row.state_meaning ?? '', /The figure is not shown: a money figure that is not a number/, `${String(patch.money)}: the refusal is silent`);
  }
});

test('F3 a figure with no stated currency says so in the CSV and on the client page, never blank', () => {
  for (const patch of [{ currency: '' }, { currency: undefined }]) {
    const rep = R([caseFinding(patch)]);
    const row = csvRowOf(rep);
    assert.equal(row.money, '7.77 (no currency stated)', `${JSON.stringify(patch)}: the CSV did not say the currency is missing`);
    assert.equal(row.money_minor, '', `${JSON.stringify(patch)}: the CSV gave minor units to a figure with no currency`);
    assert.match(row.state_meaning ?? '', /in no total/, `${JSON.stringify(patch)}: the CSV does not say the figure is in no total`);
    const page = clientReportModel(rep, { book: BOOK, meta: META, generatedAt: GEN }).groups.flatMap((g) => g.rows)[0] ?? {};
    assert.equal(page.amount, '7.77 (no currency stated)', `${JSON.stringify(patch)}: the client page left the amount blank`);
    const md = reportMarkdown(rep, { generatedAt: GEN });
    assert.match(md, /- Money: 7\.77 \(no currency stated\)/, `${JSON.stringify(patch)}: report.md and the other places do not use the same words`);
  }
});

test('F4 report.md prints no claim state name in prose, only plain words', () => {
  const names = ['claimable', 'needs_review', 'held_missing_key', 'estimate_only', 'unreliable_file', 'unverified_file', 'listing_only', 'advisory'];
  for (const name of names) {
    const md = reportMarkdown(R([caseFinding({ claimState: name, claimable: name === 'claimable' })]), { generatedAt: GEN });
    const body = md.split('\n').filter((l) => !/^- Rule |^### /.test(l)).join('\n');
    assert.ok(!new RegExp(`\\b${name}\\b`).test(body), `${name} appears in report.md prose`);
  }
  const md = reportMarkdown(R([caseFinding({ claimState: 'needs_review', claimable: false })]), { generatedAt: GEN });
  assert.match(md, /- Claim state: a person needs to decide before this figure is used/, 'the plain words are missing');
});
