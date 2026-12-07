// Adapters from the files this repository already reads onto the financial object model.
//
// The two sources are the settlement reports (read by src/ingest/parseSettlement, never re-read here) and the vendor
// invoice CSV in fixtures/generic. Neither is reshaped to fit the model: where the data cannot support an object, the
// adapter says so in `notes` and the object is left out, so a reconciliation never reports a relationship that the
// source never stated. Amounts become integer minor units of their own currency through src/contracts/currency.js, and a
// figure that cannot be held exactly is counted and reported, never rounded into the model.
import { classifyPairDetailed, HELD_UNKNOWN_VALUE } from '../../ingest/index.js';
import { exponentOrNull, toMinor } from '../../contracts/currency.js';

const cmpStr = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * parseExactAmount(raw, currency, { decimal }) -> { ok: true, minor } | { ok: false, code, reason }
 *
 * `decimal` must be stated by the caller ('dot' or 'comma'), because '1.234' is either one thousand two hundred and
 * thirty-four or one and a bit: the same text, two different amounts. Guessing would change someone's money silently, so
 * a figure whose separators do not match the stated convention is refused instead. Thousands separators are accepted only
 * in the group-of-three form that matches the convention, and only when a decimal part is also present or the grouping is
 * unambiguous.
 */
export function parseExactAmount(raw, currency, options = {}) {
  const decimal = options.decimal === undefined ? 'dot' : options.decimal;
  if (decimal !== 'dot' && decimal !== 'comma') return { ok: false, code: 'DECIMAL_CONVENTION_UNKNOWN', reason: 'the decimal convention must be dot or comma' };
  if (exponentOrNull(currency) === null) return { ok: false, code: 'CURRENCY_UNKNOWN', reason: 'currency ' + String(currency) + ' is not an ISO 4217 code' };
  const text = typeof raw === 'number' ? String(raw) : typeof raw === 'string' ? raw.trim() : '';
  if (text === '') return { ok: false, code: 'AMOUNT_MISSING', reason: 'the cell is empty' };
  if (/[eE]/.test(text)) return { ok: false, code: 'AMOUNT_EXPONENT_NOTATION', reason: 'the figure is written in exponent notation, which is not an amount anyone wrote on an invoice' };
  const D = decimal === 'dot' ? '.' : ',';
  const T = decimal === 'dot' ? ',' : '.';
  let s = text.replace(/[\s\u00a0]/g, '');
  const negative = s.startsWith('-');
  if (negative) s = s.slice(1);
  const dParts = s.split(D);
  if (dParts.length > 2) return { ok: false, code: 'AMOUNT_AMBIGUOUS', reason: 'the figure carries more than one ' + (decimal === 'dot' ? 'decimal point' : 'decimal comma') };
  const intRaw = dParts[0];
  const fracRaw = dParts.length === 2 ? dParts[1] : null;
  const groups = intRaw.split(T);
  let intDigits = intRaw;
  if (groups.length > 1) {
    /* A thousands separator is read as one only in the group-of-three form. Anything else keeps its meaning open, and an
       open meaning is refused: '1.2' under the comma convention is either one and two tenths or a malformed thousand. */
    const okGrouping = /^\d+$/.test(groups[0]) && groups[0].length >= 1 && groups[0].length <= 3 && groups.slice(1).every((g) => /^\d{3}$/.test(g));
    if (!okGrouping) return { ok: false, code: 'AMOUNT_AMBIGUOUS', reason: 'the ' + (decimal === 'dot' ? 'comma' : 'dot') + ' groups do not form a thousands separator in the ' + decimal + ' convention' };
    intDigits = groups.join('');
  }
  if (!/^\d+$/.test(intDigits)) return { ok: false, code: 'AMOUNT_AMBIGUOUS', reason: 'the figure does not read as digits before the decimal part' };
  if (fracRaw !== null && !/^\d+$/.test(fracRaw)) return { ok: false, code: 'AMOUNT_AMBIGUOUS', reason: 'the figure does not read as digits after the decimal part' };
  s = fracRaw === null ? intDigits : intDigits + '.' + fracRaw;
  if (negative) s = '-' + s;
  const minor = toMinor(s, currency);
  if (minor === null) return { ok: false, code: 'AMOUNT_NOT_EXACT', reason: 'the figure is not exact in minor units of ' + currency + ' as written' };
  return { ok: true, minor: minor };
}

