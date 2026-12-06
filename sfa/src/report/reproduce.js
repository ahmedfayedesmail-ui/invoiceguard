// Reproducibility of a finding's money from the rows it cites (2.9 + workstream D, requirement 5).
// A finding is `exact` when its money follows from the cells of its cited lines plus the scalar
// inputs the finding itself declares (an earlier per-unit fee, an earlier rate, a row count).
// When money also depends on rows the finding does not cite (fee reversals, the FBA base of a
// surcharge, a previous segment's median), that is reported as `needs_uncited_rows` with the
// reason, never smoothed over. A figure that matches neither is `mismatch`, and the bundle
// refuses to be built while a claimable finding is in that state.
import { nounFor } from './text.js';
import { lineAt, numOrNull, refsOf } from './sources.js';
import { toMinor, sumText } from './money.js';
import { figureFor } from './figure.js';
import { claimStateOf } from './state.js';

const TOL = 0.011; // one cent plus float noise: engine money is rounded to 2 decimals

function rowsOf(book, refs) {
  return refs.map((r) => ({ ref: r, line: lineAt(book, r) }));
}
function settlementRows(book, refs) {
  const files = [...new Set(refs.filter((r) => r.source === 'settlement').map((r) => r.file))];
  const out = [];
  for (const f of files) { const src = book?.resolve('settlement', f); if (src) src.lines.forEach((raw, i) => out.push({ file: f, line: i + 1, raw })); }
  return out;
}
/** The reversal lines the engine netted off a D1/D4 figure. The engine states them (reversalRows, reversalRowsTotal,
 *  reversalNetted, reversalAmount); this export never searches the file for them. */
function reversalsFor(finding) {
  const count = Number.isInteger(finding?.reversalRowsTotal) ? finding.reversalRowsTotal : (finding?.reversalRows?.length ?? 0);
  const netted = typeof finding?.reversalNetted === 'number' ? Math.round(finding.reversalNetted * 100) : null;
  return { count, minor: netted };
}

