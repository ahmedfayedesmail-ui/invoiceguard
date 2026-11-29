import { PACKS } from './rules.js';

/**
 * Which document an operation needs, and which Member State's rules govern it.
 *
 * The failure this module exists to prevent is a false defect report: a rule that cannot decide must
 * say "cannot decide" and stay silent on defect. Every decision names the case id and the article it
 * comes from, and the case id is read out of the country's rule pack, so a decision that has no
 * sourced case in the pack cannot be produced at all.
 *
 * Model (per the v0.4 duty maps, docs/research/seller-problems.md):
 *  - document type is a per-document fact with per-type field sets: 'full', 'simplified' (ES art. 7),
 *    'kleinbetrag' (DE para. 33 UStDV). A boolean is not enough: the Spanish reduced form still needs
 *    a number and the issuer's tax id, the German small-invoice form needs neither.
 *  - the governing law is a per-document fact, never a per-marketplace default: the marketplace a
 *    sale was made on says nothing about which Member State's invoicing rules apply. It defaults to
 *    the issuer's Member State, which is also where para. 14(7) s.1 and s.3 UStG send a
 *    reverse-charge or OSS supply back to, and an explicit field on the document always wins.
 *  - the duty itself is per-country: Spain requires an invoice for every operation and only the type
 *    changes; Germany has no invoice duty at all on a supply to a consumer.
 */

export const DOC_TYPES = ['full', 'simplified', 'kleinbetrag'];
export const EU = new Set(['AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'HU', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK']);

