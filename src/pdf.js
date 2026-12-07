import PDFDocument from 'pdfkit';
import { LABELS, legacyLangs, refLine } from './lang.js';
import { moneyText, rateText, unitText, roundMoney } from './money-format.js';
const dmy = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('/') : '');

// The exact strings the page prints, computed once: a test reads these instead of parsing the PDF, and
// the page cannot drift from them. The header totals are the sum of the printed lines at the currency
// scale, so what the reader adds up is what the header says.
export function printedRows(inv) {
  const currency = inv.currency ?? 'EUR';
  const lines = (inv.lines ?? []).map(l => ({
    description: l.description ?? '', qty: String(l.qty),
    unit: unitText(l.excl, l.qty, currency), rate: rateText(l.rate),
    base: moneyText(l.excl, currency), vat: moneyText(l.vat, currency),
    baseValue: roundMoney(l.excl, currency), vatValue: roundMoney(l.vat, currency),
  }));
  const excl = lines.reduce((a, l) => a + l.baseValue, 0), vat = lines.reduce((a, l) => a + l.vatValue, 0);
  return { lines, totals: { excl: moneyText(excl, currency), vat: moneyText(vat, currency), incl: moneyText(excl + vat, currency) } };
}

export function renderPdf(inv) {
  const langs = legacyLangs(inv), both = langs.length > 1;
  const tr = (l, k) => LABELS[l]?.[k] ?? k;
  const uniq = (k, sep) => [...new Set(langs.map(l => tr(l, k)))].join(sep);
  const T = (k) => uniq(k, ' / ');
  const TL = (k) => uniq(k + ':', ' / ').replace(/:( \/ [^:]*):/g, '$1:');
  const TH = (k) => uniq(k, both ? '\n' : '');
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 50, info: { Title: inv.number } });
    const chunks = []; doc.on('data', c => chunks.push(c)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject);
    const rect = inv.type === 'rectificativa', P = printedRows(inv);
    doc.font('Helvetica-Bold').fontSize(both ? 13 : 18).text(T(rect ? 'FACTURA RECTIFICATIVA' : 'FACTURA'), 50, 50, { width: 285 });
    doc.font('Helvetica').fontSize(10).text(`${TL('Nº')} ${inv.number}`, 350, 52, { align: 'right', width: 195 }).text(`${TL('Fecha')} ${dmy(inv.issueDate)}`, 350, 66, { align: 'right', width: 195 });
    if (inv.operationDate) doc.text(`${TL('Fecha de operación')} ${dmy(inv.operationDate)}`, 250, 80, { align: 'right', width: 295 });
    let y = 110;
    const block = (title, p, x) => {
      doc.font('Helvetica-Bold').fontSize(9).text(title, x, y);
      doc.font('Helvetica').fontSize(10).text([p.name, p.vat ? `NIF/VAT: ${p.vat}` : p.nif ? `NIF/VAT: ${p.nif}` : null, p.registrationNo ? `Reg. no.: ${p.registrationNo}` : null, ...(Array.isArray(p.address) ? p.address : [p.address])].filter(Boolean).join('\n'), x, y + 13, { width: 230 });
    };
    block(T('EMISOR'), inv.seller, 50); block(T('CLIENTE'), inv.buyer, 310);
    y = 200;
    if (rect) {
      doc.rect(50, y, 495, 52 + 13 * (langs.length - 1)).stroke('#999');
      doc.font('Helvetica-Bold').fontSize(9).text(T('RECTIFICA A'), 58, y + 6);
      doc.font('Helvetica').fontSize(10).text(langs.map(l => refLine(l, inv.rectifies.number, dmy(inv.rectifies.issueDate), inv.mode)).join('\n'), 58, y + 19, { width: 480 })
        ;
      doc.text(`${TL('Motivo')} ${inv.rectifies.reason}`, 58, y + 19 + 13 * langs.length, { width: 480 });
      y += 66 + 13 * (langs.length - 1);
    }
    doc.font('Helvetica-Bold').fontSize(9);
    // Column widths are sized to the widest thing a three-decimal currency prints ("411,5223 KWD" is 61pt
    // at 9pt Helvetica), so no amount and no currency code wraps onto a second line and every row keeps
    // its own figures level.
    const cols = [50, 240, 285, 355, 385, 455], w = [190, 45, 70, 30, 70, 90];
    ['Descripción', 'Cant.', 'P. unit.', 'IVA %', 'Base', 'Cuota'].map(TH).forEach((h, i) => doc.text(h, cols[i], y, { width: w[i], align: i ? 'right' : 'left' }));
    y += both ? 28 : 16; doc.moveTo(50, y - 3).lineTo(545, y - 3).stroke('#999'); doc.font('Helvetica').fontSize(9);
    for (const l of P.lines) {
      doc.text(l.description, cols[0], y, { width: w[0] }); const h = doc.heightOfString(l.description, { width: w[0] });
      [l.qty, l.unit, l.rate, l.base, l.vat].forEach((v, i) => doc.text(v, cols[i + 1], y, { width: w[i + 1], align: 'right' }));
      y += Math.max(h, 12) + 6; if (y > 700) { doc.addPage(); y = 50; }
    }
    y += 6; doc.moveTo(300, y).lineTo(545, y).stroke('#999'); y += 8;
    [['Base imponible', P.totals.excl], ['IVA', P.totals.vat]].forEach(([k, v]) => { doc.font('Helvetica').text(T(k), 300, y, { width: 130 }).text(v, 430, y, { width: 115, align: 'right' }); y += 14; });
    doc.font('Helvetica-Bold').fontSize(11).text(T('TOTAL'), 300, y, { width: 130 }).text(P.totals.incl, 430, y, { width: 115, align: 'right' });
    y += 30; doc.font('Helvetica').fontSize(9);
    if (inv.vatNote) doc.text(inv.vatNote.text, 50, y, { width: 495 }), y += 24;
    if (inv.payment) {
      const pl = [inv.payment.dueDate && `Payment due: ${inv.payment.dueDate}`, inv.payment.discountTerms && `Early-payment discount: ${inv.payment.discountTerms}`, inv.payment.latePenaltyRate && `Late-payment penalty: ${inv.payment.latePenaltyRate}`, inv.payment.recoveryIndemnity && `Recovery-cost indemnity: ${inv.payment.recoveryIndemnity}`].filter(Boolean);
      if (pl.length) { doc.fillColor('#000').text(pl.join('\n'), 50, y, { width: 495 }); y += 12 * pl.length + 8; }
    }
    if (inv.orderId) doc.fillColor('#555').text(`${TL('Pedido Amazon')} ${inv.orderId}${inv.poNumber ? `   PO: ${inv.poNumber}` : ''}`, 50, y);
    doc.end();
  });
}

// Issued invoices never change, so a rendered PDF is reusable. Cached by a hash of the invoice document, bounded by bytes,
// and identical concurrent renders share one job.
import { createHash as _h } from 'node:crypto';
const PDF_MAX_BYTES = Number(process.env.PDF_CACHE_MB ?? 64) * 1048576, pdfCache = new Map(), pdfJobs = new Map(); let pdfBytes = 0;
export async function renderPdfCached(inv) {
  const key = _h('sha256').update(JSON.stringify(inv)).digest('hex'), hit = pdfCache.get(key);
  if (hit) { pdfCache.delete(key); pdfCache.set(key, hit); return hit; }
  if (pdfJobs.has(key)) return pdfJobs.get(key);
  const job = renderPdf(inv).then(buf => { pdfCache.set(key, buf); pdfBytes += buf.length; while (pdfBytes > PDF_MAX_BYTES && pdfCache.size > 1) { const k = pdfCache.keys().next().value; pdfBytes -= pdfCache.get(k).length; pdfCache.delete(k); } return buf; }).finally(() => pdfJobs.delete(key));
  pdfJobs.set(key, job); return job;
}
export const pdfCacheStats = () => ({ entries: pdfCache.size, bytes: pdfBytes });
