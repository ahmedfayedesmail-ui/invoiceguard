// Multi-currency totals (ARCHITECTURE-V2 2.11). Never a cross-currency sum, never a float sum:
// every amount becomes integer minor units first, and is converted back once at the end.
// The gate owns report.totals; when it is present this module only re-checks it and never
// overwrites it. When it is absent (pre-gate reports) the same rule is applied to the findings
// the gate would have read, and `source` says so in every export.
import { claimStateOf, filingStateOf, filingBlockerCodes } from './state.js';
import { toMinor, fromMinor, formatMinor } from './money.js';
import { nounFor } from './text.js';

const BUCKET_OF = { claimable: 'claimable', needs_review: 'needsReview', estimate_only: 'estimate' };

const BUCKET_WORDS = { claimable: 'claimable', needsReview: 'needs-review', estimate: 'estimate' };
export function emptyBuckets() {
  return {
    // ready + held + noRoute always equal the claimable total. Held money and money with no stated claim route stay inside claimable,
    // never inside ready.
    claimable: { minor: 0, count: 0 },
    // The report's own facts about the claimable money. Never written into `claimable`, which the gate owns.
    filing: { ready: { minor: 0, count: 0 }, held: { minor: 0, count: 0 }, noRoute: { minor: 0, count: 0 }, pastWindow: { minor: 0, count: 0 }, heldBy: {}, readyDeadlineUnconfirmed: 0 },
    needsReview: { minor: 0, count: 0 },
    estimate: { minor: 0, count: 0 },
  };
}

/** Split claimable money into ready, held and no-route-stated, and name what holds it. A finding with no filing state is not ready: nothing says it can be filed. */
function addClaimable(buckets, minor, finding) {
  const bucket = buckets.filing;
  add(buckets.claimable, minor);
  const fs = filingStateOf(finding);
  const held = fs === 'held';
  const side = fs === 'ready' ? bucket.ready : held ? bucket.held : fs === 'past_window' ? bucket.pastWindow : bucket.noRoute;
  if (fs === 'ready' && finding?.deadlineUnconfirmed === true) bucket.readyDeadlineUnconfirmed += 1;
  side.minor += minor;
  side.count += 1;
  if (held) for (const code of filingBlockerCodes(finding)) {
    bucket.heldBy[code] ??= { minor: 0, count: 0 };
    bucket.heldBy[code].minor += minor;
    bucket.heldBy[code].count += 1;
  }
}

function add(bucket, minor) {
  if (minor == null) return;
  bucket.minor += minor;
  bucket.count += 1;
}

/** Totals computed from the findings alone. Pure, integer, per currency. */
/**
 * Findings that carry a money figure but a currency that is not three capital letters: held by the gate, in no total. The count is the gate's
 * (report.totals.heldNoCurrency.count) when it states one, else it is counted from the findings. The sentence is this report's own and is the
 * only wording for it: report.md and the page print it as given.
 */
export function heldNoCurrencyOf(report, excluded = []) {
  const g = report?.totals?.heldNoCurrency?.count;
  const n = Number.isInteger(g) && g >= 0 ? g : excluded.filter((x) => x.currency == null).length;
  const text = n > 0 ? `${n} ${nounFor(n, 'finding')} ${n === 1 ? 'carries a money figure, but its currency' : 'carry a money figure, but their currencies'} could not be read, so that money is in no total.` : '';
  return { count: n, text };
}
export function deriveTotals(report) {
  const byCurrency = {};
  const excluded = [];
  for (const [fi, f] of (report.findings ?? []).entries()) {
    const rank = fi + 1;
    const state = claimStateOf(f);
    const cur = String(f.currency ?? '').toUpperCase();
    const hasMoney = typeof f.money === 'number' && Number.isFinite(f.money);
    const hasExtra = typeof f.extraMoney === 'number' && Number.isFinite(f.extraMoney);
    if (!/^[A-Z]{3}$/.test(cur) || (!hasMoney && !hasExtra)) {
      if (hasMoney || hasExtra) excluded.push({ rank, id: f.id, currency: null, state, minor: null, why: 'the finding has a money figure but no currency, so it cannot be placed in any currency total' });
      continue;
    }
    byCurrency[cur] ??= emptyBuckets();
    const bucket = BUCKET_OF[state];
    if (state === 'estimate_only') { add(byCurrency[cur].estimate, hasExtra ? toMinor(f.extraMoney, cur) : null); if (!hasExtra && hasMoney) excluded.push({ rank, id: f.id, currency: cur, state, minor: toMinor(f.money, cur), why: 'an estimate carrying a charge figure instead of an estimate figure; it is not counted' }); continue; }
    if (bucket === 'claimable' && hasMoney) { addClaimable(byCurrency[cur], toMinor(f.money, cur), f); continue; }
    if (bucket && hasMoney) { add(byCurrency[cur][bucket], toMinor(f.money, cur)); continue; }
    // Everything else keeps its figure visible but outside the three totals, with the reason.
    excluded.push({ rank, id: f.id, currency: cur, state, minor: toMinor(hasMoney ? f.money : f.extraMoney, cur), why: `claim state ${state}: ${state === 'unreliable_file' ? 'the file does not add up' : state === 'unverified_file' ? 'completeness of the file was not checked' : state === 'listing_only' ? 'no claimable figure by design' : state === 'advisory' ? 'a cost observation, not money to recover' : 'no figure in a form that can be totalled'}` });
  }
  return { byCurrency, excluded, source: 'findings' };
}

