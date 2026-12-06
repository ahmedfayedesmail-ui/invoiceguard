// Converter: settlement rows -> event log. It reads the rows the existing ingest path (parseSettlement) produced; it never re-reads the file.
import { parseSettlement, classifyPairDetailed, HELD_UNKNOWN_VALUE } from '../ingest/index.js';
import { SYNTHETIC_LABEL, ORIGINS } from './event-log.js';

const LABEL = { item_price: 'sale', referral_fee: 'selling fee', fba_fee: 'fulfilment fee', shipping: 'shipping charge', tax: 'tax line', promotion: 'promotion', observed_other: 'other line' };
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const lc = (s) => String(s ?? '').trim().toLowerCase();

/** The activity name for one row, in plain words. A line we do not recognise stays visible as its own activity. */
export function activityOf(row) {
  const c = classifyPairDetailed(row.amountType, row.desc).cls;
  const base = c === HELD_UNKNOWN_VALUE ? 'unrecognised line' : (LABEL[c] ?? 'other line');
  const t = lc(row.type);
  if (t === '' || t === 'order') return cap(base);
  if (t === 'refund') return 'Refund of ' + base;
  return cap(row.type.trim()) + ': ' + base;
}

/**
 * rowsToEvents(rows, { origin }) -> { events, notPlaced }.
 * A row becomes an event only when it has an order number (the case) and a readable date. The rest are counted by reason in notPlaced, never dropped silently.
 */
export function rowsToEvents(rows, { origin } = {}) {
  if (!ORIGINS.includes(origin)) throw new Error('ORIGIN_REQUIRED: say whether the rows are uploaded or synthetic');
  const synthetic = origin === 'synthetic';
  const events = []; const notPlaced = { noOrderNumber: 0, noReadableDate: 0 };
  for (const r of rows) {
    if (!r.orderId) { notPlaced.noOrderNumber++; continue; }
    let ts, precision;
    if (r.datePrecision === 'time' && Number.isSafeInteger(r.t)) { ts = r.t; precision = 'time'; }
    else if (r.datePrecision === 'day' && r.day) { ts = Date.parse(r.day + 'T00:00:00Z'); precision = 'day'; }
    if (!Number.isSafeInteger(ts)) { notPlaced.noReadableDate++; continue; }
    events.push({ caseId: r.orderId, activity: activityOf(r), timestamp: ts, precision, actor: r.channel ?? null, amountCents: Math.round(r.amount * 100), currency: r.currency ?? null, source: { file: r.file, line: r.line, settlementId: r.settlementId ?? '' }, synthetic });
  }
  return { events, notPlaced };
}

/** True when every data line of the file is accounted for exactly once. */
export const countsReconcile = (c) => c.events + c.noOrderNumber + c.noReadableDate + c.linesNotRead + c.summaryLines + c.blankLines + c.duplicatesCollapsed === c.dataLines;

/** logFromSettlementText(text, { origin }) -> { ok:false, error, message } (the file was refused by the reader, passed through) or { ok:true, log, counts }. */
export function logFromSettlementText(text, opts = {}) {
  if (!ORIGINS.includes(opts.origin)) throw new Error('ORIGIN_REQUIRED: say whether the file is uploaded or synthetic');
  const { origin, ...parseOpts } = opts;
  return logFromParsed(parseSettlement(text, parseOpts), origin);
}

/** logFromParsed(parsed, origin): the same, from what parseSettlement already returned. */
export function logFromParsed(parsed, origin) {
  if (!ORIGINS.includes(origin)) throw new Error('ORIGIN_REQUIRED: say whether the file is uploaded or synthetic');
  if (!parsed.ok) return { ok: false, error: parsed.error, message: parsed.message };
  const { events, notPlaced } = rowsToEvents(parsed.rows, { origin });
  const log = { meta: origin === 'synthetic' ? { origin, label: SYNTHETIC_LABEL } : { origin }, events };
  const s = parsed.stats;
  const counts = { dataLines: s.dataLines, linesNotRead: s.rowsNotRead, summaryLines: s.summaryRows, blankLines: s.blank, duplicatesCollapsed: s.collapsedDuplicates, rowsRead: parsed.rows.length, events: events.length, ...notPlaced };
  // Every data line of the file must be accounted for exactly once. If the numbers do not add up the view is refused rather than shown with a wrong coverage figure.
  if (!countsReconcile(counts)) return { ok: false, error: 'COUNTS_DO_NOT_RECONCILE', message: 'We could not match every line of the file to what we did with it, so we are not showing this view. Nothing was changed in your file.', counts };
  return { ok: true, log, counts };
}
