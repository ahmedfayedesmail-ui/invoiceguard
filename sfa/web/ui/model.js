// Pure presentation model for Settlement Fee Auditor v2. No DOM, no I/O, no network.
// It never changes an engine number. It only groups, orders and explains what the engine returned.
import { plural } from './plural.js';
import { validatePack } from '../../src/rulepack.js';
import { clean } from '../../src/export.js';

export const TIERS = {
  confirmed: { rank: 0, label: 'Arithmetic on your rows', meaning: 'The amount is calculated only from rows in your own file, whose lines add up to the total the file states. You can check the sum by hand. It does not show that Amazon was wrong.' },
  needs_review: { rank: 1, label: 'Needs your decision', meaning: 'The amount is arithmetic on your own rows, but one condition needs a person to decide before using it. Counted separately. Never added to confirmed amounts.' },
  estimate: { rank: 2, label: 'Estimate', meaning: 'The amount depends on a number that is not a charge in your file (a Fee Preview estimate, a rate you typed, or a rule pack you loaded). Never added to confirmed amounts.' },
  listing: { rank: 3, label: 'Suspicion to review', meaning: 'A pattern or a list of lines worth a look. No amount is claimed. A person has to decide whether it is a problem.' },
  held: { rank: 4, label: 'Held: do not use yet', meaning: 'The file these rows come from does not add up to its own stated total, or its completeness could not be checked. Shown for information only. Not counted anywhere.' },
};
const STATE_TIER = { claimable: 'confirmed', needs_review: 'needs_review', estimate_only: 'estimate', listing_only: 'listing', unreliable_file: 'held', unverified_file: 'held' };
/** Group of a finding. Reads the gate's claimState. If the engine has not delivered claimState yet (v1 report), a labelled fallback reads the v1 flags. Never decides from the amount. */
export function tierOf(f) {
  if (f.claimState && STATE_TIER[f.claimState]) return STATE_TIER[f.claimState];
  if (f.unreliable || f.unverified) return 'held';
  if (f.rule === 'D4' || f.rule === 'D6' || f.rule === 'D9') return 'estimate';
  if (f.claimable && (f.rule === 'D1' || f.rule === 'D5')) return 'confirmed';
  if (f.rule === 'D1' && f.confidence === 'verify baseline first') return 'needs_review';
  return 'listing';
}
export const isLegacyReport = (r) => !(r && r.totals && r.totals.byCurrency) || !r.findings.every((f) => f.claimState);
/** The one amount a card may show, and what kind it is. */
export function amountOf(f) {
  const t = tierOf(f);
  const kind = { confirmed: 'confirmed', needs_review: 'needs_review', estimate: 'estimate', held: 'held', listing: 'lines' }[t];
  if (f.money != null) return { value: f.money, currency: f.currency ?? '', kind };
  if (f.extraMoney != null) return { value: f.extraMoney, currency: f.currency ?? '', kind: t === 'held' ? 'held' : 'estimate' };
  return null;
}
const CONF_RANK = { consistent: 0, limited: 1, 'estimate-based': 2, 'depends on your inputs': 2, 'depends on your numbers': 2, 'depends on your numbers and the rule pack': 2, pattern: 3, 'listing only': 3, 'verify baseline first': 3 };
export const confidenceRank = (f) => (f.unreliable || f.unverified ? 9 : CONF_RANK[f.confidence] ?? 5);
export const CONFIDENCE_WORDS = { consistent: 'Confidence: steady. The same level held across many lines.', limited: 'Confidence: limited. Few lines support this.', 'estimate-based': 'Confidence: estimate-based.', pattern: 'Confidence: pattern only.', 'listing only': 'Confidence: listing only.', 'verify baseline first': 'Confidence: verify the earlier fee first.', 'depends on your inputs': 'Confidence: depends on the numbers you typed.', 'depends on your numbers': 'Confidence: depends on your own measurements.', 'depends on your numbers and the rule pack': 'Confidence: depends on your measurements and the rule pack.' };
export const confidenceText = (f) => (f.unreliable ? 'Confidence: not reliable. The file does not add up.' : f.unverified ? 'Confidence: not established. Whether the file is complete was not checked.' : CONFIDENCE_WORDS[f.confidence] ?? 'Confidence: ' + clean(f.confidence, 80) + '.');