/** report.totals (gate) normalised into minor units, plus every disagreement with the findings. */
export function resolveTotals(report) {
  const derived = deriveTotals(report);
  const gate = report.totals?.byCurrency;
  if (!gate || typeof gate !== 'object') {
    return { ...derived, note: report.totalsNote ?? '', mismatches: [], gate: false, heldNoCurrency: heldNoCurrencyOf(report, derived.excluded) };
  }
  const byCurrency = {};
  const mismatches = [];
  for (const [cur, v] of Object.entries(gate)) {
    const c = String(cur).toUpperCase();
    let b = emptyBuckets();
    for (const [key, name] of [['claimable', 'claimable'], ['needsReview', 'needsReview'], ['estimate', 'estimate']]) {
      let cell = v?.[key];
      if (cell == null) continue;
      if (typeof cell === 'number') cell = { money: cell }; // plain major units are read, never read as zero
      const minor = typeof cell.minor === 'number' && Number.isSafeInteger(cell.minor) ? cell.minor : toMinor(cell.money, c);
      b[name] = { minor: minor ?? 0, count: Number(cell.count ?? 0) };
    }
    byCurrency[c] = b;
  }
  // The gate states one claimable figure. How it splits into ready, held and no-route is the report's own fact, read from the findings.
  for (const [cur, b] of Object.entries(derived.byCurrency)) {
    if (byCurrency[cur]) byCurrency[cur].filing = b.filing;
  }
  for (const [cur, b] of Object.entries(derived.byCurrency)) {
    const g = byCurrency[cur] ?? emptyBuckets();
    for (const name of ['claimable', 'needsReview', 'estimate']) {
      if ((g[name]?.minor ?? 0) !== b[name].minor) mismatches.push({ currency: cur, bucket: name, gateMinor: g[name]?.minor ?? 0, findingsMinor: b[name].minor, text: `${cur}: the gate's ${BUCKET_WORDS[name] ?? name} total is ${formatMinor(g[name]?.minor ?? 0, cur)} but the ${BUCKET_WORDS[name] ?? name} findings add up to ${formatMinor(b[name].minor, cur)}` });
    }
  }
  for (const cur of Object.keys(byCurrency)) if (!derived.byCurrency[cur]) mismatches.push({ currency: cur, bucket: 'claimable', gateMinor: byCurrency[cur].claimable.minor, findingsMinor: 0, text: `${cur}: the gate reports totals but no finding is in this currency` });
  return { byCurrency, excluded: derived.excluded, note: report.totals?.note ?? report.totalsNote ?? '', mismatches, gate: true, source: 'gate', heldNoCurrency: heldNoCurrencyOf(report, derived.excluded) };
}

