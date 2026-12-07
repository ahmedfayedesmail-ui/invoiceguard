// Process intelligence on top of the financial objects: what happened to each order, in what order, and whether the
// process view and the money view tell the same story.
//
// The event log comes from src/process/from-settlement.js (activities and instants, amounts in cents). The money comes
// from the exact minor units in src/process/finance/from-real-data.js. This module puts the two side by side, which is the
// only place a rounding difference between them can be seen: the event log's own amount is a cents figure and the line's
// is exact, so any line whose amount is not exact in its currency shows up here as a disagreement rather than as a
// silently equal number.
//
// Time is only read where the source stated a time. A row with day precision cannot produce a span in seconds, and
// reporting 0 seconds for it would be a fact about the file that was never in it: those orders are counted separately.
import { exponentOrNull, toMinor } from '../../contracts/currency.js';

const cmpStr = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const STAGE = (activity) => {
  const a = String(activity || '');
  if (/^Refund of /.test(a)) return 'refund';
  if (a === 'Sale') return 'sale';
  if (/fee$/.test(a)) return 'fee';
  if (/^Tax line/.test(a)) return 'tax';
  if (/^Shipping charge/.test(a)) return 'shipping';
  if (/^Promotion/.test(a)) return 'promotion';
  return 'other';
};

/**
 * financialProcess({ parsed, events, settlements }) -> {
 *   ok, findings, orders, aggregates, settlements
 * }
 *
 * parsed:      what parseSettlement returned (rows carry the exact amount text and the line number)
 * events:      the events from-settlement produced from the same rows (activity, timestamp, precision, amountCents, source.line)
 * settlements: the settlements from datasetFromSettlement (stated total, lines, totalSource)
 */
