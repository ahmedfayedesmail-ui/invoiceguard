// Reconciliation of one settlement against the invoices it should cover, and against the fees those
// invoices said would be charged. Every difference is its own record with its own explanation: the
// total is a sum of explained parts, never a number on its own.
//
// Conventions (README.md lists them for the owner to confirm):
//   - Amounts on settlement lines are signed the way the report writes them: money in is positive,
//     money out (a refund, a fee) is negative.
//   - An invoice says what the buyer owes (totalMinor), what has been refunded (refundedMinor, a
//     positive magnitude) and which fees were expected (fees: positive magnitudes by type).
//   - A line belongs to an invoice by its invoice id, or by an order id that matches exactly one
//     invoice. A line that matches neither is reported, not guessed into an invoice.
//   - A difference is only reported when it is not zero. Nothing is written off as rounding: one minor
//     unit of difference is a difference.
//   - The deposit is checked against the sum of the lines. When they disagree, the difference is its own
//     finding, because a report that does not add up to the money received is not evidence of anything.

import { normaliseCurrency, formatMinor, MoneyError } from './money.js';
import { createFinding, integrityIssue } from './findings.js';

export const RULES = {
  principal: { id: 'FIN-REC-01', version: '1', source: 'sfa/process/finance/README.md' },
  fee: { id: 'FIN-REC-02', version: '1', source: 'sfa/process/finance/README.md' },
  refund: { id: 'FIN-REC-03', version: '1', source: 'sfa/process/finance/README.md' },
  deposit: { id: 'FIN-REC-04', version: '1', source: 'sfa/process/finance/README.md' },
  missing: { id: 'FIN-REC-05', version: '1', source: 'sfa/process/finance/README.md' },
  adjustment: { id: 'FIN-REC-06', version: '1', source: 'sfa/process/finance/README.md' },
};

const KINDS = new Set(['order', 'refund', 'fee', 'adjustment']);

// One plain sentence and one plain next step per difference code, in one place. A page showing a
// difference reads this instead of inventing wording, and reconcileSettlement refuses to emit a code
// that is not here or a finding whose wording has drifted from it. `titles` lists every sentence the
// code can produce, because the same code reads differently depending on which way the money went.
const ORPHAN_TITLE = 'A settlement line does not belong to any invoice in this set.';
const ORPHAN_ACTION = 'Find the order this line belongs to and add its invoice, or exclude the line if it belongs to another seller account.';
const PAYS_MORE = 'The settlement pays more than the invoice says.';
const PAYS_LESS = 'The settlement pays less than the invoice says.';
const PAYS_ACTION = 'Compare the order total with the invoice and the settlement, then ask the marketplace about the missing or extra money.';
const FEE_LOWER = 'A fee in the settlement is lower than the invoice said.';
const FEE_HIGHER = 'A fee in the settlement is higher than the invoice said.';
const FEE_ACTION = 'Compare this fee with the fee shown in Seller Central for the same order, then ask the marketplace to correct it if it is wrong.';

export const DIFFERENCE_CODES = Object.freeze({
  LINE_WITHOUT_INVOICE: { scope: 'orphan', titles: [ORPHAN_TITLE], action: ORPHAN_ACTION },
  FEE_WITHOUT_INVOICE: { scope: 'orphan', titles: [ORPHAN_TITLE], action: ORPHAN_ACTION },
  REFUND_WITHOUT_INVOICE: { scope: 'orphan', titles: [ORPHAN_TITLE], action: ORPHAN_ACTION },
  INVOICE_NOT_IN_SETTLEMENT: { scope: 'invoice', titles: ['An invoice is missing from this settlement.'], action: 'Check whether the order was settled in another period, or whether the settlement file is incomplete.' },
  PRINCIPAL_DIFFERS: { scope: 'invoice', titles: [PAYS_MORE, PAYS_LESS], action: PAYS_ACTION },
  REFUND_DIFFERS: { scope: 'invoice', titles: [PAYS_MORE, PAYS_LESS], action: PAYS_ACTION },
  FEE_NOT_ON_INVOICE: { scope: 'invoice', titles: [FEE_LOWER, FEE_HIGHER], action: FEE_ACTION },
  FEE_MISSING_FROM_SETTLEMENT: { scope: 'invoice', titles: [FEE_LOWER, FEE_HIGHER], action: FEE_ACTION },
  FEE_DIFFERS: { scope: 'invoice', titles: [FEE_LOWER, FEE_HIGHER], action: FEE_ACTION },
  ADJUSTMENT_LINE: { scope: 'invoice', titles: ['The settlement carries an adjustment that no invoice explains.'], action: 'Check the adjustment in Seller Central and record what it was for, or ask the marketplace to explain it.' },
  DEPOSIT_DIFFERS: { scope: 'settlement', titles: ['The settlement lines do not add up to the money paid into the bank.'], action: 'Re-download the settlement for this period and check it is complete, then ask the marketplace about the gap before using any figure from it.' },
});