/** Legacy `totalsByCurrency` (claimable only) must agree with the claimable bucket. */
export function legacyTotalsMismatches(report, resolved) {
  const out = [];
  const legacy = report.totalsByCurrency;
  // A schemaVersion 2 report carries `totals`; the old alias may be absent, and that is not a
  // disagreement. When it is present, it must still agree with the claimable bucket.
  if (legacy == null) {
    if (Number(report.schemaVersion) >= 2) return out;
    for (const c of Object.keys(resolved.byCurrency)) if (resolved.byCurrency[c].claimable.minor !== 0) out.push({ currency: c, legacyMinor: null, claimableMinor: resolved.byCurrency[c].claimable.minor, text: `${c}: claimable findings add up to ${formatMinor(resolved.byCurrency[c].claimable.minor, c)} but the report has no totalsByCurrency entry for it` });
    return out;
  }
  for (const [cur, money] of Object.entries(legacy)) {
    const c = String(cur).toUpperCase();
    const minor = toMinor(money, c);
    const bucket = resolved.byCurrency[c]?.claimable?.minor ?? 0;
    if (minor != null && minor !== bucket) out.push({ currency: c, legacyMinor: minor, claimableMinor: bucket, text: `${c}: the claimable total in totalsByCurrency is ${formatMinor(minor, c)} but the claimable findings add up to ${formatMinor(bucket, c)}` });
  }
  for (const c of Object.keys(resolved.byCurrency)) if (!(c in legacy) && resolved.byCurrency[c].claimable.minor !== 0) out.push({ currency: c, legacyMinor: 0, claimableMinor: resolved.byCurrency[c].claimable.minor, text: `${c}: claimable findings add up to ${formatMinor(resolved.byCurrency[c].claimable.minor, c)} but totalsByCurrency has no entry for it` });
  return out;
}

/** ready + held + no route + past the window must equal the gate's claimable figure, per currency. A gap means money was lost between the engine and the page. */
export function filingSplitMismatches(resolved) {
  const out = [];
  for (const [cur, b] of Object.entries(resolved?.byCurrency ?? {})) {
    const f = b.filing; if (!f) continue;
    const sum = ['ready', 'held', 'noRoute', 'pastWindow'].reduce((a, k) => a + (f[k]?.minor ?? 0), 0);
    if (sum !== b.claimable.minor) out.push({ currency: cur, splitMinor: sum, claimableMinor: b.claimable.minor, text: `${cur}: the filing split adds up to ${formatMinor(sum, cur)} but the claimable total is ${formatMinor(b.claimable.minor, cur)}` });
  }
  return out;
}

/** Public shape per 2.11: money in major units, count, plus the exact minor integer. */
export function totalsForExport(resolved) {
  const byCurrency = {};
  for (const [cur, b] of Object.entries(resolved.byCurrency)) {
    byCurrency[cur] = {};
    for (const name of ['claimable', 'needsReview', 'estimate']) byCurrency[cur][name] = { money: fromMinor(b[name].minor, cur), minor: b[name].minor, count: b[name].count };
    const cl = b.filing;
    if (cl && cl.ready && cl.held && cl.noRoute) {
      byCurrency[cur].filing = {};
      if (cl.readyDeadlineUnconfirmed > 0) byCurrency[cur].filing.readyDeadlineUnconfirmed = { count: cl.readyDeadlineUnconfirmed };
      for (const part of ['ready', 'held', 'noRoute', 'pastWindow']) if (cl[part]) byCurrency[cur].filing[part] = { money: fromMinor(cl[part].minor, cur), minor: cl[part].minor, count: cl[part].count };
      byCurrency[cur].filing.heldBy = Object.fromEntries(Object.entries(cl.heldBy ?? {}).map(([k, v]) => [k, { money: fromMinor(v.minor, cur), minor: v.minor, count: v.count }]));
    }
    // held = needsReview: not claimed, never added into claimable.
    byCurrency[cur].held = { ...byCurrency[cur].needsReview };
  }
  return { byCurrency, heldNoCurrency: resolved.heldNoCurrency ?? { count: 0, text: '' }, note: resolved.note, excluded: resolved.excluded, source: resolved.source };
}

/**
 * A report that did not run still gets a well-formed totals object, so a consumer never has to
 * special-case a missing key. Zeroes, and a note that says why they are zero.
 */
export function refusedTotals(report) {
  return {
    byCurrency: {},
    claimable: { minor: 0, count: 0 },
    needsReview: { minor: 0, count: 0 },
    estimate: { minor: 0, count: 0 },
    excluded: [],
    note: report?.message ? `The audit did not run, so nothing is totalled: ${String(report.message).slice(0, 300)}` : 'The audit did not run, so nothing is totalled.',
    mismatches: [],
    gate: false,
    source: 'refused',
  };
}