export function financialProcess(input = {}) {
  const parsed = input.parsed;
  const events = Array.isArray(input.events) ? input.events : [];
  const settlements = Array.isArray(input.settlements) ? input.settlements : [];
  const findings = [];
  const add = (code, message, subject, differenceMinor) => {
    const f = { code: code, message: message, subject: subject };
    if (differenceMinor !== undefined) f.differenceMinor = differenceMinor;
    findings.push(f);
  };
  if (!parsed || parsed.ok !== true) {
    return { ok: false, findings: [{ code: 'SOURCE_REFUSED', message: 'the settlement reader refused this file, so there is no process to read', subject: {} }], orders: [], aggregates: null, settlements: [] };
  }

  // the exact amount of every line, by the line number the reader reported
  const exactByLine = new Map();
  for (const row of parsed.rows) {
    const currency = row.currency ? String(row.currency).toUpperCase() : '';
    if (exponentOrNull(currency) === null) continue;
    const minor = toMinor(String(row.amount), currency);
    exactByLine.set(row.line, { minor: minor, currency: currency });
  }

  /* Money on a settlement line that names no order. The event log can only carry lines that belong to an order, so a
     settlement holding such a line always adds up differently in the two views. That is not a disagreement about a
     figure: it is money the file puts on no order, and it is counted and shown rather than reported as a defect. */
  const orphanMinorBySettlement = new Map();
  for (const row of parsed.rows) {
    if (String(row.orderId || '') !== '') continue;
    const currency = row.currency ? String(row.currency).toUpperCase() : '';
    if (exponentOrNull(currency) === null) continue;
    const minor = toMinor(String(row.amount), currency);
    if (minor === null) continue;
    const sid = String(row.settlementId || '');
    orphanMinorBySettlement.set(sid, (orphanMinorBySettlement.get(sid) || 0) + minor);
  }

  // the process view and the money view of the same line
  for (const e of events) {
    const line = e.source && Number.isInteger(e.source.line) ? e.source.line : null;
    const exact = line === null ? null : exactByLine.get(line);
    if (!exact) continue;
    if (exact.minor === null) {
      add('EVENT_AMOUNT_DISAGREES_WITH_LINE', 'Line ' + line + ' has an amount the exact reader refuses, so the event log and the money view cannot be compared for it.', { orderId: e.caseId, line: line });
      continue;
    }
    const cents = e.amountCents;
    if (!Number.isSafeInteger(cents) || cents !== exact.minor) {
      add('EVENT_AMOUNT_DISAGREES_WITH_LINE', 'The event for line ' + line + ' carries a different amount than the line does.', { orderId: e.caseId, line: line, eventAmountCents: cents === undefined ? null : cents, lineMinor: exact.minor }, (Number.isSafeInteger(cents) ? cents : 0) - exact.minor);
    }
  }

  // per order: the stages it went through, in time order, and what the money says it is worth
  const byOrder = new Map();
  for (const e of events) {
    const id = String(e.caseId);
    if (!byOrder.has(id)) byOrder.set(id, { orderId: id, events: [], stages: [], currency: null });
    const o = byOrder.get(id);
    const stage = STAGE(e.activity);
    o.events.push({ activity: String(e.activity), stage: stage, timestamp: e.timestamp, precision: e.precision, amountCents: e.amountCents === undefined ? null : e.amountCents, line: e.source && Number.isInteger(e.source.line) ? e.source.line : null });
    if (o.stages.indexOf(stage) === -1) o.stages.push(stage);
    const exact = e.source && Number.isInteger(e.source.line) ? exactByLine.get(e.source.line) : null;
    if (exact) o.currency = exact.currency;
  }
  const invoicesById = new Map((Array.isArray(input.invoices) ? input.invoices : []).map((i) => [String(i.id), i]));

  const orders = [];
  for (const o of [...byOrder.values()].sort((a, b) => cmpStr(a.orderId, b.orderId))) {
    const timed = o.events.filter((e) => e.precision === 'time' && Number.isFinite(e.timestamp));
    const dayOnly = o.events.filter((e) => e.precision === 'day' && Number.isFinite(e.timestamp));
    const usable = timed.length ? timed : [];
    const first = usable.length ? Math.min(...usable.map((e) => e.timestamp)) : null;
    const last = usable.length ? Math.max(...usable.map((e) => e.timestamp)) : null;
    const saleFirst = o.events.filter((e) => e.stage === 'sale').map((e) => e.timestamp).filter(Number.isFinite);
    const firstSale = saleFirst.length ? Math.min(...saleFirst) : null;
    if (!saleFirst.length) add('ORDER_WITHOUT_SALE', 'Order ' + o.orderId + ' has lines but no sale, so what it is worth is not established by the file.', { orderId: o.orderId });
    for (const e of o.events) {
      if (firstSale !== null && Number.isFinite(e.timestamp) && e.timestamp < firstSale && (e.stage === 'fee' || e.stage === 'refund')) {
        add(e.stage === 'fee' ? 'FEE_BEFORE_SALE' : 'REFUND_BEFORE_SALE', 'Order ' + o.orderId + ' has a ' + e.stage + ' dated before its sale.', { orderId: o.orderId, activity: e.activity, line: e.line });
      }
    }
    const invoiced = invoicesById.get(o.orderId);
    const settledMinor = o.events.reduce((n, e) => n + (Number.isSafeInteger(e.amountCents) ? e.amountCents : 0), 0);
    orders.push({
      orderId: o.orderId,
      eventCount: o.events.length,
      stages: o.stages.slice(),
      currency: o.currency,
      firstInstant: first,
      lastInstant: last,
      spanSeconds: first === null || last === null ? null : (last - first) / 1000,
      spanBasis: timed.length ? 'time' : dayOnly.length ? 'day' : 'none',
      invoicedMinor: invoiced ? invoiced.grossMinor : null,
      settledMinor: settledMinor
    });
  }

  // the three-way statement per settlement: the exact lines, the event log, and the total the report states
  const settlementViews = [];
  for (const s of settlements) {
    const stated = s.totalMinor;
    const lineSum = Array.isArray(s.lines) ? s.lines.reduce((n, l) => n + l.amountMinor, 0) : null;
    const orphanMinor = orphanMinorBySettlement.get(String(s.id)) || 0;
    const eventSum = orders.filter((o) => s.invoiceIds && s.invoiceIds.indexOf(o.orderId) !== -1).reduce((n, o) => n + o.settledMinor, 0);
    const view = { id: s.id, statedMinor: stated, linesMinor: lineSum, orphanMinor: orphanMinor, eventsMinor: eventSum, totalSource: s.totalSource, agree: stated === lineSum && lineSum === eventSum };
    /* The two views are compared over the money that belongs to an order. The money that belongs to none is in
       orphanMinor, where a reader can see it; comparing it against an event log that cannot hold it would turn a fact
       about the file into a disagreement about a figure. */
    const comparableMinor = lineSum === null ? null : lineSum - orphanMinor;
    if (comparableMinor !== eventSum) add('SETTLEMENT_VIEWS_DISAGREE', 'Settlement ' + s.id + ' adds up differently in the exact lines than in the event log.', { settlementId: s.id }, comparableMinor - eventSum);
    settlementViews.push(view);
  }

  // aggregates, with the span distribution split by what the file actually stated
  const spans = orders.map((o) => o.spanSeconds).filter((x) => x !== null).sort((a, b) => a - b);
  const activityCounts = new Map();
  for (const e of events) activityCounts.set(String(e.activity), (activityCounts.get(String(e.activity)) || 0) + 1);
  const signatureCounts = new Map();
  for (const o of orders) {
    const sig = o.stages.join(' > ');
    signatureCounts.set(sig, (signatureCounts.get(sig) || 0) + 1);
  }
  const aggregates = {
    orders: orders.length,
    events: orders.reduce((n, o) => n + o.eventCount, 0),
    activities: [...activityCounts].sort((a, b) => cmpStr(a[0], b[0])).map(([activity, count]) => ({ activity, count })),
    stageSignatures: [...signatureCounts].sort((a, b) => cmpStr(a[0], b[0])).map(([signature, count]) => ({ signature, count })),
    span: {
      ordersWithSpan: spans.length,
      minSeconds: spans.length ? spans[0] : null,
      medianSeconds: spans.length ? spans[Math.floor(spans.length / 2)] : null,
      maxSeconds: spans.length ? spans[spans.length - 1] : null,
      basis: [...new Set(orders.map((o) => o.spanBasis))].sort(cmpStr)
    },
    currency: [...new Set(orders.map((o) => o.currency).filter(Boolean))].sort(cmpStr)
  };
  findings.sort((a, b) => cmpStr(a.code, b.code) || cmpStr(JSON.stringify(a.subject), JSON.stringify(b.subject)));
  return { ok: findings.length === 0, findings: findings, orders: orders, aggregates: aggregates, settlements: settlementViews };
}