/**
 * datasetFromSettlement(parsed) -> { dataset, notes, counts }
 *
 * parsed is what parseSettlement already returned. One invoice per order, built from the lines classified as the item's
 * price (net) and tax (VAT); one settlement per settlement id, with every line and the total the report states about
 * itself. A settlement whose summary row is missing gets its total from its own lines and says so: a derived total can
 * never disagree with the lines it came from, so it must not be presented as a check.
 */
export function datasetFromSettlement(parsed) {
  if (!parsed || parsed.ok !== true) return { dataset: null, notes: ['the settlement reader refused this file: ' + String(parsed && parsed.error)], counts: null };
  const notes = [];
  const refused = { amount: 0, total: 0 };
  const bySettlement = new Map();
  const byOrder = new Map();
  const currencyOf = new Map();

  for (const row of parsed.rows) {
    const currency = row.currency ? String(row.currency).toUpperCase() : '';
    const read = parseExactAmount(row.amount, currency, { decimal: 'dot' });
    if (!read.ok) { refused.amount++; continue; }
    const sid = String(row.settlementId || '');
    if (!bySettlement.has(sid)) bySettlement.set(sid, { id: sid, lines: [], currency: currency, invoiceIds: [], chargesMinor: 0, chargeLines: 0, unattributedMinor: 0, unattributedLines: 0, units: { ordered: new Map(), charged: new Map(), feeLines: 0, feeLinesWithUnits: 0 } });
    const st = bySettlement.get(sid);
    st.lines.push({ id: sid + ':L' + row.line, amountMinor: read.minor });
    if (!st.currency) st.currency = currency;
    if (currency) currencyOf.set(sid, st.currency);

    const cls = classifyPairDetailed(row.amountType, row.desc).cls;
    const orderId = String(row.orderId || '');
    /* Units, kept as the file states them. The order line says how many units the order bought; a charge line says how
       many units it charged for. Neither is derived, and a line that states no quantity is not assumed to be one. */
    const qty = Number.isSafeInteger(row.qty) && row.qty > 0 ? row.qty : null;
    if (orderId && row.orderItemCode && cls !== HELD_UNKNOWN_VALUE && cls !== 'tax') {
      const itemKey = orderId + '|' + row.orderItemCode;
      if (cls === 'item_price') {
        const seen = st.units.ordered.get(itemKey);
        if (!seen) st.units.ordered.set(itemKey, { orderId: orderId, orderItemCode: String(row.orderItemCode), sku: row.sku ? String(row.sku) : '', qty: qty });
        else if (qty !== null && qty > seen.qty) seen.qty = qty;
      } else {
        st.units.feeLines++;
        if (qty !== null) {
          st.units.feeLinesWithUnits++;
          const chargeKey = itemKey + '|' + String(row.desc || '');
          const seen = st.units.charged.get(chargeKey);
          if (!seen) st.units.charged.set(chargeKey, { orderId: orderId, orderItemCode: String(row.orderItemCode), description: String(row.desc || ''), units: qty, sku: row.sku ? String(row.sku) : '' });
          else seen.units += qty;
        }
      }
    }
    if (cls === HELD_UNKNOWN_VALUE) {
      st.unattributedMinor += read.minor;
      st.unattributedLines++;
      notes.push('line ' + row.line + ' has an amount pair the dictionary does not recognise, so it is in its settlement and in no invoice and no charge category');
      continue;
    }
    if (cls !== 'item_price' && cls !== 'tax') { st.chargesMinor += read.minor; st.chargeLines++; continue; }
    if (!orderId) { st.unattributedMinor += read.minor; st.unattributedLines++; notes.push('line ' + row.line + ' is an item price or tax line with no order id, so it belongs to no invoice'); continue; }
    if (!byOrder.has(orderId)) { byOrder.set(orderId, { id: orderId, netMinor: 0, vatMinor: 0, lines: [], currency: currency, settlementId: sid }); st.invoiceIds.push(orderId); }
    const inv = byOrder.get(orderId);
    if (cls === 'item_price') { inv.netMinor += read.minor; inv.lines.push({ id: orderId + ':L' + row.line, amountMinor: read.minor }); }
    else inv.vatMinor += read.minor;
  }

  const invoices = [];
  for (const inv of [...byOrder.values()].sort((a, b) => cmpStr(a.id, b.id))) {
    invoices.push({ id: inv.id, netMinor: inv.netMinor, vatMinor: inv.vatMinor, grossMinor: inv.netMinor + inv.vatMinor, lines: inv.lines, orderIds: [inv.id] });
  }

  const settlements = [];
  const stated = new Map();
  /* The reader settles the number convention for the whole file from the amounts in it, and a summary row states its total
     as raw text in that same convention. A row's amount is different: the reader already turned it into a number, so it is
     written with a dot whatever the file used. Reading a stated total with the wrong convention does not fail loudly, it
     silently makes the total the sum of the lines, which turns the one independent check in a settlement into a tautology. */
  const summaryDecimal = parsed.convention === 'comma' ? 'comma' : 'dot';
  for (const sm of Array.isArray(parsed.summaries) ? parsed.summaries : []) {
    const read = parseExactAmount(sm.totalRaw, sm.currency ? String(sm.currency).toUpperCase() : '', { decimal: summaryDecimal });
    if (!read.ok) { refused.total++; notes.push('the summary row of settlement ' + String(sm.settlementId) + ' states a total that cannot be read exactly (' + read.code + ')'); continue; }
    stated.set(String(sm.settlementId), read.minor);
  }
  for (const st of [...bySettlement.values()].sort((a, b) => cmpStr(a.id, b.id))) {
    const lineSum = st.lines.reduce((n, l) => n + l.amountMinor, 0);
    const hasSummary = stated.has(st.id);
    /* Only where the file states both numbers: a charge line that names the units it charged for, and an order line that
       names the units the order bought. A charge for more units than the order bought is a relationship inside the file,
       and it is stated as a finding by the reconciliation, not resolved here. */
    const unitCharges = [];
    for (const c of st.units.charged.values()) {
      const ordered = st.units.ordered.get(c.orderId + '|' + c.orderItemCode);
      if (!ordered || ordered.qty === null || !(c.units > ordered.qty)) continue;
      unitCharges.push({ orderId: c.orderId, orderItemCode: c.orderItemCode, sku: ordered.sku || c.sku, description: c.description, orderedUnits: ordered.qty, chargedUnits: c.units });
    }
    unitCharges.sort((a, b) => cmpStr(a.orderItemCode, b.orderItemCode) || cmpStr(a.description, b.description));
    settlements.push({ id: st.id, lines: st.lines, totalMinor: hasSummary ? stated.get(st.id) : lineSum, totalSource: hasSummary ? 'summary row' : 'sum of lines', currency: st.currency, invoiceIds: st.invoiceIds.slice().sort(cmpStr), chargesMinor: st.chargesMinor, chargeLines: st.chargeLines, unattributedMinor: st.unattributedMinor, unattributedLines: st.unattributedLines, unitCharges: unitCharges });
    if (!hasSummary) notes.push('settlement ' + st.id + ' states no total of its own, so its total is the sum of its lines and is not an independent check');
    if (st.units.feeLines > 0 && st.units.feeLinesWithUnits === 0) notes.push('settlement ' + st.id + ' states no quantity on its charge lines, so the units it charged are not checked against the units the orders state');
  }

  const dataset = { currency: settlements.length === 1 ? settlements[0].currency : (invoices[0] ? invoices[0].currency : ''), invoices: invoices, payments: [], settlements: settlements.map((s) => ({ id: s.id, totalMinor: s.totalMinor, lines: s.lines, invoiceIds: s.invoiceIds, chargesMinor: s.chargesMinor, unattributedMinor: s.unattributedMinor, unattributedLines: s.unattributedLines, unitCharges: s.unitCharges })), payouts: [], bankTransactions: [] };
  notes.push('the report names a deposit date but no bank transaction, so the money reaching the bank is not part of this dataset');
  const counts = { rows: parsed.rows.length, amountsRefused: refused.amount, totalsRefused: refused.total, orders: invoices.length, settlements: settlements.length, feeLines: parsed.rows.length - invoices.reduce((n, i) => n + i.lines.length, 0) };
  return { dataset: dataset, settlements: settlements, notes: [...new Set(notes)], counts: counts };
}