const abs = (a) => (a ? Math.abs(a.value) : -1);
/** Sort modes: money (largest amount first), importance (group, then amount), confidence (most solid first, then amount), date (earliest first posted). */
export function sortFindings(list, mode) {
  const money = (a, b) => abs(amountOf(b)) - abs(amountOf(a));
  const tie = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const cmp = {
    money: (a, b) => money(a, b) || tie(a, b),
    importance: (a, b) => TIERS[tierOf(a)].rank - TIERS[tierOf(b)].rank || money(a, b) || tie(a, b),
    confidence: (a, b) => confidenceRank(a) - confidenceRank(b) || money(a, b) || tie(a, b),
    date: (a, b) => (a.firstDay ?? '9999') < (b.firstDay ?? '9999') ? -1 : (a.firstDay ?? '9999') > (b.firstDay ?? '9999') ? 1 : money(a, b) || tie(a, b),
  }[mode] ?? ((a, b) => tie(a, b));
  return [...list].sort(cmp);
}

/** Counts per group (counting only) and the engine's own totals. The page never adds money itself.
 * v2: report.totals.byCurrency[cur] = { claimable, needsReview, estimate }, each { money, count }.
 * Legacy report: only totalsByCurrency exists, and it can include Fee Preview estimates, so it is passed through with a warning flag. */
export function summarise(report) {
  const out = {}; for (const k of Object.keys(TIERS)) out[k] = { count: 0, money: null };
  for (const f of report.findings) out[tierOf(f)].count++;
  const legacy = isLegacyReport(report);
  if (!legacy) {
    const map = { confirmed: 'claimable', needs_review: 'needsReview', estimate: 'estimate' };
    for (const [k, key] of Object.entries(map)) { const m = {}; for (const [c, v] of Object.entries(report.totals.byCurrency)) if (v[key] && v[key].count) m[c] = v[key].money; out[k].money = m; }
    // The gate may split claimable into ready and blocked cells ({money, minor, count}). They stay two figures: the page never adds them.
    const cells = (name) => { const m = {}; let n = 0; for (const [c, v] of Object.entries(report.totals.byCurrency)) { const cell = v.claimable?.[name]; if (cell && (cell.count || cell.minor)) { m[c] = cell; n += Number(cell.count ?? 0); } } return { cells: m, count: n }; };
    if (Object.values(report.totals.byCurrency).some((v) => v.claimable && (v.claimable.ready || v.claimable.blocked))) { out.confirmed.split = { ready: cells('ready'), blocked: cells('blocked') }; out.confirmed.money = null; }
    for (const k of ['needs_review', 'estimate']) { const key = map[k]; const m = {}; for (const [c, v] of Object.entries(report.totals.byCurrency)) if (v[key] && (v[key].count || v[key].minor)) m[c] = v[key]; out[k].cells = m; }
  } else out.confirmed.money = null;
  return { tiers: out, legacy, legacyTotals: legacy ? (report.totalsByCurrency ?? {}) : null };
}
export const moneyText = (v, cur) => `${v < 0 ? '-' : ''}${Math.abs(v).toFixed(2)}${cur ? ' ' + cur : ''}`;
export const moneyMap = (m) => { const e = Object.entries(m); return e.length ? e.map(([c, v]) => moneyText(v, c)).join(' · ') : null; };

