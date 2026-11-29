// Multi-currency totals (ARCHITECTURE-V2 2.11). Never a cross-currency sum, never a float sum:
// every amount becomes integer minor units first, and is converted back once at the end.
// The gate owns report.totals; when it is present this module only re-checks it and never
// overwrites it. When it is absent (pre-gate reports) the same rule is applied to the findings
// the gate would have read, and `source` says so in every export.
import { claimStateOf, submitStateOf, submitBlockerCodes } from './state.js';
import { toMinor, fromMinor, formatMinor } from './money.js';

const BUCKET_OF = { claimable: 'claimable', needs_review: 'needsReview', estimate_only: 'estimate' };

export function emptyBuckets() {
  return {
    // ready + blocked always equal the claimable total: blocked money stays inside claimable.
    claimable: { minor: 0, count: 0, ready: { minor: 0, count: 0 }, blocked: { minor: 0, count: 0 }, blockedBy: {} },
    needsReview: { minor: 0, count: 0 },
    estimate: { minor: 0, count: 0 },
  };
}

/** Split claimable money into ready and blocked, and name the blockers (2.13). */
function addClaimable(bucket, minor, finding) {
  add(bucket, minor);
  const blocked = submitStateOf(finding) === 'blocked';
  const side = blocked ? bucket.blocked : bucket.ready;
  side.minor += minor;
  side.count += 1;
  if (blocked) for (const code of submitBlockerCodes(finding)) {
    bucket.blockedBy[code] ??= { minor: 0, count: 0 };
    bucket.blockedBy[code].minor += minor;
    bucket.blockedBy[code].count += 1;
  }
}

function add(bucket, minor) {
  if (minor == null) return;
  bucket.minor += minor;
  bucket.count += 1;
}

/** Totals computed from the findings alone. Pure, integer, per currency. */
export function deriveTotals(report) {
  const byCurrency = {};
  const excluded = [];
  for (const [fi, f] of (report.findings ?? []).entries()) {
    const rank = fi + 1;
    const state = claimStateOf(f);
    const cur = String(f.currency ?? '').toUpperCase();
    const hasMoney = typeof f.money === 'number' && Number.isFinite(f.money);
    const hasExtra = typeof f.extraMoney === 'number' && Number.isFinite(f.extraMoney);
    if (!cur || (!hasMoney && !hasExtra)) {
      if (hasMoney || hasExtra) excluded.push({ rank, id: f.id, currency: null, state, minor: null, why: 'the finding has a money figure but no currency, so it cannot be placed in any currency total' });
      continue;
    }
    byCurrency[cur] ??= emptyBuckets();
    const bucket = BUCKET_OF[state];
    if (state === 'estimate_only') { add(byCurrency[cur].estimate, hasExtra ? toMinor(f.extraMoney, cur) : null); if (!hasExtra && hasMoney) excluded.push({ rank, id: f.id, currency: cur, state, minor: toMinor(f.money, cur), why: 'an estimate carrying a charge figure instead of an estimate figure; it is not counted' }); continue; }
    if (bucket === 'claimable' && hasMoney) { addClaimable(byCurrency[cur].claimable, toMinor(f.money, cur), f); continue; }
    if (bucket && hasMoney) { add(byCurrency[cur][bucket], toMinor(f.money, cur)); continue; }
    // Everything else keeps its figure visible but outside the three totals, with the reason.
    excluded.push({ rank, id: f.id, currency: cur, state, minor: toMinor(hasMoney ? f.money : f.extraMoney, cur), why: `claim state ${state}: ${state === 'unreliable_file' ? 'the file does not add up' : state === 'unverified_file' ? 'completeness of the file was not checked' : state === 'listing_only' ? 'no money figure by design' : state === 'advisory' ? 'a cost observation, not money to recover' : 'no figure in a form that can be totalled'}` });
  }
  return { byCurrency, excluded, source: 'findings' };
}