export function reproduceFinding(finding, { book, refs } = {}) {
  const list = refs ?? refsOf(finding, book);
  const rows = rowsOf(book, list);
  const bad = rows.filter((r) => !r.line?.ok);
  const base = { rule: finding?.rule ?? null, declared: null, recomputed: null, checked: rows.length - bad.length, missing: [], note: '' };
  if (bad.length) return { ...base, status: 'unreadable', missing: bad.map((r) => r.line?.reason ?? 'row not found'), note: 'The export could not read every cited line.' };
  if (finding?.money == null && finding?.extraMoney == null) return { ...base, status: 'no_money', note: 'This finding carries no money figure, so there is nothing to reproduce.' };

  const map = (r) => Object.fromEntries((r.line.header ?? []).map((h, i) => [h, r.line.cells[i] ?? '']));
  const amountOf = (r) => numOrNull(map(r).amount ?? r.line.cells[0]);
  const qtyOf = (r) => numOrNull(map(r)['quantity-purchased']);

  const result = (status, declared, recomputed, extra = {}) => ({
    ...base, status, declared, recomputed,
    delta: recomputed == null || declared == null ? null : Math.round((recomputed - declared) * 100) / 100,
    ...extra,
  });

  switch (finding.rule) {
    case 'D1': case 'D4': {
      const baseline = numOrNull(finding.baselinePerUnit);
      if (baseline == null) return { ...base, status: 'needs_uncited_rows', missing: ['the earlier per-unit fee is not a number in the finding'], note: 'Money cannot be rebuilt without the earlier level.' };
      let gross = 0, n = 0, noQty = 0;
      for (const r of rows) {
        const amt = amountOf(r); const q = qtyOf(r);
        if (amt == null) { return { ...base, status: 'unreadable', missing: ['a cited line has no readable amount'], note: 'A cited line has no amount.' }; }
        if (!q) { noQty++; continue; }
        const unit = -amt / q;
        gross += q * (unit - baseline);
        n++;
      }
      const money = finding.money ?? finding.extraMoney;
      if (noQty) return result('needs_uncited_rows', money, Math.round(gross * 100) / 100, { missing: [`${noQty} cited ${nounFor(noQty, 'line')} have no quantity on the line, so quantity came from another line`], note: 'The per-unit fee on those lines is computed with a quantity that lives on a line the finding does not cite.' });
      const rec = Math.round(gross * 100) / 100;
      if (Math.abs(rec - money) <= TOL) return result('exact', money, rec, { note: `${n} cited ${nounFor(n, 'line')} x the earlier level ${baseline} reproduce the figure.` });
      let qSum = 0; for (const r of rows) { const q = qtyOf(r); if (q) qSum += q; }
      if (qSum > 0) {
        const implied = Math.round(((gross - money) / qSum + baseline) * 1e6) / 1e6;
        if (Math.abs(implied - baseline) <= 5e-5) return result('inputs_rounded', money, rec, { note: `The figure follows from the cited rows with the earlier level at ${implied}, which is ${baseline} rounded to the precision the finding states.` });
      }
      const rev = reversalsFor(finding);
      if (finding.grossMoney != null && Math.abs(rec - finding.grossMoney) <= TOL) return result('needs_uncited_rows', money, rec, { missing: [`${rev.count} fee reversal ${nounFor(rev.count, 'line')} are netted off and not cited`], note: `The cited rows add up to ${sumText(rec, finding.currency)}, and the finding states ${sumText(finding.grossMoney, finding.currency)} before fee reversals. The reversal lines are not cited.` });
      // A reversal explains a gap only when the reversal lines add up to it. A gap no reversal covers
      // is a mismatch, and a mismatch on a claimable finding is fatal (safety S-12).
      if (rev.count) {
        const gapMinor = Math.round((rec - money) * 100);
        if (rev.minor != null && Math.abs(gapMinor - rev.minor) <= 1) return result('needs_uncited_rows', money, rec, { missing: [`${rev.count} fee reversal ${nounFor(rev.count, 'line')} are netted off and not cited`], note: `The cited rows add up to ${sumText(rec, finding.currency)}; the difference of ${sumText(gapMinor / 100, finding.currency)} is exactly the ${rev.count} refund/reversal ${nounFor(rev.count, 'line')} on the same order items, which the finding does not cite.` });
        return result('mismatch', money, rec, { note: `The cited rows add up to ${sumText(rec, finding.currency)} but the finding states ${sumText(money, finding.currency)}. The ${rev.count} reversal ${nounFor(rev.count, 'line')} on the same order items add to ${rev.minor == null ? 'an unreadable figure' : sumText(rev.minor / 100, finding.currency)}, which does not account for the gap.` });
      }
      return result('mismatch', money, rec, { note: `The cited rows add up to ${sumText(rec, finding.currency)} but the finding states ${sumText(money, finding.currency)}, and nothing in the file explains the gap.` });
    }
    case 'D5': {
      const rate = numOrNull(finding.baselineRatePct);
      if (rate == null) return { ...base, status: 'needs_uncited_rows', missing: ['the earlier rate is not a number in the finding'], note: 'Money cannot be rebuilt without the earlier rate.' };
      const groups = new Map();
      for (const r of rows) {
        const m = map(r); const key = `${m['order-id'] ?? ''}|${m['order-item-code'] ?? ''}`;
        if (!groups.has(key)) groups.set(key, { price: 0, comm: 0 });
        const g = groups.get(key); const amt = numOrNull(m.amount); const desc = String(m['amount-description'] ?? '');
        if (desc === 'Principal' && amt > 0) g.price += amt;
        if (desc === 'Commission' && amt < 0) g.comm += -amt;
      }
      // Mirror the finding's formula: the counterfactual baseline commission is rounded per line to cents, as the
      // charge would have been (1e-9 absorbs float representation error at the half-cent boundary).
      let rec = 0;
      for (const g of groups.values()) rec += g.comm - Math.round((g.price * rate / 100 + 1e-9) * 100) / 100;
      rec = Math.round(rec * 100) / 100;
      if (Math.abs(rec - (finding.money ?? finding.extraMoney)) <= TOL) return result('exact', (finding.money ?? finding.extraMoney), rec, { note: `${groups.size} order ${nounFor(groups.size, 'line')} x the earlier rate ${rate}% rounded to cents per line reproduce the figure.` });
      let priceSum = 0, commSum = 0;
      for (const g of groups.values()) { priceSum += g.price; commSum += g.comm; }
      if (priceSum > 0) {
        const implied = (commSum - (finding.money ?? finding.extraMoney)) / priceSum * 100;
        if (Math.abs(implied - rate) <= 0.005) return result('inputs_rounded', (finding.money ?? finding.extraMoney), rec, { note: `The figure follows from the cited rows with the earlier rate at ${Math.round(implied * 1e4) / 1e4}%, which is ${rate}% rounded to the precision the finding states.` });
      }
      return result('mismatch', (finding.money ?? finding.extraMoney), rec, { note: `The cited rows add up to ${sumText(rec, finding.currency)} but the finding states ${sumText(Number(finding.money ?? finding.extraMoney), finding.currency)}.` });
    }
    case 'D7': {
      let sum = 0;
      for (const r of rows) { const a = amountOf(r); if (a == null) return { ...base, status: 'unreadable', missing: ['a cited line has no readable amount'], note: 'A cited line has no amount.' }; sum += a; }
      const net = Math.round(sum * 100) / 100;
      const rec = net < 0 ? -net : null;
      const declared = finding.netAmount != null ? finding.netAmount : finding.money;
      if (finding.netAmount != null && Math.abs(net - finding.netAmount) > TOL) return result('mismatch', finding.netAmount, net, { note: `The cited lines add to ${sumText(net, finding.currency)} but the finding states ${sumText(finding.netAmount, finding.currency)}.` });
      if (finding.money != null && rec != null && Math.abs(rec - finding.money) <= TOL) return result('exact', finding.money, rec, { note: `${rows.length} cited ${nounFor(rows.length, 'line')} sum to ${sumText(net, finding.currency)}.` });
      if (finding.money == null) return result('exact', declared, net, { note: `${rows.length} cited ${nounFor(rows.length, 'line')} sum to ${sumText(net, finding.currency)}; no money figure is claimed from it.` });
      return result('mismatch', finding.money, rec, { note: `The cited lines sum to ${sumText(net, finding.currency)}.` });
    }
    case 'D8': {
      const first = rows[0]; const amt = amountOf(first);
      if (amt == null) return { ...base, status: 'unreadable', missing: ['the cited line has no readable amount'], note: 'The cited line has no amount.' };
      const count = Number.isInteger(finding.refsTotal) ? finding.refsTotal : rows.length;
      if (finding.netAmount != null) {
        const net = Math.round(amt * (count - 1) * 100) / 100;
        if (Math.abs(net - finding.netAmount) <= TOL) return result('exact', finding.netAmount, net, { note: `${count} identical lines: one line plus ${count - 1} repeats reproduce the signed figure.` });
        return result('mismatch', finding.netAmount, net, { note: `The cited lines give ${sumText(net, finding.currency)} but the finding states ${sumText(finding.netAmount, finding.currency)}.` });
      }
      if (finding.money == null) return result('exact', null, null, { note: 'The repeated line is not a charge, so there is no figure to reproduce.' });
      const rec = Math.round((-amt * (count - 1)) * 100) / 100;
      if (Math.abs(rec - finding.money) <= TOL) return result('exact', finding.money, rec, { note: `${count} identical lines: one charge plus ${count - 1} repeats reproduce the figure.` });
      return result('mismatch', finding.money, rec, { note: `The cited lines give ${sumText(rec, finding.currency)} but the finding states ${sumText(finding.money, finding.currency)}.` });
    }
    case 'D2':
      return { ...base, status: 'needs_uncited_rows', declared: finding.extraMoney ?? null, recomputed: null, missing: ['the earlier level of every item in the pattern is not cited'], note: 'The pattern figure needs the earlier level of every item it groups, and only the post-change lines are cited.' };
    case 'D6':
      return { ...base, status: 'needs_uncited_rows', declared: finding.money ?? null, recomputed: null, missing: ['the FBA fee lines the surcharge percentage is applied to are not cited'], note: 'The surcharge figure needs the FBA fee lines of the same order item, which the finding does not cite.' };
    case 'D9':
      return { ...base, status: 'estimate', declared: finding.extraMoney ?? null, recomputed: null, missing: ['the estimate comes from a tier table and your measurements, not from a charge in the file'], note: 'An estimate has no charge in the file to reproduce; it is never counted as claimable.' };
    case 'D3':
      return { ...base, status: 'no_money', note: 'This check compares values and computes no money figure.' };
    default:
      return { ...base, status: 'not_checked', note: `No reproducibility rule is defined for ${finding.rule ?? 'this finding type'}.` };
  }
}

export function reproducibilityMinor(finding) {
  // A refused figure is never written as a number (parent's item 5 list, round trip): report.json is a surface a person reads, and a
  // valid-looking moneyMinor beside a figure the report refuses is a confident wrong answer. The raw fields stay, so re-deriving the
  // totals from the exported findings refuses again.
  const decided = figureFor(finding, claimStateOf(finding));
  if (decided.status === 'refused') return { moneyMinor: null, extraMoneyMinor: null };
  // No stated currency means no exponent, so there is no honest minor number: the figure is in no total and says so.
  if (decided.status === 'ok' && decided.currency == null) return { moneyMinor: null, extraMoneyMinor: null };
  const cur = String(finding?.currency ?? '').toUpperCase();
  const m = typeof finding?.money === 'number' ? toMinor(finding.money, cur) : null;
  const x = typeof finding?.extraMoney === 'number' ? toMinor(finding.extraMoney, cur) : null;
  return { moneyMinor: m, extraMoneyMinor: x };
}