/** Reasons a person must look at a finding before relying on it. */
export function reviewFlags(f, report) {
  const r = []; const t = tierOf(f);
  for (const x of f.reasons ?? []) r.push(clean(x.text, 400));
  if (t === 'held') r.push('The file behind this finding does not add up to its own total (or its total could not be read). Fix or re-download the file before using anything here.');
  if (!f.reasons?.length && f.confidence === 'verify baseline first') r.push('The earlier fee level is based on very small amounts. Confirm what the fee used to be before relying on this.');
  if (!f.reasons?.length && f.confidence === 'limited') r.push('Only a few lines support this. A longer run of lines would make it more solid.');
  if (t === 'estimate' && !f.reasons?.length) r.push('The amount rests on a number that is not a charge in your settlement file. Check that number yourself.');
  if (t === 'listing') r.push('No amount is claimed. Decide whether these lines are legitimate.');
  if (f.rule === 'D3' || f.rule === 'D6') r.push('This compares against numbers you entered. If they are wrong, so is this.');
  if (f.refsTruncated) r.push(`Only the first ${f.refs.length} of ${f.refsTotal} rows are listed in the evidence file.`);
  if (f.windowNote) r.push(clean(f.windowNote, 400));
  if (f.deadline?.windowPassed) r.push('The window you entered has passed for the first posted date. Ask Amazon whether later rows still count.');
  if (report && report.reliable === false && t !== 'held' && !f.reasons?.length) r.push('Another file you loaded does not add up. Check the "Read this first" notice.');
  return r;
}

/** Plain-language "why did this appear" and "next step". Wording only. No claim that Amazon erred or owes anything. */
export function explain(f) {
  const cur = f.currency ?? '', m = (v) => moneyText(v, cur);
  const sku = clean(f.sku ?? '', 80);
  switch (f.rule) {
    case 'D1': return { why: `For ${sku}, the fee Amazon charged per unit was about ${m(f.baselinePerUnit)} in the earlier lines and about ${m(f.newPerUnit)} from ${f.firstDay} onward. That is ${m(f.deltaPerUnit)} more per unit, on ${plural(f.units, 'unit')} in ${plural(f.orders, 'order')}.`, next: 'Check the size and weight Amazon holds for this product. If they look right, ask Seller Support how this fee was calculated, and attach the case text and the evidence file.' };
    case 'D4': return { why: `The latest charged fee for ${sku} is ${m(f.newPerUnit)} per unit. The Fee Preview you loaded expects ${m(f.baselinePerUnit)}. The gap is ${m(f.deltaPerUnit)} per unit.`, next: 'Download a fresh Fee Preview (it can be up to 72 hours old) and run the check again. If the gap stays, ask Seller Support which figure applies.' };
    case 'D5': return { why: `For ${sku}, commission divided by item price moved to a new level from ${f.firstDay} while the item price stayed in a similar range. ${clean(f.title, 200)}.`, next: 'Check the product category and price band for this SKU. Referral rates depend on both. If neither changed, ask Seller Support about the rate.' };
    case 'D3': return { why: `The Fee Preview dimensions or weight for ${sku} differ from the ones you entered by more than the tolerance.`, next: 'Measure the packed item again. If your numbers are right, ask Amazon to review the dimensions on the listing. If Amazon is right, correct your own file.' };
    case 'D2': return { why: `Several SKUs changed fee on the same day by a similar percentage (${f.firstDay}). That looks like a general change, not one item.`, next: 'Look for an Amazon fee-change notice for that date. This is listed for information only.' };
    case 'D6': return { why: `Using the rate, start date and source you typed, the surcharge lines for ${sku} differ from what the rate would give.`, next: 'Re-read the source you cited and confirm the rate and start date. Then compare with the lines in the evidence file.' };
    case 'D7': return { why: 'These lines have a description this tool does not know, or no order or SKU to link them to.', next: 'Open the rows below and decide whether each is a known adjustment. Ask Seller Support only about lines you cannot explain.' };
    case 'D8': return { why: 'Two or more lines are identical in every field of the file.', next: 'Check whether they are two real events (for example two shipments). If not, ask Seller Support about the repeated line.' };
    case 'D9': return { why: `The Fee Preview dimensions put ${sku} in a different size tier than your own measurements, using the rule pack you loaded.`, next: 'Check the rule pack source and your measurements. The amount is an estimate and not a charge in your file.' };
    default: return { why: 'The engine flagged this pattern in your file.', next: 'Read the formula and rows, then decide if it needs a question to Amazon.' };
  }
}

