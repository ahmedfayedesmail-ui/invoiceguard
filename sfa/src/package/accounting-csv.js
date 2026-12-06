// Accounting-ready CSV (B5). Every amount is integer minor units plus an ISO currency; the decimal column is a convenience.
// One row never mixes currencies and no row sums two currencies. Estimates are in their own columns and never in an amount column.
// Locale 'plain': comma delimiter, dot decimals. Locale 'es': semicolon delimiter, decimal comma, UTF-8 BOM (what Spanish Excel opens correctly).
// Every text cell goes through the existing formula-neutralising writer (csvCell); the delimiter swap never touches cell content.
import { csvCell, idToken, skuText } from '../report/text.js';
import { exportView, rankInCurrency } from '../report/view.js';
import { resolveTotals } from '../report/totals.js';
import { claimStateOf, filingStateOf, reasonCodesOf } from '../report/state.js';
import { toMinor, formatMinor, fromMinor, exponentOf, isUnsafeBucket, UNSAFE_TOTAL_TEXT } from '../report/money.js';
import { refsOf, neutralFileName } from '../report/sources.js';

export const LOCALES = { plain: { delim: ',', decimal: '.', bom: false }, es: { delim: ';', decimal: ',', bom: true } };
const BOM = '\uFEFF';

/** minor units -> a plain decimal string ("1234.50" or, in 'es', "1234,50"), no thousands separator, exact (integer arithmetic). */
export function decimalOf(minor, currency, decimal = '.') {
  if (minor == null || !Number.isInteger(minor)) return '';
  const e = exponentOf(currency); const neg = minor < 0; const a = String(Math.abs(minor)).padStart(e + 1, '0');
  const s = e ? `${a.slice(0, -e)}.${a.slice(-e)}` : a;
  return (neg ? '-' : '') + (decimal === '.' ? s : s.replace('.', decimal));
}
const cellFor = (v, loc, amount = true) => {
  // An exact amount we wrote ourselves is never quoted and never prefixed - but only when it cannot contain the
  // delimiter. A text value equal to "1,5" also matches the amount shape, and writing it raw in a comma-delimited
  // file would split the row in two; anything holding the delimiter goes through csvCell, which quotes it.
  if (amount && typeof v === 'string' && /^-?\d+([.,]\d+)?$/.test(v) && !v.includes(loc.delim)) return v;
  let s = csvCell(v, { amount });
  if (loc.delim !== ',' && !s.startsWith('"') && s.includes(loc.delim)) s = '"' + s + '"';
  if (loc.delim !== ',' && s.startsWith('"') === false && /[\r\n]/.test(s)) s = '"' + s + '"';
  return s;
};
const rowOf = (cells, loc, flags) => cells.map((c, i) => cellFor(c, loc, flags ? flags[i] === true : true)).join(loc.delim);
// The columns that carry an amount the file stated keep a number's bytes; every other column neutralises a leading =, +, -, @, tab or CR
// (parent ruling, 11:36 PM), so a text cell can never start a formula.
const tableOf = (header, rows, loc, amountCols) => {
  const flags = header.map((h) => amountCols.has(h));
  return (loc.bom ? BOM : '') + [rowOf(header, loc, flags), ...rows.map((r) => rowOf(header.map((h) => r[h] ?? ''), loc, flags))].join('\r\n') + '\r\n';
};

export const FINDINGS_COLUMNS = ['client_ref', 'period', 'package_grade', 'finding_no', 'rank_in_currency', 'finding_id', 'rule', 'sku', 'currency', 'amount', 'amount_minor', 'amount_kind', 'uncounted_amount', 'uncounted_amount_minor', 'uncounted_kind', 'claim_state', 'filing_state', 'reason_codes', 'rows_cited', 'rows_total', 'evidence_file', 'first_posted_date', 'last_posted_date', 'figure_rebuilt_from', 'formula', 'does_not_prove'];
export const FINDINGS_AMOUNT_COLUMNS = new Set(['amount', 'amount_minor', 'uncounted_amount', 'uncounted_amount_minor']);
export const TOTALS_AMOUNT_COLUMNS = new Set(['amount', 'amount_minor']);
export const TOTALS_COLUMNS = ['client_ref', 'period', 'package_grade', 'currency', 'bucket', 'finding_count', 'amount', 'amount_minor', 'additive_with', 'note'];

const moneyPair = (value, currency, loc) => {
  if (typeof value !== 'number' || !Number.isFinite(value) || !/^[A-Z]{3}$/.test(String(currency ?? ''))) return { amount: '', minor: '' };
  const m = toMinor(value, currency); return m == null ? { amount: '', minor: '', refused: true } : { amount: decimalOf(m, currency, loc.decimal), minor: String(m) };
};

