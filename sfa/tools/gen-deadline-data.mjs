// Generates src/data/claim-windows-data.js and src/data/fee-calendar-data.js from the research artifacts.
// Sources: sfa/src/rulepack/packs/us/claim-windows.json, docs/research/data/claim-windows-eu.json, docs/research/data/fee-change-events.json.
// Run: node tools/gen-deadline-data.mjs   (writes the two files; test/h-deadlines/data-sync.test.js re-runs build() and compares).
// Text, dates and URLs are copied from the research files, never retyped. Only the structure (days, months, anchor, condition) is added here.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const ROOT = fileURLToPath(new URL('../', import.meta.url));
const rd = (p) => JSON.parse(readFileSync(ROOT + p, 'utf8'));
const rdr = (p) => JSON.parse(readFileSync(ROOT + '../' + p, 'utf8'));

export const ANCHORS = {
  fee_charged: { inFile: true, where: 'posted-date of the fee row', note: 'Assumes the settlement posted-date is the date Amazon calls "the date the fee was charged".' },
  refund_charged: { inFile: true, where: 'posted-date of the refund row (date_customer_refunded_or_replaced, refund_charged_date, refund_date)' },
  refund_or_replacement: { inFile: true, where: 'posted-date of the refund row (date_customer_refunded_or_replaced, refund_charged_date, refund_date)' },
  later_of_return_delivery_and_refund: { inFile: false, where: 'the return delivery date is not in a settlement file' },
  loss_reported: { inFile: false, where: 'the date the loss or damage appears in your reports is in the Inventory Ledger, not in a settlement file' },
  event_date: { inFile: false, where: 'the event date is in the Inventory Ledger, not in a settlement file' },
  shipment_created: { inFile: false, where: 'the removal or inbound shipment creation date is not in a settlement file' },
  delivered_back: { inFile: false, where: 'the date a removal shipment was delivered back is not in a settlement file' },
  delivered_or_lost: { inFile: false, where: 'the date a removal shipment was delivered or lost is not in a settlement file' },
  fc_delivery: { inFile: false, where: 'the verified delivery date at the fulfilment centre is not in a settlement file' },
  shipment_closed: { inFile: false, where: 'the date an inbound shipment closed is not in a settlement file' },
  unstated: { inFile: false, where: 'the source does not say what the window is measured from' },
};

