// The layer for marketplaces other than the US, built only from R's data (eu-data.js) and R's strings.
// Rules: never show another store's document list as this store's; never one deadline; every statement
// is from a forum post under an Amazon-labelled handle, so the seller is told to confirm in Seller
// Central; a rule resting on one post carries the single-source flag. Nothing is worded "Amazon says".
import { EU_CHECKLISTS, SELLER_STRINGS, FEE_EVENTS } from './eu-data.js';
import { clean } from './text.js';
import { windowCandidates, windowVerdict, windowBlock, fillString } from './windows.js';
import { aprlNotice } from './aprl.js';

export const EU_STORES = ['ES', 'DE', 'IT', 'FR', 'UK'];
/** US pack id -> the EU claim types R researched, as named in claim-windows-eu.json. */
const PACK_WINDOWS = {
  'us-fba-warehouse-lost-damaged': ['lost-damaged'],
  'us-fba-customer-return-not-received': ['customer-return'],
  'us-removal-order-discrepancy': ['removal-in-transit', 'removal-other'],
  'us-inbound-shipment-discrepancy': ['inbound'],
  'us-safet-seller-fulfilled': ['safet'],
};
/** US pack id -> the claimType under which R's EU checklist entries (and their windowStatusReason) are filed. */
const ENTRY_TYPE = {
  'us-fba-warehouse-lost-damaged': 'fba-warehouse-lost-damaged',
  'us-fba-customer-return-not-received': 'fba-customer-return-not-received',
  'us-removal-order-discrepancy': 'us-removal-order-discrepancy (EU)',
  'us-inbound-shipment-discrepancy': 'us-inbound-shipment-discrepancy (EU)',
  'us-safet-seller-fulfilled': 'safet-seller-fulfilled',
};
const NOT_PUBLISHED_KEY = (id) => String(id).replace(/^us-/, '');
const S = SELLER_STRINGS;

const entry = (type, market) => EU_CHECKLISTS.checklists.find((c) => c.claimType === type && c.marketplace === market);
const arr = (x) => (Array.isArray(x) ? x : []);

function documentLines(id, market) {
  const out = { lines: [], sourced: false };
  // No document list, action or day count for a store where we hold no Amazon page that says it, whatever the source label says (claims policy refusal 5).
  // The forum-post material stays in the candidate window lines above, each labelled with its source kind. It is never a checklist row.
  if (EU_STORES.includes(String(market).toUpperCase())) return out;
  if (id === 'us-safet-seller-fulfilled') {
    const c = entry('safet-seller-fulfilled', market);
    const docs = c ? [...arr(c.required), ...arr(c.recommendedEvidence ?? c.evidence)] : [];
    if (!docs.length) return out;
    out.sourced = true;
    out.lines.push(S.forumSourceLine.replace('{date}', c.window?.[0]?.date ?? ''));
    if (c.route) out.lines.push('Route: ' + clean(c.route, 400));
    out.lines.push('Documents: ' + docs.map((d) => clean(d, 200)).join('; '));
    if (arr(c.actions).length) out.lines.push('Actions: ' + c.actions.map((d) => clean(d, 200)).join('; '));
    if (arr(c.notEligible).length) out.lines.push('Not eligible: ' + c.notEligible.map((d) => clean(d, 200)).join('; '));
    out.lines.push(S.documentsRequiredNotSufficient);
  } else if (id === 'us-inbound-shipment-discrepancy') {
    const uk = entry('us-inbound-shipment-discrepancy (EU)', 'UK');
    const docs = arr(uk?.required);
    if (docs.length) {
      out.sourced = true;
      out.lines.push(`Documents (UK-sourced, unconfirmed for Amazon.${market.toLowerCase()}): ` + docs.map((d) => clean(typeof d === 'string' ? d : d?.text ?? '', 200)).join('; '));
      out.lines.push(S.documentsRequiredNotSufficient);
    }
  }
  return out;
}

