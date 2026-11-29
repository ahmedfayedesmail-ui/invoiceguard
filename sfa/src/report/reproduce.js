// Reproducibility of a finding's money from the rows it cites (2.9 + workstream D, requirement 5).
// A finding is `exact` when its money follows from the cells of its cited lines plus the scalar
// inputs the finding itself declares (an earlier per-unit fee, an earlier rate, a row count).
// When money also depends on rows the finding does not cite (fee reversals, the FBA base of a
// surcharge, a previous segment's median), that is reported as `needs_uncited_rows` with the
// reason, never smoothed over. A figure that matches neither is `mismatch`, and the bundle
// refuses to be built while a claimable finding is in that state.
import { lineAt, numOrNull, refsOf } from './sources.js';
import { toMinor } from './money.js';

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
/** Does the file show a refund/reversal on the same order item? Those lines are netted by the
 *  engine and are not in the finding's refs, which is exactly why money can be lower than the
 *  cited rows add up to. */
function reversalsFor(book, rows) {
  const first = rows.find((r) => r.line?.ok && r.line.tabular);
  if (!first) return { count: 0, minor: null };
  const h = first.line.header ?? [];
  const itemIdx = h.findIndex((x) => x === 'order-item-code');
  const typeIdx = h.findIndex((x) => x === 'transaction-type');
  const amtIdx = h.findIndex((x) => x === 'amount');
  if (itemIdx < 0 || typeIdx < 0) return { count: 0, minor: null };
  const items = new Set(rows.filter((r) => r.line?.ok && r.line.tabular).map((r) => r.line.cells[itemIdx]).filter(Boolean));
  if (!items.size) return { count: 0, minor: null };
  let n = 0; let sum = 0; let readable = amtIdx >= 0;
  // Reversal lines can sit in a file the finding does not cite, so scan every settlement file held.
  const files = book
    ? book.entries.filter((e) => e.source === 'settlement').map((e) => e.index)
    : [...new Set(rows.map((r) => (r.ref.source === 'settlement' ? r.ref.file : -1)).filter((x) => x >= 0))];
  for (const f of files) {
    const src = book?.resolve('settlement', f);
    if (!src) continue;
    src.lines.forEach((raw, i) => {
      if (i === 0) return;
      const cells = raw.split('\t');
      if (!/refund|reversal/i.test(cells[typeIdx] ?? '')) return;
      if (!items.has(cells[itemIdx])) return;
      n++;
      const amt = amtIdx >= 0 ? numOrNull(cells[amtIdx]) : null;
      if (amt == null) readable = false; else sum += amt;
    });
  }
  return { count: n, minor: readable ? Math.round(sum * 100) : null };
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
      if (noQty) return result('needs_uncited_rows', money, Math.round(gross * 100) / 100, { missing: [`${noQty} cited line(s) have no quantity on the line, so quantity came from another line`], note: 'The per-unit fee on those lines is computed with a quantity that lives on a line the finding does not cite.' });
      const rec = Math.round(gross * 100) / 100;
      if (Math.abs(rec - money) <= TOL) return result('exact', money, rec, { note: `${n} cited line(s) x the earlier level ${baseline} reproduce the figure.` });
      let qSum = 0; for (const r of rows) { const q = qtyOf(r); if (q) qSum += q; }
      if (qSum > 0) {
        const implied = Math.round(((gross - money) / qSum + baseline) * 1e6) / 1e6;
        if (Math.abs(implied - baseline) <= 5e-5) return result('inputs_rounded', money, rec, { note: `The figure follows from the cited rows with the earlier level at ${implied}, which is ${baseline} rounded to the precision the finding states.` });
      }
      const rev = reversalsFor(book, rows);
      if (finding.grossMoney != null && Math.abs(rec - finding.grossMoney) <= TOL) return result('needs_uncited_rows', money, rec, { missing: [`${rev.count} fee reversal line(s) are netted off and not cited`], note: `The cited rows add up to ${rec.toFixed(2)}, and the finding states ${finding.grossMoney.toFixed(2)} before fee reversals. The reversal lines are not cited.` });
      // A reversal explains a gap only when the reversal lines add up to it. A gap no reversal covers
      // is a mismatch, and a mismatch on a claimable finding is fatal (safety S-12).
      if (rev.count) {
        const gapMinor = Math.round((rec - money) * 100);
        if (rev.minor != null && Math.abs(gapMinor - rev.minor) <= 1) return result('needs_uncited_rows', money, rec, { missing: [`${rev.count} fee reversal line(s) are netted off and not cited`], note: `The cited rows add up to ${rec.toFixed(2)}; the difference of ${(gapMinor / 100).toFixed(2)} is exactly the ${rev.count} refund/reversal line(s) on the same order items, which the finding does not cite.` });
        return result('mismatch', money, rec, { note: `The cited rows add up to ${rec.toFixed(2)} but the finding states ${money.toFixed(2)}. The ${rev.count} reversal line(s) on the same order items add to ${rev.minor == null ? 'an unreadable figure' : (rev.minor / 100).toFixed(2)}, which does not account for the gap.` });
      }
      return result('mismatch', money, rec, { note: `The cited rows add up to ${rec.toFixed(2)} but the finding states ${money.toFixed(2)}, and nothing in the file explains the gap.` });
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
      let rec = 0;
      for (const g of groups.values()) rec += g.comm - g.price * rate / 100;
      rec = Math.round(rec * 100) / 100;
      if (Math.abs(rec - (finding.money ?? finding.extraMoney)) <= TOL) return result('exact', (finding.money ?? finding.extraMoney), rec, { note: `${groups.size} order line(s) x the earlier rate ${rate}% reproduce the figure.` });
      let priceSum = 0, commSum = 0;
      for (const g of groups.values()) { priceSum += g.price; commSum += g.comm; }
      if (priceSum > 0) {
        const implied = (commSum - (finding.money ?? finding.extraMoney)) / priceSum * 100;
        if (Math.abs(implied - rate) <= 0.005) return result('inputs_rounded', (finding.money ?? finding.extraMoney), rec, { note: `The figure follows from the cited rows with the earlier rate at ${Math.round(implied * 1e4) / 1e4}%, which is ${rate}% rounded to the precision the finding states.` });
      }
      return result('mismatch', (finding.money ?? finding.extraMoney), rec, { note: `The cited rows add up to ${rec.toFixed(2)} but the finding states ${Number(finding.money ?? finding.extraMoney).toFixed(2)}.` });
    }
    case 'D7': {
      let sum = 0;
      for (const r of rows) { const a = amountOf(r); if (a == null) return { ...base, status: 'unreadable', missing: ['a cited line has no readable amount'], note: 'A cited line has no amount.' }; sum += a; }
      const net = Math.round(sum * 100) / 100;
      const rec = net < 0 ? -net : null;
      const declared = finding.netAmount != null ? finding.netAmount : finding.money;
      if (finding.netAmount != null && Math.abs(net - finding.netAmount) > TOL) return result('mismatch', finding.netAmount, net, { note: `The cited lines add to ${net.toFixed(2)} but the finding states ${finding.netAmount.toFixed(2)}.` });
      if (finding.money != null && rec != null && Math.abs(rec - finding.money) <= TOL) return result('exact', finding.money, rec, { note: `${rows.length} cited line(s) sum to ${net.toFixed(2)}.` });
      if (finding.money == null) return result('exact', declared, net, { note: `${rows.length} cited line(s) sum to ${net.toFixed(2)}; no money figure is claimed from it.` });
      return result('mismatch', finding.money, rec, { note: `The cited lines sum to ${net.toFixed(2)}.` });
    }
    case 'D8': {
      const first = rows[0]; const amt = amountOf(first);
      if (amt == null) return { ...base, status: 'unreadable', missing: ['the cited line has no readable amount'], note: 'The cited line has no amount.' };
      const count = Number.isInteger(finding.refsTotal) ? finding.refsTotal : rows.length;
      if (finding.money == null) return result('exact', null, null, { note: 'The repeated line is not a charge, so there is no figure to reproduce.' });
      const rec = Math.round((-amt * (count - 1)) * 100) / 100;
      if (Math.abs(rec - finding.money) <= TOL) return result('exact', finding.money, rec, { note: `${count} identical lines: one charge plus ${count - 1} repeats reproduce the figure.` });
      return result('mismatch', finding.money, rec, { note: `The cited lines give ${rec.toFixed(2)} but the finding states ${finding.money.toFixed(2)}.` });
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
  const cur = String(finding?.currency ?? '').toUpperCase();
  const m = typeof finding?.money === 'number' ? toMinor(finding.money, cur) : null;
  const x = typeof finding?.extraMoney === 'number' ? toMinor(finding.extraMoney, cur) : null;
  return { moneyMinor: m, extraMoneyMinor: x };
}