const up = (v) => (typeof v === 'string' && v.trim() ? v.trim().toUpperCase() : null);
const num = (v) => { if (v === null || v === undefined || v === '') return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
const money = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Buyer status, from the report's is-business-order column and nothing else. */
export function buyerStatus(order = {}) {
  if (order.buyerIsBusiness === true) return 'business';
  if (order.buyerIsBusiness === false) return 'consumer';
  return 'unknown';
}

/** The order fields the duty maps read. One place, so the pipeline and the tests cannot drift apart. */
export function orderFromShipment(s = {}, seller = {}) {
  return {
    buyerIsBusiness: s.isBusiness,
    buyerIsLegalPerson: s.buyerIsLegalPerson ?? null,
    amountIncl: s.incl,
    currency: s.currency,
    shipFromCountry: s.shipFromCountry,
    shipToCountry: s.shipCountry,
    sellerCountry: seller.country ?? null,
    governingLaw: seller.governing_law ?? s.governingLaw ?? null,
    goodsMainlyForBusinessUse: s.goodsMainlyForBusinessUse ?? null,
    reverseCharge: s.reverseCharge ?? null,
    documentType: s.requestedDocumentType ?? null,
  };
}

/**
 * Which Member State's invoicing rules govern this document.
 * An explicit per-document value always wins. Otherwise it is the Member State where the issuer is
 * established: that is the general rule, and para. 14(7) s.1 and s.3 UStG keep a reverse-charge or
 * OSS supply there too. The marketplace is never consulted.
 */
export function resolveGoverningLaw(order = {}) {
  const explicit = up(order.governingLaw);
  if (explicit) return { law: explicit, basis: 'the document records the Member State whose rules govern it', source: 'document' };
  const seller = up(order.sellerCountry);
  if (!seller) return { law: null, basis: 'no establishment country is recorded for the seller, so no Member State\'s invoicing rules can be selected', source: 'missing' };
  return { law: seller, basis: 'the Member State where the issuer is established (para. 14(7) s.1 and s.3 UStG keep a reverse-charge or OSS supply there too)', source: 'seller' };
}

const base = (law, rule, extra) => ({
  law: law.law ?? null, lawBasis: law.basis, mapped: true, rule: rule?.id ?? null,
  decided: false, required: null, documentType: null, allowed: [], caseId: null, basis: null,
  reason: '', bars: [], cannotDecide: null, ...extra,
});
const unmapped = (law, why) => ({
  law: law.law ?? null, lawBasis: law.basis, mapped: false, rule: null, decided: null, required: null,
  documentType: 'full', allowed: ['full'], caseId: null, basis: null, cannotDecide: null,
  reason: `No duty map is written for ${law.law ?? 'this document'} (${why}), so no claim is made about which document type the law requires. The full invoice is issued, as before.`,
  bars: [],
});
const caseOf = (rule, id) => rule.machine.cases?.[id] ?? null;
const barBasis = (machine, id) => machine?.bars?.[id]?.basis ?? null;

/** Decide the document for one operation. */
export function documentDuty(order = {}, { packs = PACKS } = {}) {
  const law = resolveGoverningLaw(order);
  if (!law.law) return unmapped(law, 'the seller has no establishment country');
  const pack = packs[law.law];
  const rule = pack?.rules.find(r => r.topic === 'document-type' && r.machine?.cases);
  if (!rule) return unmapped(law, `no duty map in the ${law.law} rule pack`);
  if (law.law === 'ES') return esDuty(order, rule, law);
  if (law.law === 'DE') return deDuty(order, rule, law);
  return unmapped(law, `no duty map is written for ${law.law}`);
}

const sentence = (t) => (typeof t === 'string' && t ? t.charAt(0).toUpperCase() + t.slice(1) : t);
/** The plain-language reason a decision could not be made. Used for the hold message too. */
export const cannotReason = (duty) => duty?.cannotDecide ? `Cannot decide ${String(duty.cannotDecide.question).replace(/\s*\?$/, '')}. ${sentence(duty.cannotDecide.why)}` : duty?.reason ?? '';
const cannot = (law, rule, extra, question, why, caseId = null) => base(law, rule, {
  ...extra, caseId, basis: caseId ? caseOf(rule, caseId)?.basis ?? null : null,
  cannotDecide: { question, why, rule: rule.id },
  reason: `Cannot decide ${String(question).replace(/\s*\?$/, '')}. ${sentence(why)}`,
});

// ---------------------------------------------------------------- Spain

/**
 * RD 1619/2012 arts. 4, 6 and 7. A simplified invoice is permitted up to 400 EUR VAT included on any
 * operation (art. 4.1.a) and up to 3.000 EUR on a retail sale to a final consumer (art. 4.2.a), and is
 * barred whatever the amount on the four categories of art. 4.4. The tests are on the VAT-included
 * amount: both ceilings say "Impuesto sobre el Valor Añadido incluido".
 */
function esDuty(order, rule, law) {
  const m = rule.machine, status = buyerStatus(order), incl = num(order.amountIncl);
  const bars = esBars(order, m, status);
  const facts = { buyerStatus: status, amountIncl: incl, amountTest: 'vatIncluded', required: true, bars };
  if (status === 'unknown') return cannot(law, rule, facts, 'whether the buyer is a business or a final consumer', 'the report\'s is-business-order column is empty for this order, and the two ceilings apply to different buyers', 'ESD-04');
  if (incl == null) return cannot(law, rule, facts, 'the VAT-included total of the operation', 'both ceilings are stated on the VAT-included amount and no VAT-included amount was found on the order');
  const applied = bars.filter(b => b.status === 'applies');
  const unknown = bars.filter(b => b.status === 'unknown');
  const ceiling = m.ceilings ?? { general: 400, retail: 3000 };

  if (status === 'business') {
    const c = caseOf(rule, 'ESD-04');
    const simplifiedStillPermitted = !applied.length && incl <= ceiling.general;
    return base(law, rule, {
      ...facts, decided: true, required: true, documentType: 'full', allowed: simplifiedStillPermitted ? ['full', 'simplified'] : ['full'],
      caseId: 'ESD-04', basis: c?.basis ?? null,
      reason: `The buyer is a business, so the full invoice of art. 6 is the document: it must carry the buyer's name, tax id and address, which the buyer needs to deduct the tax.${simplifiedStillPermitted ? ' Art. 4.1.a would also permit a simplified invoice at this amount, but this engine issues the full one for a business order.' : ''}`,
    });
  }
  if (applied.length) {
    const b = applied[0], c = caseOf(rule, b.case);
    return base(law, rule, {
      ...facts, decided: true, required: true, documentType: 'full', allowed: ['full'],
      caseId: b.case, basis: c?.basis ?? b.basis ?? null,
      reason: `A simplified invoice is barred for this operation whatever the amount: ${b.why} (${b.basis}). The full invoice of art. 6 is required.`,
    });
  }
  if (unknown.length) return cannot(law, rule, facts, unknown[0].question, unknown[0].why, unknown[0].case);

  if (incl <= ceiling.general) {
    const c = caseOf(rule, 'ESD-01');
    return base(law, rule, {
      ...facts, decided: true, required: true, documentType: 'simplified', allowed: ['full', 'simplified'],
      caseId: 'ESD-01', basis: c?.basis ?? null,
      reason: `The VAT-included amount is ${money(incl)} EUR, which does not exceed the ${ceiling.general} EUR ceiling of art. 4.1.a, so a simplified invoice is permitted.`,
    });
  }
  if (incl <= ceiling.retail) {
    if (order.goodsMainlyForBusinessUse === true) {
      const c = caseOf(rule, 'ESD-05');
      return base(law, rule, {
        ...facts, decided: true, required: true, documentType: 'full', allowed: ['full'],
        caseId: 'ESD-05', basis: c?.basis ?? null,
        reason: `The goods are mainly for business or professional use by their objective characteristics, packaging, presentation or state of preservation, so the sale is not a retail sale and the ${ceiling.retail} EUR ceiling of art. 4.2.a does not apply. The full invoice of art. 6 is required.`,
      });
    }
    if (order.goodsMainlyForBusinessUse === false) {
      const c = caseOf(rule, 'ESD-02');
      return base(law, rule, {
        ...facts, decided: true, required: true, documentType: 'simplified', allowed: ['full', 'simplified'],
        caseId: 'ESD-02', basis: c?.basis ?? null,
        reason: `A retail sale to a final consumer at ${money(incl)} EUR VAT included, within the ${ceiling.retail} EUR ceiling of art. 4.2.a, so a simplified invoice is permitted.`,
      });
    }
    return cannot(law, rule, facts, 'whether the goods are mainly for business or professional use by their objective characteristics, packaging, presentation or state of preservation', 'art. 4.2.a refuses the retail label to such goods, and the product data that test needs (characteristics, packaging, presentation, state of preservation) is not on the order. Reporting either document as defective on a guess is the error this branch exists to prevent.', 'ESD-05');
  }
  const c = caseOf(rule, 'ESD-03');
  return base(law, rule, {
    ...facts, decided: true, required: true, documentType: 'full', allowed: ['full'],
    caseId: 'ESD-03', basis: c?.basis ?? null,
    reason: `The VAT-included amount is ${money(incl)} EUR, above the ${ceiling.retail} EUR retail ceiling, so the full invoice of art. 6 is required.`,
  });
}

/**
 * The art. 4.4 gate. Each bar is 'applies', 'not_applicable' or 'unknown'; a bar that cannot be
 * decided from the order data stays 'unknown' and stops the simplified route rather than being
 * guessed away. The bars only ever forbid a simplified invoice - a full invoice is never barred.
 */
function esBars(order, m, status) {
  const from = up(order.shipFromCountry), to = up(order.shipToCountry);
  const sellerInES = up(order.sellerCountry) === 'ES';
  const out = [];
  const bar = (id, s, why, question) => out.push({ id, status: s, case: m.bars?.[id]?.case ?? 'ESD-07', basis: barBasis(m, id), why, ...(question ? { question } : {}) });

  let intra;
  if (typeof order.intraEuGoodsSupply === 'boolean') intra = order.intraEuGoodsSupply ? 'applies' : 'not_applicable';
  else if (from && to) intra = from !== to && EU.has(from) && EU.has(to) ? 'applies' : 'not_applicable';
  else if (to && !EU.has(to)) intra = 'not_applicable';
  else intra = 'unknown';
  bar('intra-eu-goods', intra,
    intra === 'applies' ? `the goods move from ${from} to ${to}, which is an intra-EU supply of goods (art. 25 LIVA)`
      : intra === 'not_applicable' ? (from && to ? `the goods do not move between two Member States (${from} to ${to})` : 'this is not an intra-EU supply of goods')
        : 'the report does not say where the goods were dispatched from, so an intra-EU supply of goods cannot be ruled out',
    intra === 'unknown' ? 'where were the goods dispatched from, and to which Member State?' : null);

  const a68 = typeof order.art68TresA === 'boolean' ? (order.art68TresA ? 'applies' : 'not_applicable') : (status === 'consumer' ? 'not_applicable' : 'unknown');
  bar('art-68-tres-a', a68,
    a68 === 'applies' ? 'the operation is one of the art. 68.Tres.a) supplies'
      : a68 === 'not_applicable' ? 'the art. 68.Tres.a) supplies are supplies to a taxable person, and this buyer is a final consumer'
        : 'the order does not say whether it is one of the art. 68.Tres.a) supplies',
    a68 === 'unknown' ? 'is this operation one of the supplies listed in art. 68.Tres.a) LIVA?' : null);

  // art. 4.4.c needs the supplier NOT established in Spain and a buyer who is the taxable person, so a
  // Spanish-established issuer or a final consumer settles it without the reverse-charge data.
  const rc = status === 'consumer' || sellerInES ? 'not_applicable'
    : typeof order.reverseCharge === 'boolean' ? (order.reverseCharge ? 'applies' : 'not_applicable')
      : 'unknown';
  bar('reverse-charge-by-buyer', rc,
    rc === 'applies' ? 'the buyer invoices the operation under the reverse charge'
      : rc === 'not_applicable' ? (sellerInES ? 'the issuer is established in Spain, which art. 4.4.c requires it not to be' : 'the buyer is a final consumer, so the buyer is not the taxable person')
        : 'the order does not say whether the buyer self-assesses the tax under the reverse charge',
    rc === 'unknown' ? 'does the buyer invoice this operation under the reverse charge?' : null);

  const b2 = typeof order.art2_3_b_b === 'boolean' ? (order.art2_3_b_b ? 'applies' : 'not_applicable') : (status === 'consumer' ? 'not_applicable' : 'unknown');
  bar('art-2-3-b-b', b2,
    b2 === 'applies' ? 'the operation is one of the art. 2.3.b) b\') cases'
      : b2 === 'not_applicable' ? 'the art. 2.3.b) b\') cases are operations of a taxable person, and this buyer is a final consumer'
        : 'the order does not say whether it is one of the art. 2.3.b) b\') cases',
    b2 === 'unknown' ? 'is this operation one of the art. 2.3.b) b\') cases?' : null);
  return out;
}

// ---------------------------------------------------------------- Germany

/**
 * UStG paras. 14(2), 14(7) and UStDV para. 33. The duty hangs on the recipient, not the transaction:
 * an invoice is obligatory for a supply to another entrepreneur for their business and for a supply
 * to a legal person that is not an entrepreneur, and a supply to a consumer carries no obligation at
 * all. The Kleinbetragsrechnung is an option up to 250 EUR on the invoice total, never a duty.
 */
function deDuty(order, rule, law) {
  const m = rule.machine, status = buyerStatus(order), incl = num(order.amountIncl);
  const facts = { buyerStatus: status, amountIncl: incl, amountTest: 'invoiceTotal', required: status === 'business' || order.buyerIsLegalPerson === true };
  if (status === 'unknown') return cannot(law, rule, facts, 'whether the recipient is an entrepreneur, a legal person that is not an entrepreneur, or a consumer', 'the report\'s is-business-order column is empty, and the German duty depends entirely on the recipient', 'DED-01');
  if (incl == null) return cannot(law, rule, facts, 'the invoice total', 'the 250 EUR test of para. 33 UStDV is on the invoice total and no total was found on the order');

  const legalPerson = order.buyerIsLegalPerson === true;
  const required = status === 'business' || legalPerson;
  const dutyCase = required ? (status === 'business' ? 'DED-01' : 'DED-02') : 'DED-03';
  const dc = caseOf(rule, dutyCase);

  const kb = kleinbetragGate(order, m, incl, status);
  const wanted = order.documentType === 'kleinbetrag';
  const out = (extra) => base(law, rule, { ...facts, required, caseId: dutyCase, basis: dc?.basis ?? null, ...extra });

  if (kb.status === 'allowed') {
    return out({
      decided: true, documentType: wanted ? 'kleinbetrag' : 'full', allowed: ['full', 'kleinbetrag'],
      reason: `${required ? `An invoice is obligatory for this recipient (${dc?.basis}).` : 'A supply to a consumer carries no invoice duty, so issuing one is the seller\'s choice (para. 14(2) s.1 UStG).'} The invoice total is within the 250 EUR of para. 33 UStDV and no exclusion applies, so a Kleinbetragsrechnung is available${wanted ? ' and is the form this document uses' : '; this engine issues the full invoice unless the seller asks for the small-invoice form'}.`,
    });
  }
  if (kb.status === 'barred') {
    if (wanted) return cannot(law, rule, facts, 'which document to issue', `the small-invoice form is unavailable for this supply at any amount: ${kb.why} (${kb.basis}), and issuing the full invoice instead would be a different document from the one asked for`, 'DED-06');
    return out({
      decided: true, documentType: 'full', allowed: ['full'],
      reason: `${required ? `An invoice is obligatory for this recipient (${dc?.basis}).` : 'A supply to a consumer carries no invoice duty (para. 14(2) s.1 UStG).'} The small-invoice form is unavailable for this supply at any amount (${kb.why}), so the full invoice is the document.`,
    });
  }
  if (kb.status === 'above') {
    return out({
      decided: true, documentType: 'full', allowed: ['full'],
      reason: `${required ? `An invoice is obligatory for this recipient (${dc?.basis}).` : 'A supply to a consumer carries no invoice duty (para. 14(2) s.1 UStG).'} The invoice total is above the 250 EUR of para. 33 UStDV, so the small-invoice form is not available.`,
    });
  }
  // unknown: only matters if the seller asked for the small form.
  if (wanted) return cannot(law, rule, facts, kb.question, kb.why, 'DED-06');
  return out({
    decided: true, documentType: 'full', allowed: ['full'],
    reason: `${required ? `An invoice is obligatory for this recipient (${dc?.basis}).` : 'A supply to a consumer carries no invoice duty (para. 14(2) s.1 UStG).'} The full invoice is the document; whether the small-invoice form would also be available was not decided (${kb.why}), and it is not needed for a full invoice.`,
  });
}

/** para. 33 UStDV: 250 EUR on the invoice total, and unavailable at any amount under paras. 3c, 6a, 13b. */
function kleinbetragGate(order, m, incl, status) {
  const ceiling = m.kleinbetragCeiling ?? 250;
  if (incl > ceiling) return { status: 'above', why: `the invoice total is ${money(incl)} EUR, above ${ceiling} EUR` };
  const from = up(order.shipFromCountry), to = up(order.shipToCountry);
  const basis = m.kleinbetragBars?.['3c']?.basis ?? 'UStDV para. 33 s.3';
  if (to && !EU.has(to)) return { status: 'barred', why: `the goods are dispatched to ${to}, outside the EU, which is an export under para. 6a UStG`, basis: m.kleinbetragBars?.['6a']?.basis ?? basis };
  if (order.reverseCharge === true) return { status: 'barred', why: 'the recipient owes the tax under para. 13b UStG', basis: m.kleinbetragBars?.['13b']?.basis ?? basis };
  if (!from || !to) return { status: 'unknown', question: 'where were the goods dispatched from and delivered to?', why: 'para. 3c UStG turns on the movement of the goods between Member States, and the report does not give both countries' };
  if (from !== to && EU.has(from) && to === 'DE') return { status: 'barred', why: `the goods move from ${from} into Germany, which is a distance sale under para. 3c UStG`, basis };
  if (from === to && from === 'DE') return { status: 'allowed', why: 'the goods are dispatched and delivered in Germany, so para. 3c does not apply' };
  if (order.reverseCharge == null && status === 'business') return { status: 'unknown', question: 'does the recipient owe the tax under para. 13b UStG?', why: 'a cross-border supply to a business can fall under para. 13b, which bars the small-invoice form at any amount' };
  return { status: 'allowed', why: `no para. 3c, 6a or 13b exclusion applies (${from} to ${to})` };
}

// ---------------------------------------------------------------- numbering

/** Does the law require this document type to carry a number? (A Kleinbetragsrechnung does not.) */
export function numberRequired(law, documentType = 'full', packs = PACKS) {
  const pack = packs[up(law)], rule = pack?.rules.find(r => r.topic === 'numbering' && r.machine);
  return !(rule?.machine.typesWithoutNumber ?? []).includes(String(documentType).toLowerCase());
}

/** The series a document of this type belongs in, per the country's numbering rule. */
export function seriesFor(law, documentType = 'full', kind = 'invoice', packs = PACKS) {
  const pack = packs[up(law)], rule = pack?.rules.find(r => r.topic === 'numbering' && r.machine?.series);
  const s = rule?.machine.series ?? {};
  if (kind === 'rectificativa') return s.rectificativa ?? 'R';
  return s[documentType] ?? (documentType === 'kleinbetrag' ? 'K' : 'A');
}

/**
 * Numbering findings for a set of documents of one seller and one governing law.
 * Spain: separate series per document type in the same calendar year, rectificativas in their own
 * series, consecutive numbering inside each. Germany: one sequential number assigned once and
 * unique, one or more series allowed, no duty to separate them by type, and a Kleinbetragsrechnung
 * carries no number at all, so those documents are left out of every numbering test.
 * A gap is reported as a review item, never as a defect on a document: this engine can burn a
 * number when two runs claim the same upload, and a burned number is not a defective invoice.
 */
export function numberingFindings(docs = [], { law, packs = PACKS } = {}) {
  const pack = packs[up(law)], rule = pack?.rules.find(r => r.topic === 'numbering' && r.machine);
  if (!rule) return { law: up(law), rule: null, findings: [], cannotDecide: [`no numbering rule is written for ${law}`] };
  const m = rule.machine, findings = [];
  const noNumber = new Set(m.typesWithoutNumber ?? []);
  const typeOf = (d) => String(d.documentType ?? 'full').toLowerCase();
  const isRect = (d) => d.kind === 'rectificativa' || d.type === 'rectificativa';
  const seriesOf = (d) => String(d.series ?? (String(d.number ?? '').split('-')[0] || '')).toUpperCase();
  const yearOf = (d) => String(d.issueDate ?? d.number ?? '').slice(0, 4);
  const numbered = docs.filter(d => !noNumber.has(typeOf(d)));

  const seen = new Map();
  for (const d of numbered) {
    const n = String(d.number ?? '').trim();
    if (!n) { findings.push({ level: 'defect', id: 'number_missing', document: null, why: 'a document of a type that must carry a number has none' }); continue; }
    const key = `${d.sellerId ?? ''}|${n}`;
    if (seen.has(key)) findings.push({ level: 'defect', id: 'number_duplicate', number: n, why: `the number ${n} is used twice; para. 14(4) no.4 UStG and art. 6.1.a require a number assigned once inside its series` });
    else seen.set(key, d);
  }

  if (m.separateSeriesPerDocumentType) {
    const expected = m.series ?? {};
    for (const d of numbered) {
      const want = isRect(d) ? (expected.rectificativa ?? 'R') : expected[typeOf(d)];
      if (!want) { findings.push({ level: 'review', id: 'series_undefined', number: d.number ?? null, why: `the ${law} pack declares no series for a ${typeOf(d)} document` }); continue; }
      if (seriesOf(d) && seriesOf(d) !== String(want).toUpperCase()) findings.push({ level: 'defect', id: 'series_for_type', number: d.number ?? null, why: `a ${typeOf(d)} document belongs in series ${want}, not ${seriesOf(d)}` });
    }
    // Two document types sharing one series in the same calendar year.
    const byYear = new Map();
    for (const d of numbered) { const y = yearOf(d), t = isRect(d) ? 'rectificativa' : typeOf(d); if (!byYear.has(y)) byYear.set(y, new Map()); const g = byYear.get(y); if (!g.has(seriesOf(d))) g.set(seriesOf(d), new Set()); g.get(seriesOf(d)).add(t); }
    for (const [y, g] of byYear) for (const [s, types] of g) if (types.size > 1) findings.push({ level: 'defect', id: 'series_shared_by_type', series: s, year: y, why: `${[...types].join(' and ')} documents share series ${s} in ${y}; art. 7.1.a requires separate series when both kinds are issued in the same calendar year` });
  }

  if (m.gapless) {
    const groups = new Map();
    for (const d of numbered) { const n = String(d.number ?? ''); const mm = /^(.*)-(\d+)$/.exec(n); if (!mm) continue; const k = `${yearOf(d)}|${mm[1]}`; if (!groups.has(k)) groups.set(k, []); groups.get(k).push({ d, n: Number(mm[2]) }); }
    for (const [k, list] of groups) {
      const sorted = list.map(x => x.n).sort((a, b) => a - b);
      for (let i = 1; i < sorted.length; i++) if (sorted[i] !== sorted[i - 1] && sorted[i] !== sorted[i - 1] + 1) findings.push({ level: 'review', id: 'series_gap', series: k.split('|')[1], year: k.split('|')[0], why: `numbers ${sorted[i - 1]} and ${sorted[i]} are not consecutive in series ${k.split('|')[1]} (${k.split('|')[0]}); a number may have been burned by a lost upload claim, so check the series in your books` });
    }
  }
  return { law: up(law), rule: rule.id, findings, cannotDecide: [] };
}

/** The state recorded per order for the B2C half of the duty, independent of any Amazon verdict. */
export function dutyStateOf(duty) {
  if (!duty) return { state: 'unknown', note: 'no duty was computed' };
  if (duty.mapped === false) return { state: 'not_mapped', documentType: null, law: duty.law, note: duty.reason };
  if (!duty.decided) return { state: 'cannot_decide', documentType: null, law: duty.law, note: duty.reason, question: duty.cannotDecide?.question ?? null };
  if (duty.required === false) return { state: 'no_duty', documentType: duty.documentType, law: duty.law, note: duty.reason };
  return { state: 'invoice_required', documentType: duty.documentType, law: duty.law, note: duty.reason };
}