/** Which checks will run with the files and inputs on the page. Used before the run so nothing is a surprise. */
export function planChecks(st) {
  const hasS = st.settlements.length > 0, hasP = !!st.feePreview, hasD = !!st.declared;
  const sur = st.surcharge, win = st.window;
  const surAll = sur.pat && sur.rate && sur.start && sur.src, surAny = sur.pat || sur.rate || sur.start || sur.src;
  const winAll = win.days && win.asOf && win.src, winAny = win.days || win.asOf || win.src;
  let pack = null; if (st.rulePack) pack = validatePack(st.rulePack, st.newestDay, st.marketplaces ?? []);
  const row = (id, label, ok, reason) => ({ id, label, ok, reason });
  return [
    row('D1', 'Fee steps: a per-unit fee that jumped and stayed', hasS, hasS ? '' : 'Needs a settlement report.'),
    row('D5', 'Referral rate steps', hasS, hasS ? '' : 'Needs a settlement report.'),
    row('D2', 'Same-day changes across many SKUs', hasS, hasS ? '' : 'Needs a settlement report.'),
    row('D7', 'Lines that cannot be classified', hasS, hasS ? '' : 'Needs a settlement report.'),
    row('D8', 'Identical repeated lines', hasS, hasS ? '' : 'Needs a settlement report.'),
    row('D4', 'Charged fee against Fee Preview', hasS && hasP, !hasP ? 'Add the Fee Preview report to run this.' : hasS ? '' : 'Needs a settlement report.'),
    row('D3', 'Amazon dimensions against yours', hasP && hasD, !hasP ? 'Add the Fee Preview report.' : !hasD ? 'Add your own dimensions and weight.' : ''),
    row('D9', 'Size tier crossing', hasP && hasD && !!pack?.ok, !st.rulePack ? 'Add a reviewed rule pack (and the two files above).' : !(hasP && hasD) ? 'Needs Fee Preview and your measurements as well.' : pack?.ok ? '' : 'Held: ' + (pack?.reason ?? 'rule pack not usable') ),
    row('D6', 'Surcharge you typed in', !!surAll, surAll ? '' : surAny ? 'Incomplete: it needs the line text, rate, start date and source.' : 'Optional. Enter a rate with its source below to run it.'),
    row('W', 'Deadline from a claim window you typed in', !!winAll, winAll ? '' : winAny ? 'Incomplete: it needs the days, an as-of date and the source.' : 'Optional. Enter a window with its source below.'),
  ];
}

/** What a file looks like, from its first line only. Used to say "this is the wrong report" in plain words. */
export function sniffKind(text) {
  const head = String(text ?? '').replace(/^\uFEFF/, '').slice(0, 4000); const first = head.split(/\r\n|\n|\r/)[0] ?? ''; const t = head.trimStart();
  if (t.startsWith('<?xml') || t.startsWith('<')) return 'xml';
  if (t.startsWith('{') || t.startsWith('[')) return 'json';
  const h = first.toLowerCase().split(/\t|,/).map((x) => x.trim().replace(/^"|"$/g, ''));
  if (h.includes('amount-description') || (h.includes('settlement-id') && h.includes('amount'))) return 'settlement';
  if (h.includes('estimated-fee-total') || h.includes('expected-fulfillment-fee-per-unit') || h.includes('expected-domestic-fulfilment-fee-per-unit') || h.includes('product-size-tier')) return 'feepreview';
  if (h.includes('sku') && h.includes('longest') && h.includes('median') && h.includes('shortest')) return 'declared';
  if (h.includes('price-type') || h.includes('item-related-fee-type')) return 'v1';
  return 'unknown';
}
export const KIND_NAME = { settlement: 'a settlement report', feepreview: 'a Fee Preview report', declared: 'your own dimensions file', xml: 'an XML file', json: 'a JSON file', v1: 'the old flat-file settlement report', unknown: 'a file this page does not recognise' };