function lineRecord(raw, index) {
  const kind = String(raw?.kind ?? '').trim();
  if (!KINDS.has(kind)) throw new MoneyError('LINE_KIND_UNKNOWN', 'Settlement line ' + (raw?.line ?? index + 1) + ' is of kind "' + kind + '", which is not one of ' + [...KINDS].join(', ') + '.');
  if (!Number.isSafeInteger(raw?.amountMinor)) throw new MoneyError('LINE_AMOUNT_UNREADABLE', 'Settlement line ' + (raw?.line ?? index + 1) + ' does not carry a whole number of minor units.');
  return {
    line: Number.isInteger(raw?.line) ? raw.line : index + 1,
    kind,
    invoiceId: raw?.invoiceId ? String(raw.invoiceId) : null,
    orderId: raw?.orderId ? String(raw.orderId) : null,
    amountMinor: raw.amountMinor,
    feeType: raw?.feeType ? String(raw.feeType) : null,
    description: raw?.description ? String(raw.description) : '',
    file: raw?.file ? String(raw.file) : 'settlement',
    excerpt: raw?.excerpt ? String(raw.excerpt) : null,
  };
}

const lineRow = (l) => ({ file: l.file, line: l.line, excerpt: l.excerpt ?? [l.kind, l.orderId ?? l.invoiceId ?? 'no order', l.description || l.feeType || '', formatMinor(l.amountMinor, 'XXX').replace('XXX', '')].join(' | ') });
const invoiceRow = (inv, currency) => ({ file: 'invoices', line: inv.row ?? 0, excerpt: [inv.id, inv.orderId ? 'order ' + inv.orderId : 'no order', formatMinor(inv.totalMinor, currency) + ' ' + currency].join(' | ') });

function invoiceRecord(raw, index, currency) {
  const id = String(raw?.id ?? '').trim();
  if (!id) throw new MoneyError('INVOICE_NO_ID', 'Invoice row ' + (index + 1) + ' has no id.');
  const invCurrency = normaliseCurrency(raw?.currency ?? currency);
  if (!Number.isSafeInteger(raw?.totalMinor)) throw new MoneyError('INVOICE_AMOUNT_UNREADABLE', 'Invoice ' + id + ' does not carry a whole number of minor units.');
  const fees = (raw?.fees ?? []).map((f) => {
    if (!f?.type) throw new MoneyError('FEE_TYPE_MISSING', 'Invoice ' + id + ' has a fee with no type.');
    if (!Number.isSafeInteger(f?.amountMinor) || f.amountMinor < 0) throw new MoneyError('FEE_AMOUNT_UNREADABLE', 'Invoice ' + id + ' has a fee of type ' + f.type + ' that is not a whole number of minor units.');
    return { type: String(f.type), amountMinor: f.amountMinor };
  });
  const refunded = raw?.refundedMinor ?? 0;
  if (!Number.isSafeInteger(refunded) || refunded < 0) throw new MoneyError('REFUND_AMOUNT_UNREADABLE', 'Invoice ' + id + ' has a refunded amount that is not a whole number of minor units.');
  return { id, orderId: raw?.orderId ? String(raw.orderId) : null, currency: invCurrency, totalMinor: raw.totalMinor, refundedMinor: refunded, fees, row: index + 1 };
}

/**
 * reconcileSettlement({ settlement, invoices }) -> { status, matched, differences, findings, problems, totals }
 * Pure: same input, same output.
 */
