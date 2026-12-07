// Charged against agreed: the settlement report states what a fee was, and the Fee Preview states what it was expected to
// be. That is the one place in this repository where a figure the seller was charged sits next to a figure that was
// agreed, and the comparison is exact minor units with no table of ours in between.
//
// The agreed side is read by the Fee Preview reader the fee audit already uses, never re-read here. Where no agreed fee is
// stated for a SKU, nothing is compared and the reason is said in words: a missing agreement is never a zero.
import { parseFeePreview, feePreviewLookup } from '../../ingest/feepreview.js';
import { classifyPairDetailed } from '../../ingest/dictionary.js';
import { exponentOrNull, toMinor } from '../../contracts/currency.js';
import { count, agree } from '../../contracts/plural.js';

const cmpStr = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
/* A per-unit figure that both files round to the minor unit can differ by one of them without anyone being charged more. */
const TOLERANCE_MINOR = 1;

/**
 * agreedRateFindings({ parsed, feePreviewText, store }) -> { findings, notEstablished, skus }
 *
 * Per SKU, per currency: the fulfilment fee the report charged per unit, against the fulfilment fee the Fee Preview states
 * per unit. A charge above the agreed figure is reported with the units, both per-unit figures and the money over.
 */
export function agreedRateFindings(input = {}) {
  const parsed = input.parsed;
  const findings = [];
  const notEstablished = [];
  const skus = [];
  if (!parsed || parsed.ok !== true) return { findings, notEstablished, skus };
  const text = input.feePreviewText;
  if (!text) {
    notEstablished.push('no agreed fee is in this source, so the fee charged is not compared to a fee agreed');
    return { findings, notEstablished, skus };
  }
  const preview = parseFeePreview(String(text));
  if (!preview || preview.ok !== true) {
    notEstablished.push('the agreed fee file could not be read, so the fee charged is not compared to a fee agreed');
    return { findings, notEstablished, skus };
  }

  /* Units per order item, from the order line that states them. A charge line often carries no quantity of its own, and
     the order line for the same order item states how many units the charge was for; that is the same fallback the fee
     audit uses for its series, and it is the file's own figure, not an assumption. */
  const unitsOfItem = new Map();
  for (const row of parsed.rows) {
    if (classifyPairDetailed(row.amountType, row.desc).cls !== 'item_price') continue;
    if (!Number.isSafeInteger(row.qty) || row.qty <= 0) continue;
    const key = String(row.orderId || '') + '|' + String(row.orderItemCode || '');
    if (key !== '|' && !unitsOfItem.has(key)) unitsOfItem.set(key, row.qty);
  }

  // What the report charged per unit, from its own per-unit fulfilment fee lines.
  const charged = new Map();
  let withoutUnits = 0;
  for (const row of parsed.rows) {
    if (classifyPairDetailed(row.amountType, row.desc).cls !== 'fba_fee') continue;
    const stated = Number.isSafeInteger(row.qty) && row.qty > 0 ? row.qty : null;
    const qty = stated === null ? (unitsOfItem.get(String(row.orderId || '') + '|' + String(row.orderItemCode || '')) || null) : stated;
    if (qty === null) withoutUnits++;
    const currency = row.currency ? String(row.currency).toUpperCase() : '';
    if (exponentOrNull(currency) === null) continue;
    const minor = toMinor(String(row.amount), currency);
    if (minor === null || !qty || minor >= 0) continue; // a positive line is a reversal, not a charge
    const sku = String(row.sku || '');
    const key = sku + '|' + currency;
    if (!charged.has(key)) charged.set(key, { sku: sku, currency: currency, units: 0, minor: 0, lines: 0 });
    const c = charged.get(key);
    c.units += qty; c.minor += -minor; c.lines++;
  }

  let withoutAgreement = 0;
  for (const c of [...charged.values()].sort((a, b) => cmpStr(a.sku, b.sku))) {
    const look = feePreviewLookup(preview, c.sku, { store: input.store });
    if (look.status !== 'found' || look.row.expectedFee == null) { withoutAgreement++; continue; }
    const agreedPerUnit = toMinor(String(look.row.expectedFee), c.currency);
    if (agreedPerUnit === null) { withoutAgreement++; continue; }
    const agreedTotal = agreedPerUnit * c.units;
    const overMinor = c.minor - agreedTotal;
    const chargedPerUnitExact = c.minor % c.units === 0 ? c.minor / c.units : null;
    skus.push({ sku: c.sku, currency: c.currency, units: c.units, chargedMinor: c.minor, agreedMinor: agreedTotal, overMinor: overMinor });
    if (overMinor <= TOLERANCE_MINOR) continue;
    findings.push({
      code: 'CHARGED_ABOVE_AGREED',
      message: 'The report charges ' + count(c.units, 'unit') + ' of the fulfilment fee for ' + c.sku + ' at ' + (chargedPerUnitExact === null ? 'an average of ' : '') + (c.minor / c.units / 100).toFixed(2) + ' per unit and the agreed fee for that SKU is ' + (agreedPerUnit / 100).toFixed(2) + ', so ' + (overMinor / 100).toFixed(2) + ' was charged above the agreed figure.',
      subject: { sku: c.sku, currency: c.currency, units: c.units, chargedMinor: c.minor, agreedPerUnitMinor: agreedPerUnit, chargedPerUnitMinor: chargedPerUnitExact, agreedMinor: agreedTotal, lines: c.lines },
      differenceMinor: overMinor
    });
  }
  if (withoutAgreement) notEstablished.push(count(withoutAgreement, 'SKU') + ' ' + agree(withoutAgreement, 'is', 'are') + ' charged a fulfilment fee in this source and no agreed fee is stated for ' + agree(withoutAgreement, 'it', 'them') + ', so nothing is compared for ' + agree(withoutAgreement, 'it', 'them'));
  if (charged.size && preview.expectedFeeColumn === null) notEstablished.push('the agreed fee file states no expected fulfilment fee per unit, so no charge is compared with an agreed fee');
  if (withoutUnits) notEstablished.push(count(withoutUnits, 'fulfilment fee line') + ' ' + agree(withoutUnits, 'states', 'state') + ' no quantity and no order line in the same file states one, so the fee per unit is not compared with the agreed fee for ' + agree(withoutUnits, 'it', 'them'));
  return { findings: findings, notEstablished: notEstablished, skus: skus };
}