/** The whole non-US block for one finding. `asOf` and the anchor date come from the caller. */
export function euLayer(finding, market, opts = {}) {
  const f = finding ?? {};
  const m = String(market ?? '').toUpperCase();
  const id = f.checklistId ?? opts.packId ?? null;
  const lines = []; const flags = []; let verdict = null; let cands = [];
  const types = PACK_WINDOWS[id] ?? [];
  let reasonShown = false;
  for (const t of types) {
    const c = windowCandidates(t, m);
    if (!c.length) continue;
    // Claims policy (refusal 5): for these stores we have not confirmed any deadline. No verdict, no countdown, no "possibly expired".
    // The candidate windows above are what Amazon's own pages and posts said, side by side; whether any applies is for Seller Central to say.
    const v = { state: 'unknown', perCandidate: c.map((x) => ({ id: x.id, status: 'unknown' })) };
    if (types.length > 1) lines.push(`Window for ${t}:`);
    // The caveat comes first, so no number is read before it. Each candidate then names its source and its weakness in the one line.
    lines.push('We have not confirmed your deadline for this claim. Check Seller Central before you file or drop it.');
    lines.push(windowBlock(c, null)[0]);
    // R's sentence for how settled these windows are, shown whole once per finding; a missing sentence is said, never skipped.
    if (!reasonShown) { reasonShown = true; const why = entry(ENTRY_TYPE[id], m)?.windowStatusReason; lines.push(why ? `Why these windows are read this way: ${why}` : 'We hold no explanation for how settled these windows are, so treat none of them as your deadline.'); }
    for (const x of c) {
      const kind = x.sourceKind || 'a source we could not classify';
      lines.push(`${x.otherStore ? `Amazon.${String(x.sourceStore).toLowerCase()}, not your store: ` : ''}${x.text} (${kind}, ${x.sourceDate}). This is not a confirmed Amazon deadline. ${x.source}`.trim());
    }
    cands = cands.concat(c); verdict = v;
  }
  if (id === 'us-safet-seller-fulfilled') {
    const a = aprlNotice(f, m);
    if (a) { lines.push(...a.lines, `${S.singleSource.badge}: ${S.singleSource.tooltip} (${a.source})`); flags.push('singleSource:aprl'); }
  }
  const docs = id ? documentLines(id, m) : { lines: [], sourced: false };
  lines.push(...docs.lines);
  const npKey = id ? NOT_PUBLISHED_KEY(id) : null;
  const np = S.notPublished;
  if (npKey && !docs.sourced) lines.push(fillString(np.perClaim[npKey] ?? np.default, { mk: m.toLowerCase() }));
  if (['D3', 'D9'].includes(f.rule) && m === 'DE') {
    lines.push(S.certifiedDimensionsDE.line, `${S.singleSource.badge}: ${S.singleSource.tooltip} (${S.certifiedDimensionsDE.source})`);
    flags.push('singleSource:certifiedDimensionsDE');
  }
  return { market: m, hasDocuments: !!docs.sourced, windows: cands, verdict, lines: lines.map((x) => clean(x, 900)), flags, provenanceCaveat: clean(EU_CHECKLISTS.provenanceCaveat ?? '', 600) };
}

/** D6: the researched surcharge changes for the finding's marketplace. A published change, not a claim. */
export function surchargeEvents(market, data = FEE_EVENTS) {
  const m = String(market ?? '').toUpperCase();
  return arr(data?.events).filter((e) => arr(e.feeTypes).includes('fuel_logistics_surcharge') && arr(e.marketplaces).includes(m))
    .map((e) => ({ date: e.date, scope: clean(e.scope, 200), what: clean(e.what, 300), ratePct: e.ratePct ?? null, previousRatePct: e.previousRatePct ?? null, sources: arr(e.sources).map((x) => clean(x, 300)) }));
}
export function surchargeLines(market) {
  const ev = surchargeEvents(market);
  if (!ev.length) return ['We have no researched surcharge schedule for this marketplace.'];
  return ['Published surcharge changes found for this marketplace (a published change, not a claim):', ...ev.map((e) => `- from ${e.date}: ${e.what} (${e.scope}) ${e.sources[0] ?? ''}`.trim())];
}
