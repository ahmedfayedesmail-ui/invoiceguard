// Multi-currency totals (ARCHITECTURE-V2 2.11). Never a cross-currency sum, never a float sum:
// every amount becomes integer minor units first, and is converted back once at the end.
// The gate owns report.totals; when it is present this module only re-checks it and never
// overwrites it. When it is absent (pre-gate reports) the same rule is applied to the findings
// the gate would have read, and `source` says so in every export.
import { claimStateOf, filingStateOf, filingBlockerCodes } from './state.js';
import { toMinor, fromMinor, formatMinor, sumMinor, addToBucket, bucketCell, isUnsafeBucket } from './money.js';
import { nounFor } from './text.js';
import { figureFor, normCurrency } from './figure.js';

const BUCKET_OF = { claimable: 'claimable', needs_review: 'needsReview', estimate_only: 'estimate' };

const BUCKET_WORDS = { claimable: 'claimable', needsReview: 'needs-review', estimate: 'estimate' };
export function emptyBuckets() {
  return {
    // ready + held + noRoute + pastWindow always equal the claimable total (addClaimable). Held, no-route and past-window money stay inside claimable,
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
  add(side, minor);
  if (held) for (const code of filingBlockerCodes(finding)) {
    bucket.heldBy[code] ??= { minor: 0, count: 0 };
    addToBucket(bucket.heldBy[code], minor);
  }
}

/** One figure into one bucket, fail closed (NS): an unholdable figure (toMinor null) or a sum crossing the safe range leaves the bucket with no number, never a rounded one. Callers invoke this only when the finding carries a figure. */
const add = addToBucket;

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
// Decision 1 (parent, 22:38): an excluded line names the money AND what the money is, because "finding 7" on its own is a
// position, not a fact. A finding states at most one fee wording (the file's own description, else the fee line), so it cannot
// aggregate several fee types and there is nothing to summarise; where it states none, this is null and the caller keeps the
// reference alone instead of inventing a name for the money. The days are the finding's own first and last day, so the line can
// never name a day the finding does not contain.
const feeWordsOf = (f) => { for (const v of [f?.descriptionLabel, f?.feeLine, f?.amountDescription, f?.desc]) if (typeof v === 'string' && v.trim()) return v.trim(); return null; };
const isoDay = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
export function deriveTotals(report) {
  const byCurrency = {};
  const excluded = [];
  // A suspected duplicate holds every figure from its files. Those figures are the same lines read twice, so the entry names the cause and carries no
  // number: a number labelled "kept out" still invites a reader to add it back (report text only; the counted totals do not change).
  const dupFiles = new Set();
  for (const f of report.findings ?? []) if (f.rule === 'D8' && f.kind === 'suspected_duplicate') for (const i of f.refsFiles ?? []) dupFiles.add(i);
  for (const [fi, f] of (report.findings ?? []).entries()) {
    const rank = fi + 1;
    const state = claimStateOf(f);
    const fg = figureFor(f, state);
    if (fg.status === 'refused') {
      // Ruling (parent, 10:57 PM): a refused figure makes its currency's bucket unavailable ({minor:null, unsafe:true}) and stays named in `excluded`.
      // A total that reads as complete while a figure was refused is a confident wrong answer.
      const rc = normCurrency(f.currency); const rb = BUCKET_OF[state];
      if (rc != null && rb) { byCurrency[rc] ??= emptyBuckets(); if (rb === 'claimable') addClaimable(byCurrency[rc], null, f); else add(byCurrency[rc][rb], null); }
      excluded.push({ rank, id: f.id, currency: rc, state, minor: null, refused: true, why: fg.why }); continue;
    }
    const hasAny = f.money != null || f.extraMoney != null;
    if (fg.status === 'ok' && fg.currency == null) { excluded.push({ rank, id: f.id, currency: null, state, minor: null, why: 'the finding has a money figure but no currency, so it cannot be placed in any currency total' }); continue; }
    if (fg.status === 'none' && !hasAny) continue;
    const cur = normCurrency(f.currency);
    if (cur == null) { if (hasAny) excluded.push({ rank, id: f.id, currency: null, state, minor: null, why: 'the finding has a money figure but no currency, so it cannot be placed in any currency total' }); continue; }
    const bucket = BUCKET_OF[state];
    // C2 (parent ruling, 06:06): a currency appears in byCurrency only when a row contributed an amount to one of its buckets, or
    // one of its buckets is unavailable. A bucket of zeros for a currency that contributed nothing reads as "there is no money in
    // JPY", when in fact a JPY row was excluded; the row is named in `excluded` instead.
    if (fg.status === 'ok' && bucket) {
      byCurrency[cur] ??= emptyBuckets();
      if (bucket === 'claimable') addClaimable(byCurrency[cur], fg.minor, f); else add(byCurrency[cur][bucket], fg.minor);
      continue;
    }
    if (state === 'estimate_only' && f.money != null && f.extraMoney == null) { excluded.push({ rank, id: f.id, currency: cur, state, minor: toMinor(f.money, cur), why: 'an estimate carrying a charge figure instead of an estimate figure; it is not counted' }); continue; }
    if ((state === 'unreliable_file' || state === 'unverified_file') && Array.isArray(f.refsFiles) && f.refsFiles.some((i) => dupFiles.has(i))) {
      excluded.push({ rank, id: f.id, currency: cur, state, minor: null, withheld: 'suspected_duplicate', why: 'these lines are in files that may repeat each other (see the duplicate finding), so the figure may count the same lines twice and none is shown' }); continue;
    }
    // Everything else keeps its figure visible but outside the three totals, with the reason.
    excluded.push({ rank, id: f.id, currency: cur, state, minor: toMinor(f.money != null ? f.money : f.extraMoney, cur), why: `${state === 'unreliable_file' ? 'the file does not add up' : state === 'unverified_file' ? 'completeness of the file was not checked' : state === 'listing_only' ? 'no claimable figure by design' : state === 'advisory' ? 'a cost observation, not money to recover' : 'no figure in a form that can be totalled'}` });
  }
  // One place fills in what the money is, rather than every push site: each excluded entry names the finding it came from, so the
  // fee wording and the days come from that finding and nowhere else. An entry whose finding states no fee keeps null, and the
  // report prints it by reference alone rather than inventing a name for it.
  for (const x of excluded) {
    const f = (report.findings ?? [])[x.rank - 1];
    if (f == null) continue;
    x.fee = feeWordsOf(f);
    x.dayFrom = isoDay(f.firstDay);
    x.dayTo = isoDay(f.lastDay) ?? isoDay(f.firstDay);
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
      // Fail closed (NS): a persisted unsafe cell — flagged, an unsafe minor, or a figure that cannot be written
      // exactly in minor units — stays unavailable. The rounded money float is never used as the number instead.
      if (typeof cell === 'object' && cell.unsafe === true) { b[name] = { minor: null, count: Number(cell.count ?? 0), unsafe: true }; continue; }
      if (typeof cell === 'number') cell = { money: cell }; // plain major units are read, never read as zero
      if (typeof cell.minor === 'number' && !Number.isSafeInteger(cell.minor)) { b[name] = { minor: null, count: Number(cell.count ?? 0), unsafe: true }; continue; }
      if (typeof cell.minor !== 'number' && cell.money != null && toMinor(cell.money, c) == null) { b[name] = { minor: null, count: Number(cell.count ?? 0), unsafe: true }; continue; }
      const minor = typeof cell.minor === 'number' ? cell.minor : toMinor(cell.money, c);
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
      const gc = g[name], dc = b[name];
      const gU = isUnsafeBucket(gc), dU = isUnsafeBucket(dc);
      if (gU || dU) {
        // Both sides unavailable: no figure exists on either side to differ, so no mismatch is listed. That is NOT agreement: the breakdown's reportTotalsAgree is false
        // in that case (fee-types.js differ(), test RA-1). One side unavailable is a named mismatch, never a blank figure.
        if (gU !== dU) mismatches.push({ currency: cur, bucket: name, gateMinor: gc?.minor ?? null, findingsMinor: dc?.minor ?? null, text: gU ? `${cur}: the gate's ${BUCKET_WORDS[name] ?? name} total is unavailable (it exceeds the exact numeric range) but the ${BUCKET_WORDS[name] ?? name} findings add up to ${formatMinor(dc.minor, cur)}` : `${cur}: the gate's ${BUCKET_WORDS[name] ?? name} total is ${formatMinor(gc.minor, cur)} but the ${BUCKET_WORDS[name] ?? name} findings cannot be added up exactly (the sum exceeds the exact numeric range)` });
        continue;
      }
      if ((gc?.minor ?? 0) !== dc.minor) mismatches.push({ currency: cur, bucket: name, gateMinor: gc?.minor ?? 0, findingsMinor: dc.minor, text: `${cur}: the gate's ${BUCKET_WORDS[name] ?? name} total is ${formatMinor(gc?.minor ?? 0, cur)} but the ${BUCKET_WORDS[name] ?? name} findings add up to ${formatMinor(dc.minor, cur)}` });
    }
  }
  for (const cur of Object.keys(byCurrency)) if (!derived.byCurrency[cur]) mismatches.push({ currency: cur, bucket: 'claimable', gateMinor: byCurrency[cur].claimable.minor, findingsMinor: 0, text: isUnsafeBucket(byCurrency[cur].claimable) ? `${cur}: the gate reports a total that exceeds the exact numeric range, but no finding is in this currency` : `${cur}: the gate reports totals but no finding is in this currency` });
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
    for (const c of Object.keys(resolved.byCurrency)) { const cl = resolved.byCurrency[c].claimable; if (!isUnsafeBucket(cl) && cl.minor !== 0) out.push({ currency: c, legacyMinor: null, claimableMinor: cl.minor, text: `${c}: claimable findings add up to ${formatMinor(cl.minor, c)} but the report has no totalsByCurrency entry for it` }); }
    return out;
  }
  for (const [cur, money] of Object.entries(legacy)) {
    const c = String(cur).toUpperCase();
    const minor = toMinor(money, c);
    const bucket = resolved.byCurrency[c]?.claimable;
    if (bucket != null && isUnsafeBucket(bucket)) continue; // nothing exact to compare against
    const bucketMinor = bucket?.minor ?? 0;
    if (minor != null && minor !== bucketMinor) out.push({ currency: c, legacyMinor: minor, claimableMinor: bucketMinor, text: `${c}: the claimable total in totalsByCurrency is ${formatMinor(minor, c)} but the claimable findings add up to ${formatMinor(bucketMinor, c)}` });
  }
  for (const c of Object.keys(resolved.byCurrency)) { const cl = resolved.byCurrency[c].claimable; if (!(c in legacy) && !isUnsafeBucket(cl) && cl.minor !== 0) out.push({ currency: c, legacyMinor: 0, claimableMinor: cl.minor, text: `${c}: claimable findings add up to ${formatMinor(cl.minor, c)} but totalsByCurrency has no entry for it` }); }
  return out;
}