/**
 * datasetFromVendorCsv(text, { decimal }) -> { dataset, notes, counts, reason? }
 *
 * There is no currency option: every row states its own currency, and a file whose rows disagree keeps them apart rather
 * than being summed across currencies.
 *
 * The vendor invoice export is semicolon separated with a decimal comma in the fixture. The convention is passed in, not
 * sniffed, for the reason parseExactAmount gives. A row whose amount cannot be read exactly is counted and left out.
 */
export function datasetFromVendorCsv(text, options = {}) {
  const stated = options.decimal === undefined ? 'comma' : options.decimal;
  /* The convention is named, not sniffed. A caller may spell it 'comma' or ',' and 'dot' or '.', which say the same
     thing; anything else is a fact about the call and is refused once, by name, rather than turned into an empty dataset
     in which every amount looks unreadable. */
  const decimal = stated === ',' ? 'comma' : stated === '.' ? 'dot' : stated;
  if (decimal !== 'dot' && decimal !== 'comma') return { dataset: null, notes: ['the decimal convention must be dot or comma, and this call states "' + String(stated) + '"'], counts: null, reason: 'DECIMAL_CONVENTION_UNKNOWN' };
  if (typeof text !== 'string' || text.trim() === '') return { dataset: null, notes: ['the file is empty'], counts: null };
  const lines = text.replace(/^\ufeff/, '').split(/\r?\n/).filter((l) => l.trim() !== '');
  if (lines.length < 2) return { dataset: null, notes: ['the file has no data rows'], counts: null };
  const header = lines[0].split(';').map((h) => h.trim().toLowerCase());
  const col = (name) => header.indexOf(name);
  const ix = { date: col('invoice date'), no: col('invoice no'), vendor: col('vendor'), amount: col('amount'), currency: col('currency'), desc: col('description') };
  const missing = Object.keys(ix).filter((k) => ix[k] === -1);
  if (missing.length) return { dataset: null, notes: ['the header does not carry ' + missing.join(', ')], counts: null };
  const notes = [];
  const invoices = [];
  const refused = { amount: 0, currency: 0, row: 0 };
  for (let i = 1; i < lines.length; i++) {
    const cells = lines[i].split(';');
    if (cells.length !== header.length) { refused.row++; notes.push('line ' + (i + 1) + ' has ' + cells.length + ' cells where the header has ' + header.length + ', so it is not read'); continue; }
    const currency = String(cells[ix.currency] || '').trim().toUpperCase();
    if (exponentOrNull(currency) === null) { refused.currency++; continue; }
    const read = parseExactAmount(cells[ix.amount], currency, { decimal: decimal });
    if (!read.ok) { refused.amount++; notes.push('line ' + (i + 1) + ' states an amount that cannot be read exactly (' + read.code + '), so it is not in the model'); continue; }
    invoices.push({ id: String(cells[ix.no]).trim(), vendor: String(cells[ix.vendor]).trim(), issuedDay: String(cells[ix.date]).trim(), description: String(cells[ix.desc] || '').trim(), currency: currency, netMinor: read.minor, vatMinor: 0, grossMinor: read.minor });
  }
  const currencies = [...new Set(invoices.map((i) => i.currency))].sort(cmpStr);
  if (currencies.length > 1) notes.push('the file carries invoices in ' + currencies.join(', ') + '; they are kept apart and never summed across currencies');
  notes.push('the export carries no tax column, so each invoice is modelled with no VAT: net and gross are the stated amount and the net-plus-tax check is trivially true');
  const dataset = { currency: currencies.length === 1 ? currencies[0] : '', invoices: invoices.map((i) => ({ id: i.id, netMinor: i.netMinor, vatMinor: 0, grossMinor: i.grossMinor })), payments: [], settlements: [], payouts: [], bankTransactions: [] };
  return { dataset: dataset, invoices: invoices, notes: notes, counts: { rows: lines.length - 1, read: invoices.length, amountsRefused: refused.amount, currenciesRefused: refused.currency, rowsNotRead: refused.row, currencies: currencies } };
}