export function reconcileSettlement({ settlement = {}, invoices = [] } = {}) {
  const findings = [];
  const differences = [];
  const problems = [];
  const currency = normaliseCurrency(settlement.currency);
  const settlementId = String(settlement.id ?? 'settlement');
  const settlementFile = settlement.file ? String(settlement.file) : settlementId;

  const lines = [];
  (settlement.lines ?? []).forEach((raw, i) => {
    try { lines.push(lineRecord({ file: settlementFile, ...raw }, i)); }
    catch (e) { problems.push(integrityIssue({ code: e.code ?? 'LINE_UNREADABLE', severity: 'warning', message: 'One line of the settlement could not be read and is left out of the totals: ' + e.message, ids: [settlementId], handling: 'flagged_and_excluded' })); }
  });

  const invs = [];
  for (const [i, raw] of invoices.entries()) {
    try {
      const inv = invoiceRecord(raw, i, currency);
      if (inv.currency !== currency) {
        problems.push(integrityIssue({ code: 'INVOICE_CURRENCY_DIFFERS', severity: 'warning', message: 'Invoice ' + inv.id + ' is in ' + inv.currency + ' and the settlement is in ' + currency + ', so it is left out rather than converted at a rate we do not have.', ids: [inv.id], handling: 'flagged_and_excluded' }));
        continue;
      }
      invs.push(inv);
    } catch (e) {
      problems.push(integrityIssue({ code: e.code ?? 'INVOICE_UNREADABLE', severity: 'warning', message: 'One invoice could not be read and is left out of the totals: ' + e.message, ids: [], handling: 'flagged_and_excluded' }));
    }
  }

  // Link every line to an invoice: by invoice id, or by an order id that matches exactly one invoice.
  const byId = new Map(invs.map((inv) => [inv.id, inv]));
  const byOrder = new Map();
  for (const inv of invs) if (inv.orderId) byOrder.set(inv.orderId, [...(byOrder.get(inv.orderId) ?? []), inv]);
  const linked = new Map(invs.map((inv) => [inv.id, []]));
  const orphans = [];
  const accountFees = [];
  for (const l of lines) {
    let inv = l.invoiceId ? byId.get(l.invoiceId) : null;
    if (!inv && !l.invoiceId && l.orderId) {
      const candidates = byOrder.get(l.orderId) ?? [];
      if (candidates.length === 1) inv = candidates[0];
      else if (candidates.length > 1) {
        problems.push(integrityIssue({ code: 'ORDER_MATCHES_SEVERAL_INVOICES', severity: 'warning', message: 'Settlement row ' + l.line + ' names an order that has more than one invoice, so it is not counted against any of them.', ids: [l.orderId], handling: 'flagged_and_excluded' }));
      }
    }
    if (!inv) {
      // A fee of the account itself (subscription, storage, advertising) legitimately has no order and no
      // invoice. It is not an orphan: it is a cost of the account, counted apart from the orders.
      if (l.kind === 'fee' && !l.invoiceId && !l.orderId) { accountFees.push(l); continue; }
      orphans.push(l); continue;
    }
    linked.get(inv.id).push(l);
  }

  const totals = { currency, lineSumMinor: 0, invoiceLinesMinor: 0, accountFeesMinor: 0, orphanLinesMinor: 0, invoicesTotalMinor: 0, expectedNetMinor: 0, actualNetMinor: 0, differenceMinor: 0, depositMinor: settlement.depositMinor ?? null, depositDifferenceMinor: null };
  let invoiceActual = 0;
  totals.lineSumMinor = lines.reduce((a, l) => a + l.amountMinor, 0);
  totals.accountFeesMinor = accountFees.reduce((a, l) => a + l.amountMinor, 0);
  totals.orphanLinesMinor = orphans.reduce((a, l) => a + l.amountMinor, 0);
  totals.invoiceLinesMinor = totals.lineSumMinor - totals.accountFeesMinor - totals.orphanLinesMinor;
  if (totals.invoiceLinesMinor + totals.accountFeesMinor + totals.orphanLinesMinor !== totals.lineSumMinor) {
    throw new MoneyError('RECONCILIATION_LINES_DO_NOT_ADD_UP', 'The settlement lines were split into groups that do not add back to the total.');
  }

  // Every difference is also a finding, and the summary points at it by id: one authoritative
  // description of the problem, never two. A code with no plain wording in DIFFERENCE_CODES, or a
  // finding whose wording drifted from it, is refused rather than shown to a seller.
  const add = (d) => {
    const known = DIFFERENCE_CODES[d.code];
    if (!known) throw new MoneyError('DIFFERENCE_CODE_NO_ACTION', 'The difference "' + d.code + '" has no plain wording written for it, so it cannot be shown to a seller.');
    if (known.scope !== d.scope) throw new MoneyError('DIFFERENCE_CODE_DRIFT', 'The difference "' + d.code + '" is written for scope ' + known.scope + ' and was produced as ' + d.scope + '.');
    if (known.action !== d.finding.action || !known.titles.includes(d.finding.title)) {
      throw new MoneyError('DIFFERENCE_CODE_DRIFT', 'The wording for "' + d.code + '" in DIFFERENCE_CODES does not match the finding it produced.');
    }
    const { finding, ...summary } = d;
    summary.findingId = finding.id;
    differences.push(summary); findings.push(finding);
  };

  for (const l of orphans) {
    const row = lineRow(l);
    add({
      code: l.kind === 'fee' ? 'FEE_WITHOUT_INVOICE' : l.kind === 'refund' ? 'REFUND_WITHOUT_INVOICE' : 'LINE_WITHOUT_INVOICE', scope: 'orphan',
      invoiceId: null, differenceMinor: l.amountMinor, currency,
      finding: createFinding({
        rule: RULES.missing, kind: 'settlement_line_without_invoice',
        title: 'A settlement line does not belong to any invoice in this set.',
        action: 'Find the order this line belongs to and add its invoice, or exclude the line if it belongs to another seller account.',
        status: 'needs_review', currency, amountMinor: l.amountMinor, direction: l.amountMinor >= 0 ? 'owed_to_seller' : 'owed_by_seller', basis: 'observed',
        objects: l.orderId ? [{ type: 'order', id: l.orderId }] : [{ type: 'settlement', id: settlementId }],
        events: [{ eventId: settlementId + ':' + l.line, type: 'settlement_line', time: settlement.periodEnd ?? '', objectIds: l.orderId ? [l.orderId] : [settlementId], amountMinor: l.amountMinor }],
        rows: [row],
        calculation: 'line ' + l.line + ' ' + formatMinor(l.amountMinor, currency) + ' ' + currency + ' matched no invoice',
        confidence: 'high', limits: ['This does not prove the line is wrong; it shows the invoice it belongs to is not in this dataset.'],
      }),
    });
  }

  for (const inv of invs) {
    const own = linked.get(inv.id);
    const ownRows = own.map(lineRow);
    if (own.length === 0) {
      const expectedNet = inv.totalMinor - inv.refundedMinor - inv.fees.reduce((a, f) => a + f.amountMinor, 0);
      add({
        code: 'INVOICE_NOT_IN_SETTLEMENT', scope: 'invoice', invoiceId: inv.id, differenceMinor: -expectedNet, currency,
        finding: createFinding({
          rule: RULES.missing, kind: 'invoice_not_in_settlement',
          title: 'An invoice is missing from this settlement.',
          action: 'Check whether the order was settled in another period, or whether the settlement file is incomplete.',
          status: 'needs_review', currency, amountMinor: Math.abs(expectedNet), direction: 'owed_to_seller', basis: 'observed',
          objects: inv.orderId ? [{ type: 'order', id: inv.orderId }] : [{ type: 'settlement', id: settlementId }],
          events: [{ eventId: inv.id, type: 'invoice', time: inv.issuedOn ?? '', objectIds: inv.orderId ? [inv.orderId] : [], amountMinor: inv.totalMinor }],
          rows: [invoiceRow(inv, currency)],
          calculation: 'invoice ' + inv.id + ' expected to net ' + formatMinor(expectedNet, currency) + ' ' + currency + ' and has no line in ' + settlementId,
          confidence: 'high', limits: ['This does not prove the invoice is unpaid; it may have been settled in a period this dataset does not cover.'],
        }),
      });
      totals.invoicesTotalMinor += inv.totalMinor;
      totals.expectedNetMinor += expectedNet;
      continue;
    }

    const principal = own.filter((l) => l.kind === 'order').reduce((a, l) => a + l.amountMinor, 0);
    const refundSigned = own.filter((l) => l.kind === 'refund').reduce((a, l) => a + l.amountMinor, 0);
    const refundMagnitude = -refundSigned;
    const adjustment = own.filter((l) => l.kind === 'adjustment').reduce((a, l) => a + l.amountMinor, 0);
    const feeActual = new Map();
    for (const l of own.filter((x) => x.kind === 'fee')) feeActual.set(l.feeType ?? 'other', (feeActual.get(l.feeType ?? 'other') ?? 0) - l.amountMinor);
    const feeExpected = new Map(inv.fees.map((f) => [f.type, f.amountMinor]));

    const components = [];
    if (principal !== inv.totalMinor) components.push({ code: 'PRINCIPAL_DIFFERS', differenceMinor: principal - inv.totalMinor, expectedMinor: inv.totalMinor, actualMinor: principal, feeType: null });
    if (refundMagnitude !== inv.refundedMinor) components.push({ code: 'REFUND_DIFFERS', differenceMinor: inv.refundedMinor - refundMagnitude, expectedMinor: inv.refundedMinor, actualMinor: refundMagnitude, feeType: null });
    const feeTypes = [...new Set([...feeActual.keys(), ...feeExpected.keys()])].sort();
    for (const type of feeTypes) {
      const actual = feeActual.get(type) ?? 0;
      const expected = feeExpected.get(type) ?? 0;
      if (actual !== expected) components.push({ code: expected === 0 ? 'FEE_NOT_ON_INVOICE' : actual === 0 ? 'FEE_MISSING_FROM_SETTLEMENT' : 'FEE_DIFFERS', differenceMinor: -actual + expected, expectedMinor: expected, actualMinor: actual, feeType: type });
    }
    if (adjustment !== 0) components.push({ code: 'ADJUSTMENT_LINE', differenceMinor: adjustment, expectedMinor: 0, actualMinor: adjustment, feeType: null });

    const actualNet = principal + refundSigned + own.filter((l) => l.kind === 'fee').reduce((a, l) => a + l.amountMinor, 0) + adjustment;
    const expectedNet = inv.totalMinor - inv.refundedMinor - inv.fees.reduce((a, f) => a + f.amountMinor, 0);
    totals.invoicesTotalMinor += inv.totalMinor;
    totals.expectedNetMinor += expectedNet;
    invoiceActual += actualNet;

    for (const c of components) {
      const amount = Math.abs(c.differenceMinor);
      const more = c.differenceMinor > 0;
      const isFee = c.code.startsWith('FEE');
      const finding = createFinding({
        rule: isFee ? RULES.fee : c.code === 'REFUND_DIFFERS' ? RULES.refund : c.code === 'ADJUSTMENT_LINE' ? RULES.adjustment : RULES.principal,
        kind: c.code.toLowerCase(),
        idSeed: c.feeType ?? '',
        title: isFee
          ? (more ? 'A fee in the settlement is lower than the invoice said.' : 'A fee in the settlement is higher than the invoice said.')
          : c.code === 'ADJUSTMENT_LINE'
            ? 'The settlement carries an adjustment that no invoice explains.'
            : more ? 'The settlement pays more than the invoice says.' : 'The settlement pays less than the invoice says.',
        action: isFee
          ? 'Compare this fee with the fee shown in Seller Central for the same order, then ask the marketplace to correct it if it is wrong.'
          : c.code === 'ADJUSTMENT_LINE'
            ? 'Check the adjustment in Seller Central and record what it was for, or ask the marketplace to explain it.'
            : 'Compare the order total with the invoice and the settlement, then ask the marketplace about the missing or extra money.',
        status: 'needs_review', currency, amountMinor: amount,
        direction: more ? 'owed_by_seller' : 'owed_to_seller', basis: 'observed',
        objects: inv.orderId ? [{ type: 'order', id: inv.orderId }] : [{ type: 'settlement', id: settlementId }],
        events: [
          { eventId: inv.id, type: 'invoice', time: inv.issuedOn ?? '', objectIds: inv.orderId ? [inv.orderId] : [], amountMinor: inv.totalMinor },
          ...own.map((l) => ({ eventId: settlementId + ':' + l.line, type: 'settlement_line', time: settlement.periodEnd ?? '', objectIds: inv.orderId ? [inv.orderId] : [settlementId], amountMinor: l.amountMinor })),
        ],
        rows: [...ownRows, invoiceRow(inv, currency)],
        calculation: (c.feeType ? c.feeType + ': ' : '') + 'invoice said ' + formatMinor(c.expectedMinor, currency) + ', settlement shows ' + formatMinor(c.actualMinor, currency) + ', difference ' + formatMinor(c.differenceMinor, currency) + ' ' + currency,
        confidence: 'high',
        limits: [isFee ? 'This compares the settlement with the fee written on the invoice, not with the marketplace fee schedule, which is not in this data.' : 'This compares two documents; it does not say which of them is right.'],
      });
      add({ ...c, scope: 'invoice', invoiceId: inv.id, currency, finding });
    }
  }

  totals.actualNetMinor = totals.invoiceLinesMinor;
  totals.differenceMinor = totals.invoiceLinesMinor - totals.expectedNetMinor;
  totals.lineSumMinusExpectedMinor = totals.lineSumMinor - totals.expectedNetMinor;
  // Only the invoice-level parts are checked against the invoice-level difference. Orphan lines and
  // account fees are their own buckets in totals, reported on their own and never folded in here.
  const componentSum = differences.filter((d) => d.scope === 'invoice').reduce((a, d) => a + d.differenceMinor, 0);
  if (componentSum !== totals.differenceMinor) {
    // A reconciliation whose parts do not add up to its own total is a bug, not a finding: refuse it
    // rather than publish a number nobody can trace.
    throw new MoneyError('RECONCILIATION_PARTS_DO_NOT_ADD_UP', 'The explained parts add up to ' + componentSum + ' but the difference is ' + totals.differenceMinor + '.');
  }

  if (settlement.depositMinor != null) {
    if (!Number.isSafeInteger(settlement.depositMinor)) throw new MoneyError('DEPOSIT_UNREADABLE', 'The amount paid into the bank is not a whole number of minor units.');
    totals.depositDifferenceMinor = totals.lineSumMinor - settlement.depositMinor;
    if (totals.depositDifferenceMinor !== 0) {
      const d = totals.depositDifferenceMinor;
      add({
        code: 'DEPOSIT_DIFFERS', scope: 'settlement', invoiceId: null, differenceMinor: d, currency,
        finding: createFinding({
          rule: RULES.deposit, kind: 'deposit_differs',
          title: 'The settlement lines do not add up to the money paid into the bank.',
          action: 'Re-download the settlement for this period and check it is complete, then ask the marketplace about the gap before using any figure from it.',
          status: 'needs_review', currency, amountMinor: Math.abs(d), direction: d > 0 ? 'owed_by_seller' : 'owed_to_seller', basis: 'observed',
          objects: [{ type: 'settlement', id: settlementId }], events: [{ eventId: settlementId, type: 'settlement', time: settlement.periodEnd ?? '', objectIds: [], amountMinor: settlement.depositMinor }],
          rows: [{ file: settlementFile, line: 0, excerpt: 'settlement total paid into the bank ' + formatMinor(settlement.depositMinor, currency) + ' ' + currency }],
          calculation: 'lines ' + formatMinor(totals.lineSumMinor, currency) + ' - deposit ' + formatMinor(settlement.depositMinor, currency) + ' = ' + formatMinor(d, currency) + ' ' + currency,
          confidence: 'high', limits: ['This does not say which line is missing or wrong, only that the report does not add up to the money received.'],
        }),
      });
    }
  }

  const matched = invs.filter((inv) => differences.every((d) => d.invoiceId !== inv.id)).map((inv) => inv.id);
  return { status: differences.length ? 'differences' : 'matched', matched, differences, findings, problems, totals, settlementId };
}