/** meta: { clientRef, period, grade }. reproduction: { [findingId]: { status, fromSnapshot } } from the bundle's integrity result. */
export function accountingFindingsCsv(report, { book, generatedAt, meta, locale = 'plain', reproduction = [], detailCap } = {}) {
  const loc = LOCALES[locale] ?? LOCALES.plain;
  const view = exportView(report, book, { generatedAt });
  const findings = view.findings ?? []; const inCur = rankInCurrency(findings);
  const repOf = new Map((reproduction ?? []).map((r) => [r.rank, r]));
  const rows = findings.map((f, i) => {
    const rank = i + 1; const state = claimStateOf(f); const cur = String(f.currency ?? '').toUpperCase();
    const dupHeld = (f.holds ?? []).some((h) => h.dupLines || h.nearDupLines); // same rule as findings.csv: a figure held as possible repeats prints no amount
    const main = state === 'claimable' || state === 'needs_review' ? (dupHeld ? { amount: '', minor: '' } : moneyPair(f.money, cur, loc)) : { amount: '', minor: '' };
    const est = moneyPair(f.extraMoney, cur, loc);
    const refs = refsOf(f, book); const files = [...new Set(refs.map((r) => neutralFileName(r.source, r.file, r.fileName)))];
    const rep = repOf.get(rank);
    return {
      client_ref: meta.clientRef, period: meta.period, package_grade: meta.grade, finding_no: rank, rank_in_currency: inCur[i], finding_id: idToken(f.id, rank), rule: f.rule ?? '', sku: f.sku ? skuText(f.sku, rank) : '', currency: cur,
      amount: main.amount, amount_minor: main.minor, amount_kind: main.refused ? 'not_exact' : main.minor === '' ? 'none' : state === 'claimable' ? 'claimable' : 'needs_review',
      uncounted_amount: est.amount, uncounted_amount_minor: est.minor, uncounted_kind: est.refused ? 'not_exact' : est.minor === '' ? '' : state === 'estimate_only' ? 'estimate' : state === 'advisory' ? 'cost_observation' : 'listed_not_counted', claim_state: state, filing_state: filingStateOf(f) ?? '', reason_codes: reasonCodesOf(f).map((r) => r.code).join('; '),
      rows_cited: refs.length, rows_total: Number.isInteger(f.refsTotal) ? f.refsTotal : refs.length, evidence_file: rank <= (detailCap ?? Infinity) ? `evidence-${rank}.csv` : '',
      first_posted_date: f.firstDay ?? '', last_posted_date: f.lastDay ?? '',
      figure_rebuilt_from: !rep ? 'no money figure' : rep.fromSnapshot ? 'snapshot taken on the whole files (not re-checkable from this package)' : rep.status === 'exact' ? 'cited rows' : rep.status,
      formula: f.formula ?? '', does_not_prove: f.doesNotProve ?? '',
    };
  });
  return tableOf(FINDINGS_COLUMNS, rows, loc, FINDINGS_AMOUNT_COLUMNS);
}

const NOTE_PARTS = 'ready + held + past_window + no_route add up to claimable. needs_review and estimate are separate and are never added to it.';
const NOTE_OVERLAP = 'Findings can overlap (for example a step and a preview gap on the same SKU), so a sum can double count.';
export function accountingTotalsCsv(report, { book, generatedAt, meta, locale = 'plain' } = {}) {
  const loc = LOCALES[locale] ?? LOCALES.plain;
  const view = exportView(report, book, { generatedAt }); const t = resolveTotals(view);
  const rows = [];
  for (const cur of Object.keys(t.byCurrency).sort()) {
    const b = t.byCurrency[cur]; const fl = b.filing ?? {};
    // Fail closed (NS): an unavailable bucket keeps amount and amount_minor empty and says so in the note, never a 0.
    const add = (bucket, v, additive, note = '') => rows.push({ client_ref: meta.clientRef, period: meta.period, package_grade: meta.grade, currency: cur, bucket, finding_count: v?.count ?? 0, amount: isUnsafeBucket(v) ? '' : decimalOf(v?.minor ?? 0, cur, loc.decimal), amount_minor: isUnsafeBucket(v) ? '' : String(v?.minor ?? 0), additive_with: additive, note: (isUnsafeBucket(v) ? UNSAFE_TOTAL_TEXT + '. ' : '') + note });
    add('claimable', b.claimable, 'parts', NOTE_PARTS + ' ' + NOTE_OVERLAP);
    add('claimable_ready', fl.ready, 'parts'); add('claimable_held', fl.held, 'parts'); add('claimable_past_window', fl.pastWindow, 'parts'); add('claimable_no_route_stated', fl.noRoute, 'parts');
    add('needs_review', b.needsReview, 'none', 'Not claimed. Never added to claimable.');
    add('estimate', b.estimate, 'none', 'An estimate. Never added to any other bucket.');
  }
  // Money held out of every total because its currency could not be read is named here, with no figure:
  // a row that says it exists, never a zero that reads as if there were none.
  if (t.heldNoCurrency?.count > 0) rows.push({ client_ref: meta.clientRef, period: meta.period, package_grade: meta.grade, currency: '(unreadable)', bucket: 'held_no_currency', finding_count: t.heldNoCurrency.count, amount: '', amount_minor: '', additive_with: 'none', note: t.heldNoCurrency.text });
  return tableOf(TOTALS_COLUMNS, rows, loc, TOTALS_AMOUNT_COLUMNS);
}
export { formatMinor, fromMinor };
