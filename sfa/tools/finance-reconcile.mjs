// Runs the financial layer over the real files in this repository: the three settlement fixtures and the vendor invoice
// export. Prints what each source contributed, what the allocation engine does with it, and whether the money closes.
import { readFileSync } from 'node:fs';
import { parseSettlement } from '../src/ingest/index.js';
import { allocate, reconcile, datasetFromSettlement, datasetFromVendorCsv } from '../src/process/finance/index.js';
import { formatMinor } from '../src/report/money.js';

const SETTLEMENTS = ['settlement-synthetic-2026-01.txt', 'settlement-days-2026-02.txt', 'settlement-distinct-instants-2026-03.txt'];
const fmt = (m, c) => (m === null || m === undefined ? '-' : formatMinor(m, c));

for (const file of SETTLEMENTS) {
  const text = readFileSync(new URL('../fixtures/settlement/' + file, import.meta.url), 'utf8');
  const parsed = parseSettlement(text, { fileName: file });
  const built = datasetFromSettlement(parsed);
  const r = reconcile(built.dataset);
  console.log('== ' + file);
  console.log('   reader: rows ' + built.counts.rows + ', orders ' + built.counts.orders + ', settlements ' + built.counts.settlements + ', amounts refused ' + built.counts.amountsRefused);
  for (const s of built.settlements) {
    console.log('   settlement ' + s.id + ': lines ' + s.lines.length + ' total ' + fmt(s.totalMinor, s.currency) + ' (' + s.totalSource + ')');
  }
  console.log('   reconciled: ' + (r.ok ? 'every check holds' : r.findings.map((f) => f.code).join(', ')) + '; invoiced ' + fmt(r.totals.invoicedMinor, r.totals.currency) + ', open ' + fmt(r.totals.openMinor, r.totals.currency));
  for (const st of r.settlements) console.log('   settlement ' + st.id + ' relation: ' + st.relation + (st.chargesMinor === undefined ? '' : ' (invoiced ' + fmt(st.invoicedMinor, r.totals.currency) + ' + charges ' + fmt(st.chargesMinor, r.totals.currency) + ' vs paid ' + fmt(st.totalMinor, r.totals.currency) + ')'));
  // what the production reader concluded about the same file, for comparison rather than trust
  const prod = Array.isArray(parsed.reconcile) ? parsed.reconcile.map((x) => x.settlementId + ':' + x.status) : [];
  if (prod.length) console.log('   the reader\'s own settlement check: ' + prod.join(' '));
  for (const n of built.notes) console.log('   note: ' + n);
  // the allocation engine over the invoices this source produced, if there is anything to pay
  if (r.invoices.length) {
    const pay = allocate({ amountMinor: Math.min(r.totals.invoicedMinor, 50000), currency: r.totals.currency }, r.invoices.map((i) => ({ id: i.id, openMinor: i.openMinor })), { method: 'oldest-first' });
    console.log('   allocation of ' + fmt(Math.min(r.totals.invoicedMinor, 50000), r.totals.currency) + ' oldest-first: ' + (pay.ok ? pay.allocations.length + ' invoices paid, unapplied ' + fmt(pay.unappliedMinor, r.totals.currency) + ', still open ' + fmt(pay.openAfterAllocationMinor, r.totals.currency) : 'refused ' + pay.refusals.map((x) => x.code).join(',')));
  }
}

const csvText = readFileSync(new URL('../fixtures/generic/vendor-invoices-2026-11.csv', import.meta.url), 'utf8');
const vendor = datasetFromVendorCsv(csvText, { decimal: 'comma' });
const vr = reconcile(vendor.dataset);
console.log('== vendor-invoices-2026-11.csv');
console.log('   rows ' + vendor.counts.rows + ', read ' + vendor.counts.read + ', refused ' + vendor.counts.amountsRefused + ', currencies ' + vendor.counts.currencies.join('/'));
for (const inv of vendor.invoices) console.log('   ' + inv.id + ' ' + inv.vendor + ' ' + inv.issuedDay + ' ' + fmt(inv.grossMinor, inv.currency) + ' ' + inv.description);
console.log('   reconciled: ' + (vr.ok ? 'every check holds' : vr.findings.map((f) => f.code).join(', ')) + '; invoiced ' + fmt(vr.totals.invoicedMinor, vr.totals.currency) + ', open ' + fmt(vr.totals.openMinor, vr.totals.currency));
const pay = allocate({ amountMinor: vr.totals.invoicedMinor, currency: vr.totals.currency }, vr.invoices.map((i) => ({ id: i.id, openMinor: i.openMinor })), { method: 'pro-rata' });
console.log('   pro-rata allocation of the full ' + fmt(vr.totals.invoicedMinor, vr.totals.currency) + ': ' + pay.allocations.map((a) => a.invoiceId + ' ' + fmt(a.amountMinor, vr.totals.currency)).join(', ') + '; conserved ' + pay.conservation.holds);
for (const n of vendor.notes) console.log('   note: ' + n);