function build() {
  const us = rd('src/rulepack/packs/us/claim-windows.json');
  const eu = rdr('docs/research/data/claim-windows-eu.json');
  const usW = Object.fromEntries(us.windows.map((w) => [w.id, w]));
  const usCand = (id, i, extra) => { const c = usW[id].candidates[i]; return { ...extra, publishedOn: c.publishedOn, sourceUrls: c.sourceUrls, authoredByAmazon: c.authoredByAmazon, text: c.text }; };
  const out = [];
  const add = (e) => out.push(e);
  // ---- US (pack us/claim-windows.json) ----
  // The pack says the status is agreed, but the 90 days was read from a search excerpt of an undated help page and no quoted sentence confirms it (docs/research/claim-ids-by-rule.md). The engine states that weaker status; packStatus keeps what the pack says.
  add({ claimType: 'fee-weight-dimensions', marketplace: 'US', status: 'excerpt_unquoted', packStatus: usW['us-fba-fee-itemised-weight-dimensions'].status, packId: 'us-fba-fee-itemised-weight-dimensions',
    candidates: [{ id: 'us-fee-90', days: 90, anchor: 'fee_charged', publishedOn: 'undated help page', sourceUrls: usW['us-fba-fee-itemised-weight-dimensions'].sourceUrls, authoredByAmazon: true, text: usW['us-fba-fee-itemised-weight-dimensions'].startsFrom }] });
  add({ claimType: 'referral-dispute', marketplace: 'US', status: 'no_window_stated', packId: 'us-referral-fee-dispute', candidates: [], notes: usW['us-referral-fee-dispute'].notes, sourceUrls: usW['us-referral-fee-dispute'].sourceUrls });
  add({ claimType: 'lost-damaged', marketplace: 'US', status: 'conflict', heldReason: 'HELD_CLAIM_WINDOW_CONFLICT', packId: 'us-fba-warehouse-lost-damaged',
    candidates: [usCand('us-fba-warehouse-lost-damaged', 0, { id: 'us-ld-60', days: 60, anchor: 'loss_reported' }), usCand('us-fba-warehouse-lost-damaged', 1, { id: 'us-ld-61', days: 61, anchor: 'event_date' })],
    excludedCandidates: [{ ...usCand('us-fba-warehouse-lost-damaged', 2, { months: 18 }), reason: 'Author is a seller handle, not an Amazon account. Shown, never applied.' }] });
  add({ claimType: 'customer-return', marketplace: 'US', status: usW['us-fba-customer-return'].status, packId: 'us-fba-customer-return',
    candidates: [{ id: 'us-cr', minDays: 60, months: 18, anchor: 'refund_or_replacement', publishedOn: 'undated help page', sourceUrls: usW['us-fba-customer-return'].sourceUrls, authoredByAmazon: true, text: usW['us-fba-customer-return'].startsFrom }] });
  add({ claimType: 'inbound', marketplace: 'US', status: 'single_source', packId: 'us-fba-shipment-to-amazon',
    candidates: [{ id: 'us-in-9m', months: 9, anchor: 'shipment_closed', publishedOn: '2026-08-13', sourceUrls: usW['us-fba-shipment-to-amazon'].sourceUrls, authoredByAmazon: true, text: usW['us-fba-shipment-to-amazon'].startsFrom }] });
  add({ claimType: 'removal', marketplace: 'US', status: 'conflict', heldReason: 'HELD_CLAIM_WINDOW_CONFLICT', packId: 'us-fba-removal',
    candidates: [usCand('us-fba-removal', 0, { id: 'us-rm-18m', months: 18, anchor: 'delivered_or_lost' }),
      usCand('us-fba-removal', 1, { id: 'us-rm-transit', minDays: 15, maxDays: 75, anchor: 'shipment_created', condition: 'item lost in transit' }),
      usCand('us-fba-removal', 1, { id: 'us-rm-other', days: 60, anchor: 'delivered_back', condition: 'other removal claims' })] });
  add({ claimType: 'safet', marketplace: 'US', status: 'conflict', heldReason: 'HELD_CLAIM_WINDOW_CONFLICT', packId: 'us-safet-seller-fulfilled',
    candidates: [usCand('us-safet-seller-fulfilled', 0, { id: 'us-st-30', days: 30, anchor: 'later_of_return_delivery_and_refund', validFrom: '2026-02-16' }), usCand('us-safet-seller-fulfilled', 1, { id: 'us-st-60', days: 60, anchor: 'refund_charged' })] });
  // ---- EU / UK (docs/research/data/claim-windows-eu.json: flat candidates, each with sourceStore and shownFor) ----
  const AK = { date_reported_lost_or_damaged: 'loss_reported', date_customer_refunded_or_replaced: 'refund_or_replacement', removal_shipment_creation_date: 'shipment_created', removal_delivered_back_date: 'delivered_back', verified_delivery_date_at_fulfilment_centre: 'fc_delivery', refund_charged_date: 'refund_charged', later_of_return_delivered_or_refund_notice: 'later_of_return_delivery_and_refund', event_date: 'event_date', refund_date: 'refund_or_replacement' };
  const euC = (c) => ({ id: c.id, marketplace: c.sourceStore, publishedOn: c.sourceDate, sourceUrls: [c.source], authoredByAmazon: false, sourceKind: c.sourceKind, text: c.text, anchor: AK[c.anchor] ?? 'unstated',
    ...(c.maxMonths != null ? { months: c.maxMonths } : { days: c.maxDays }), ...(c.minDays ? { minDays: c.minDays } : {}), ...(c.note ? { note: c.note } : {}) });
  const types = { 'lost-damaged': ['lost-damaged'], 'customer-return': ['customer-return'], removal: ['removal-in-transit', 'removal-other'], inbound: ['inbound'], safet: ['safet'] };
  for (const [claimType, srcTypes] of Object.entries(types)) for (const m of ['UK', 'DE', 'ES', 'IT', 'FR']) {
    const own = eu.candidates.filter((c) => srcTypes.includes(c.claimType) && c.sourceStore === m);
    const other = eu.candidates.filter((c) => srcTypes.includes(c.claimType) && c.sourceStore !== m && c.shownFor.includes(m));
    if (!own.length && !other.length) continue;
    const conflict = srcTypes.length === 1 && own.length > 1 && new Set(own.map((c) => (c.maxMonths != null ? c.maxMonths + 'm' : c.maxDays + 'd'))).size > 1;
    const supersededNote = own.some((c) => /superseded/i.test(c.note ?? '')) || (own.length === 1 && other.some((c) => /conflict/i.test(c.note ?? '')));
    const status = !own.length ? 'not_published' : conflict ? 'conflict' : supersededNote ? 'single_source_may_be_superseded' : 'single_source';
    add({ claimType, marketplace: m, status, ...(conflict ? { heldReason: 'HELD_CLAIM_WINDOW_CONFLICT' } : {}), candidates: own.map(euC), ...(other.length ? { otherMarketplaceCandidates: other.map(euC) } : {}),
      notes: [...own, ...other].map((c) => c.note).filter(Boolean), ...(!own.length ? { notFound: Object.entries(eu.notFound).filter(([k]) => k.toLowerCase().includes(m.toLowerCase()) || k.toLowerCase().includes(claimType.split('-')[0])).map(([, v]) => v) } : {}) });
  }
  return { schema: 'sfa-claim-windows/1', accessedOn: eu.accessedOn, sources: ['sfa/src/rulepack/packs/us/claim-windows.json (accessed ' + us.accessedOn + ')', 'docs/research/data/claim-windows-eu.json (accessed ' + eu.accessedOn + ')'], anchors: ANCHORS, windows: out };
}
// For an event whose published amounts sit in rate-pack tables (kind amount_table with previousAmountsIn), the range of per-tier percentage steps from the previous
// pack to the new pack, per marketplace. Derived here from the packs so the engine can tell a step no tier can explain from one it cannot place (no size tier in a settlement).
const PACK_MARKET = { us: 'US', uk: 'UK', de: 'DE', fr: 'FR', it: 'IT', es: 'ES' };
function feeMap(packId) {
  const d = rd(`src/rulepack/packs/${packId}.json`); const out = new Map();
  for (const t of d.tiers ?? []) { if (Array.isArray(t.feeBands)) t.feeBands.forEach((b, i) => out.set(`${t.name}#${i}`, b.fee)); else if (typeof t.fee === 'number') out.set(`${t.name}#0`, t.fee); }
  return out;
}
function derivedStepRange(pub) {
  if (pub?.kind !== 'amount_table' || !pub.previousAmountsIn?.length || pub.previousAmountsIn.length !== pub.amountsIn?.length) return null;
  const by = {};
  pub.amountsIn.forEach((newId, i) => {
    const mk = PACK_MARKET[newId.split('/')[0]]; const nw = feeMap(newId), pv = feeMap(pub.previousAmountsIn[i]);
    for (const [k, v] of nw) { const o = pv.get(k); if (typeof o !== 'number' || o <= 0 || v === o) continue; const pct = (v / o - 1) * 100; const r = (by[mk] ??= { minPct: Infinity, maxPct: -Infinity, changedBands: 0 }); r.minPct = Math.min(r.minPct, pct); r.maxPct = Math.max(r.maxPct, pct); r.changedBands++; }
  });
  for (const r of Object.values(by)) { r.minPct = Math.round(r.minPct * 100) / 100; r.maxPct = Math.round(r.maxPct * 100) / 100; }
  return { basis: 'per tier and weight band, new pack fee over previous pack fee, from the packs named in published.amountsIn and previousAmountsIn', byMarketplace: by };
}
function buildCalendar() {
  const ev = rdr('docs/research/data/fee-change-events.json');
  const events = ev.events.map((e) => { const r = derivedStepRange(e.published); return r ? { ...e, derivedStepRange: r } : e; });
  return { schema: 'sfa-fee-calendar/1', accessedOn: ev.accessedOn, howToUse: ev.howToUse, events };
}
export { build, buildCalendar };
const head = (src) => `// GENERATED by tools/gen-deadline-data.mjs from ${src}. Do not edit by hand; test/h-deadlines/data-sync.test.js fails if this drifts.\n`;
export const render = () => ({
  'src/data/claim-windows-data.js': head('the US claim-windows pack and docs/research/data/claim-windows-eu.json') + 'export const CLAIM_WINDOW_DATA = ' + JSON.stringify(build(), null, 1) + ';\n',
  'src/data/fee-calendar-data.js': head('docs/research/data/fee-change-events.json') + 'export const FEE_CALENDAR = ' + JSON.stringify(buildCalendar(), null, 1) + ';\n',
});
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) for (const [f, t] of Object.entries(render())) { writeFileSync(ROOT + f, t); console.log('wrote', f, t.length); }