/** report.totals (gate) normalised into minor units, plus every disagreement with the findings. */
export function resolveTotals(report) {
  const derived = deriveTotals(report);
  const gate = report.totals?.byCurrency;
  if (!gate || typeof gate !== 'object') {
    return { ...derived, note: report.totalsNote ?? '', mismatches: [], gate: false };
  }
  const byCurrency = {};
  const mismatches = [];
  for (const [cur, v] of Object.entries(gate)) {
    const c = String(cur).toUpperCase();
    let b = emptyBuckets();
    for (const [key, name] of [['claimable', 'claimable'], ['needsReview', 'needsReview'], ['estimate', 'estimate']]) {
      const cell = v?.[key];
      if (!cell) continue;
      if (name === 'claimable' && (cell.ready != null || cell.blocked != null)) {
        // Canonical (docs/ws/d/TOTALS-CONTRACT.md): claimable {ready, blocked}, each {money, minor, count}.
        // Plain numbers (major units) are tolerated so a gate that emits them is read, never read as zero.
        const part = (x) => (x != null && typeof x === 'object') ? { minor: (Number.isSafeInteger(x.minor) ? x.minor : toMinor(x.money, c)) ?? 0, count: Number(x.count ?? 0) } : { minor: toMinor(x, c) ?? 0, count: 0 };
        const r = part(cell.ready), bl = part(cell.blocked);
        // Built as a literal and placed once below; this module never assigns the gate-owned field name.
        byCurrency[c] = { ...b, claimable: { minor: r.minor + bl.minor, count: r.count + bl.count, ready: r, blocked: bl, blockedBy: {} } };
        b = byCurrency[c];
        continue;
      }
      const minor = typeof cell.minor === 'number' && Number.isSafeInteger(cell.minor) ? cell.minor : toMinor(cell.money, c);
      b[name] = { minor: minor ?? 0, count: Number(cell.count ?? 0) };
    }
    byCurrency[c] = b;
  }
  for (const [cur, b] of Object.entries(derived.byCurrency)) {
    const g = byCurrency[cur] ?? emptyBuckets();
    for (const name of ['claimable', 'needsReview', 'estimate']) {
      if ((g[name]?.minor ?? 0) !== b[name].minor) mismatches.push({ currency: cur, bucket: name, gateMinor: g[name]?.minor ?? 0, findingsMinor: b[name].minor, text: `${cur} ${name}: the gate total is ${formatMinor(g[name]?.minor ?? 0, cur)} but the findings add up to ${formatMinor(b[name].minor, cur)}` });
    }
  }
  for (const cur of Object.keys(byCurrency)) if (!derived.byCurrency[cur]) mismatches.push({ currency: cur, bucket: 'claimable', gateMinor: byCurrency[cur].claimable.minor, findingsMinor: 0, text: `${cur}: the gate reports totals but no finding is in this currency` });
  return { byCurrency, excluded: derived.excluded, note: report.totals?.note ?? report.totalsNote ?? '', mismatches, gate: true, source: 'gate' };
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
    if (minor != null && minor !== bucket) out.push({ currency: c, legacyMinor: minor, claimableMinor: bucket, text: `${c}: totalsByCurrency says ${formatMinor(minor, c)} but claimable findings add up to ${formatMinor(bucket, c)}` });
  }
  for (const c of Object.keys(resolved.byCurrency)) if (!(c in legacy) && resolved.byCurrency[c].claimable.minor !== 0) out.push({ currency: c, legacyMinor: 0, claimableMinor: resolved.byCurrency[c].claimable.minor, text: `${c}: claimable findings add up to ${formatMinor(resolved.byCurrency[c].claimable.minor, c)} but totalsByCurrency has no entry for it` });
  return out;
}

/** Public shape per 2.11: money in major units, count, plus the exact minor integer. */
export function totalsForExport(resolved) {
  const byCurrency = {};
  for (const [cur, b] of Object.entries(resolved.byCurrency)) {
    byCurrency[cur] = {};
    for (const name of ['claimable', 'needsReview', 'estimate']) byCurrency[cur][name] = { money: fromMinor(b[name].minor, cur), minor: b[name].minor, count: b[name].count };
    const cl = b.claimable;
    if (cl.ready && cl.blocked) {
      byCurrency[cur].claimable.ready = { money: fromMinor(cl.ready.minor, cur), minor: cl.ready.minor, count: cl.ready.count };
      byCurrency[cur].claimable.blocked = { money: fromMinor(cl.blocked.minor, cur), minor: cl.blocked.minor, count: cl.blocked.count };
    }
    // held = needsReview: not claimed, never added into claimable.
    byCurrency[cur].held = { ...byCurrency[cur].needsReview };
  }
  return { byCurrency, note: resolved.note, excluded: resolved.excluded, source: resolved.source };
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