/** ready + held + no route + past the window must equal the gate's claimable figure, per currency. A gap means money was lost between the engine and the page. */
export function filingSplitMismatches(resolved) {
  const out = [];
  for (const [cur, b] of Object.entries(resolved?.byCurrency ?? {})) {
    const f = b.filing; if (!f) continue;
    const parts = ['ready', 'held', 'noRoute', 'pastWindow'].map((k) => f[k]);
    if (parts.some(isUnsafeBucket) || isUnsafeBucket(b.claimable)) {
      // Nothing exact to compare. A safe claimable with an unavailable split means money was lost on the way.
      if (!isUnsafeBucket(b.claimable) && parts.some(isUnsafeBucket)) out.push({ currency: cur, splitMinor: null, claimableMinor: b.claimable.minor, text: `${cur}: the filing split cannot be added up exactly (it exceeds the exact numeric range) but the claimable total is ${formatMinor(b.claimable.minor, cur)}` });
      continue;
    }
    // NS: summed by the one helper that owns money arithmetic, so a part that is not an exact safe integer makes the split unavailable rather than
    // counting as zero.
    const sum = sumMinor(parts.filter((p) => p != null).map((p) => p.minor));
    if (sum == null) { out.push({ currency: cur, splitMinor: null, claimableMinor: b.claimable.minor, text: `${cur}: the filing split cannot be added up exactly (it exceeds the exact numeric range) but the claimable total is ${formatMinor(b.claimable.minor, cur)}` }); continue; }
    if (sum !== b.claimable.minor) out.push({ currency: cur, splitMinor: sum, claimableMinor: b.claimable.minor, text: `${cur}: the filing split adds up to ${formatMinor(sum, cur)} but the claimable total is ${formatMinor(b.claimable.minor, cur)}` });
  }
  return out;
}

/** Public shape per 2.11: money in major units, count, plus the exact minor integer. */
export function totalsForExport(resolved) {
  const byCurrency = {};
  for (const [cur, b] of Object.entries(resolved.byCurrency)) {
    byCurrency[cur] = {};
    const outCell = (cell) => isUnsafeBucket(cell) ? { money: null, minor: null, count: cell.count ?? 0, unsafe: true } : { money: fromMinor(cell.minor, cur), minor: cell.minor, count: cell.count };
    for (const name of ['claimable', 'needsReview', 'estimate']) byCurrency[cur][name] = outCell(b[name]);
    const cl = b.filing;
    if (cl && cl.ready && cl.held && cl.noRoute) {
      byCurrency[cur].filing = {};
      if (cl.readyDeadlineUnconfirmed > 0) byCurrency[cur].filing.readyDeadlineUnconfirmed = { count: cl.readyDeadlineUnconfirmed };
      for (const part of ['ready', 'held', 'noRoute', 'pastWindow']) if (cl[part]) byCurrency[cur].filing[part] = outCell(cl[part]);
      byCurrency[cur].filing.heldBy = Object.fromEntries(Object.entries(cl.heldBy ?? {}).map(([k, v]) => [k, outCell(v)]));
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
