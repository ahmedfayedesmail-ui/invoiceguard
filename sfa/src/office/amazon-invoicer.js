// Amazon-invoicer watch (wave 5, seller-problem corpus SP-040 class; SP-014's residual gap "nothing tells the
// seller an outage is happening until they pull a report"). Detect, never correct: the document is Amazon's.
//
// The VIDR marks each shipment is-amazon-invoiced TRUE/FALSE. TRUE means the invoice is Amazon's to issue (VCS).
// Every other layer skips those rows ("Amazon creates this invoice"), so when Amazon fails, nothing says so.
// This watch reads only Amazon's own report and raises at most these exceptions:
//   - rejected:     invoice-status InvoiceRejected. Amazon's own report says the invoice it issues was rejected;
//                   Amazon's reason is quoted verbatim, never paraphrased into a verdict.
//   - stillPending: invoice-status InvoicePending/InvoiceProcessing in this import AND the same shipment key was
//                   already waiting in an earlier imported period's pending list. One report cannot tell a slow
//                   moment from an outage; two can tell the wait persisted. No dates are compared, no deadline is
//                   claimed, nothing is called overdue.
// Any other status (empty, unknown, future) is counted as notChecked and never guessed. Uploaded = issued.
// Seller-invoiced rows (FALSE) are out of scope: the repair path owns them.
// Non-business rows raise nothing: the 24-hour invoice obligation is the business-order one.
// Corrections and credit notes are out of scope this wave (isCorrection / CreditNote* rows are not watched).
// Money: these items never carry an amount. There is nothing to claim from Amazon's document being wrong.
//
// What this can never see (stated openly, SP-040): the VIDR holds no seller-address column and no printed
// invoice content, so a wrong address or wrong content ON Amazon's own invoice cannot be checked from it.
import { parseVidr } from '../ingest/vidr.js';
import { clean } from '../report/text.js';

export const AI_SCHEMA = 'sfa-amazon-invoicer.v1';
export const AI_CAP = 200;

export const CANNOT_TELL_ADDRESS = 'What is printed on an Amazon-issued invoice (names, addresses, amounts on the document itself) is not in this report, so a wrong address on Amazon\'s own invoice is not checked.';

const PENDING = new Set(['InvoicePending', 'InvoiceProcessing']);
const ISSUED = new Set(['InvoiceUploaded']);
const KNOWN = new Set([...PENDING, ...ISSUED, 'InvoiceRejected', '']);

const cap = (list, total) => ({ list: list.slice(0, AI_CAP), total });

const base = (s) => ({
  key: s.key, orderId: s.orderId ?? null, marketplace: s.marketplace ?? null,
  shipmentDate: s.shipmentDate ?? null, status: s.invoiceStatus ?? '',
  amount: null, // never money: there is nothing to claim from Amazon's document being wrong
});

/**
 * @param text  one VIDR file, raw text
 * @param opts.priorPeriods  [{ label, pendingKeys: [shipmentKey] }] from earlier imported periods, oldest first
 * @returns { schema, amazonInvoiced, rejected[], rejectedTotal, stillPending[], stillPendingTotal, pendingKeys[], notChecked }
 *   Every list entry: { key, orderId, marketplace, shipmentDate, status, text } with text the fixed honest wording.
 */
export function watchFromVidr(text, opts = {}) {
  const shipments = parseVidr(String(text ?? ''));
  const prior = new Map(); // key -> earliest period label that already waited
  for (const p of opts.priorPeriods ?? []) for (const k of p.pendingKeys ?? []) if (!prior.has(k)) prior.set(k, p.label ?? 'an earlier period');
  const rejected = [], stillPending = [], pendingKeys = [];
  let amazonInvoiced = 0, notChecked = 0;
  for (const s of shipments) {
    if (!s.isAmazonInvoiced || !s.isBusiness || s.transactionType !== 'SHIPMENT' || s.isCorrection || s.isCorrectedTx || s.isCorrectionReversal) continue;
    amazonInvoiced++;
    const st = s.invoiceStatus ?? '';
    if (!KNOWN.has(st)) { notChecked++; continue; }
    if (st === 'InvoiceRejected') {
      const desc = clean(String(s.invoiceStatusDesc ?? ''), 200);
      rejected.push({ ...base(s), text: `Amazon's VAT Invoice Data Report says the invoice Amazon itself issues for shipment ${clean(String(s.transactionId ?? s.key), 40)} was rejected.${desc ? ` Amazon's own note: "${desc}".` : ' Amazon gave no reason in the report.'} This is about Amazon's document, not about your books.` });
    } else if (PENDING.has(st)) {
      pendingKeys.push(s.key);
      const waited = prior.get(s.key);
      if (waited !== undefined) {
        stillPending.push({ ...base(s), text: `This shipment's invoice is Amazon's to issue. It was already waiting for Amazon's invoice in the report imported for ${clean(String(waited), 40)}, and this report still shows no issued invoice (${clean(st, 30)}). Whether Amazon issued one outside these reports is not known from these files.` });
      }
    }
    // ISSUED and '' raise nothing; '' on an Amazon-invoiced row is counted below as not recognised
    if (st === '') notChecked++;
  }
  const r = cap(rejected), sp = cap(stillPending);
  return {
    schema: AI_SCHEMA, amazonInvoiced,
    rejected: r.list, rejectedTotal: rejected.length,
    stillPending: sp.list, stillPendingTotal: stillPending.length,
    pendingKeys, notChecked,
  };
}

/** Several VIDRs in one import: one shipment is one issue, so the same key in two files gives one item (a rejection wins over a wait). */
export function watchFromVidrs(texts, opts = {}) {
  const parts = (texts ?? []).map((t) => watchFromVidr(t, opts));
  const byKey = new Map();
  for (const w of parts) for (const it of [...w.rejected, ...w.stillPending]) { const old = byKey.get(it.key); if (!old || (old.status !== 'InvoiceRejected' && it.status === 'InvoiceRejected')) byKey.set(it.key, it); }
  const rejected = [], stillPending = [];
  for (const it of byKey.values()) (it.status === 'InvoiceRejected' ? rejected : stillPending).push(it);
  const r = cap(rejected), sp = cap(stillPending);
  return {
    schema: AI_SCHEMA, amazonInvoiced: parts.reduce((a, w) => a + w.amazonInvoiced, 0),
    rejected: r.list, rejectedTotal: rejected.length,
    stillPending: sp.list, stillPendingTotal: stillPending.length,
    pendingKeys: [...new Set(parts.flatMap((w) => w.pendingKeys))],
    notChecked: parts.reduce((a, w) => a + w.notChecked, 0),
  };
}
