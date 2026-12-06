// B4: compare(periodA, periodB) per ACCOUNTING-WORKFLOW 4.5. Pure, computed, never stored. Amounts are integer minor units
// per currency and never mixed across currencies.
//
// period: { periodId, label, findings:[engine finding + optional claimState], ruleVersion?, packVersions?:[{id,reviewedOn,expiresOn}],
//           state?: 'clean'|'unreliable_file'|'unverified_file', pruned?: boolean, digest?: feeLevelDigest result }
// Result lists: added, removed, changed, unchanged, possibleSame, continuing (extra to the spec), plus flags.
import { findingKey } from './finding-key.js';
import { toMinor } from '../contracts/currency.js';
import { figureFor } from '../report/figure.js';
import { HISTORY_LIMITS } from './fee-history.js';

const DAY = 86400000;
const dayDiff = (a, b) => (a && b ? Math.round(Math.abs(Date.parse(a) - Date.parse(b)) / DAY) : null);
const STEP_RULES = new Set(['D1', 'D5']);
const FIRST_DAY_TOLERANCE = 3;

const fin = (m) => (Number.isFinite(m) ? m : null); // a JSON-legit huge amount overflows to Infinity in minor units; Infinity is not a JSON number and breaks canonical() on save
const rec = (f) => { const k = findingKey(f); const fg = figureFor(f, f.claimState ?? null); const refused = fg.status === 'refused'; return { ...k, rule: f.rule, sku: f.sku ?? null, marketplace: f.marketplace ?? null, currency: f.currency ?? null, moneyMinor: refused || f.money == null || !f.currency ? null : fin(toMinor(f.money, f.currency)), moneyRefused: refused || (f.money != null && !!f.currency && fin(toMinor(f.money, f.currency)) === null), estimateMinor: refused || f.extraMoney == null || !f.currency ? null : fin(toMinor(f.extraMoney, f.currency)), claimState: f.claimState ?? null, refsTotal: f.refsTotal ?? null, firstDay: f.firstDay ?? null, id: f.id, title: f.title ?? null, finding: f }; }; // figure.js decides the amount (one definition): a refused figure is null and marks the period total unavailable
const pub = (r) => ({ key: r.key, rule: r.rule, sku: r.sku, marketplace: r.marketplace, currency: r.currency, moneyMinor: r.moneyMinor, estimateMinor: r.estimateMinor, claimState: r.claimState, refsTotal: r.refsTotal, firstDay: r.firstDay, title: r.title, validation: r.validation });

function totals(recs) {
  // Fail closed (NS): a period total that crosses the exact range keeps no number: { total: null, unsafe: true }.
  const by = {};
  for (const r of recs) {
    if (r.moneyRefused) { const c = (by[r.currency] ??= { total: 0, byState: {} }); c.total = null; c.unsafe = true; const s = r.claimState ?? 'unspecified'; c.byState[s] = null; c.byState[s + 'Unsafe'] = true; continue; } // a refused figure makes the total unknown, never a smaller number
    if (r.moneyMinor == null) continue;
    if (!Number.isSafeInteger(r.moneyMinor)) { const c = (by[r.currency] ??= { total: 0, byState: {} }); c.total = null; c.unsafe = true; continue; }
    const c = (by[r.currency] ??= { total: 0, byState: {} });
    if (!c.unsafe) { const t = c.total + r.moneyMinor; if (!Number.isSafeInteger(t)) { c.total = null; c.unsafe = true; } else c.total = t; }
    const s = r.claimState ?? 'unspecified';
    if (c.byState[s + 'Unsafe']) continue;
    const b = (c.byState[s] ?? 0) + r.moneyMinor;
    if (!Number.isSafeInteger(b)) { c.byState[s] = null; c.byState[s + 'Unsafe'] = true; } else c.byState[s] = b;
  }
  return by;
}
const packSig = (p) => JSON.stringify([...(p?.packVersions ?? [])].map((x) => [x.id, x.reviewedOn, x.expiresOn]).sort());

function levelOf(f) { // the per-unit level a D1/D4 finding says the SKU moved to, in minor units
  if (!['D1', 'D4'].includes(f.rule) || f.newPerUnit == null || !f.currency) return null;
  return toMinor(f.newPerUnit, f.currency);
}
function stillAtLevel(r, periodB) {
  const lvl = levelOf(r.finding); if (lvl == null || !periodB.digest) return null;
  const g = periodB.digest.groups.find((x) => x.sku === r.sku && x.currency === r.currency && x.feeLine === r.finding.feeLine && (x.marketplace ?? '') === (r.marketplace ?? ''));
  if (!g || !g.startEdge || g.startEdge.perUnitMinor !== lvl) return null;
  return { perUnitMinor: lvl, rowsAtLevel: g.levels.filter((l) => l.perUnitMinor === lvl).reduce((s, l) => s + l.rows, 0), refs: g.startEdge.refs };
}

export function compare(A, B) {
  const out = { periodA: A.periodId, periodB: B.periodId, added: [], removed: [], changed: [], unchanged: [], possibleSame: [], continuing: [], ruleVersionChanged: false, packChanged: false, currencyChanges: [], hold: null, totalsComparable: true, summaryOnly: false, notes: [] };
  const bad = (p) => p.state && p.state !== 'clean';
  if (bad(A) || bad(B)) { out.hold = { first: true, periods: [bad(A) ? { periodId: A.periodId, state: A.state } : null, bad(B) ? { periodId: B.periodId, state: B.state } : null].filter(Boolean), text: 'At least one period has a file hold. Totals of the two periods are not comparable, and a finding that is missing may be missing because of the hold.' }; out.totalsComparable = false; }
  out.ruleVersionChanged = (A.ruleVersion ?? null) !== (B.ruleVersion ?? null);
  out.packChanged = packSig(A) !== packSig(B);
  if (out.ruleVersionChanged || out.packChanged) out.notes.push('Rules or packs differ between the two runs: a difference may come from the rules, not from the client\'s data.');
  if (A.pruned || B.pruned) { out.summaryOnly = true; out.notes.push('A period was pruned: only summary figures can be compared, not single findings.'); return out; }

  const ra = A.findings.map(rec), rb = B.findings.map(rec);
  // currencies come from the period's data when a digest exists (findings alone cannot say a currency is absent)
  const curOf = (P, rs) => new Set(P.digest ? P.digest.groups.map((g) => g.currency) : rs.map((r) => r.currency).filter(Boolean));
  const curA = curOf(A, ra), curB = curOf(B, rb);
  for (const c of new Set([...curA, ...curB])) if (curA.has(c) !== curB.has(c)) out.currencyChanges.push({ currency: c, presentIn: curA.has(c) ? A.periodId : B.periodId, absentIn: curA.has(c) ? B.periodId : A.periodId });

  const idx = (rs) => { const m = new Map(); for (const r of rs) { const a = m.get(r.key); if (a) a.push(r); else m.set(r.key, [r]); } return m; };
  const ia = idx(ra), ib = idx(rb), usedA = new Set(), usedB = new Set();
  for (const [k, as] of ia) {
    const bs = ib.get(k); if (!bs) continue;
    if (as.length > 1 || bs.length > 1) { // two findings share one key inside a period: never pair them silently
      for (const r of [...as, ...bs]) (r === as.find((x) => x === r) ? usedA : usedB).add(r);
      out.possibleSame.push({ reason: 'more than one finding has this identity in a period', a: as.map(pub), b: bs.map(pub), key: k }); continue;
    }
    const a = as[0], b = bs[0]; usedA.add(a); usedB.add(b);
    const moved = STEP_RULES.has(a.rule) ? dayDiff(a.firstDay, b.firstDay) : null;
    if (moved != null && moved > FIRST_DAY_TOLERANCE) { out.possibleSame.push({ reason: `same rule, SKU and level, but the first day differs by ${moved} days (a step that came back, or a second event)`, a: [pub(a)], b: [pub(b)], key: k }); continue; }
    const diffs = []; if (a.moneyMinor !== b.moneyMinor) diffs.push('money'); if (a.claimState !== b.claimState) diffs.push('claimState'); if (a.refsTotal !== b.refsTotal) diffs.push('refsTotal'); if (a.estimateMinor !== b.estimateMinor) diffs.push('estimate');
    if (!diffs.length) { out.unchanged.push({ key: k, a: pub(a), b: pub(b) }); continue; }
    out.changed.push({ key: k, fields: diffs, a: pub(a), b: pub(b), moneyDeltaMinor: a.moneyMinor != null && b.moneyMinor != null && a.currency === b.currency && Number.isSafeInteger(b.moneyMinor - a.moneyMinor) ? b.moneyMinor - a.moneyMinor : null, estimateDeltaMinor: a.estimateMinor != null && b.estimateMinor != null && a.currency === b.currency && Number.isSafeInteger(b.estimateMinor - a.estimateMinor) ? b.estimateMinor - a.estimateMinor : null, stateMove: a.claimState !== b.claimState ? { from: a.claimState, to: b.claimState, reason: b.finding.gateReason ?? b.finding.claimReason ?? null } : null });
  }
  const restA = ra.filter((r) => !usedA.has(r)), restB = rb.filter((r) => !usedB.has(r));
  // weaker tier: same rule, marketplace, currency, SKU, different discriminator. Never counted as changed.
  for (const a of restA) {
    const b = restB.find((x) => !usedB.has(x) && x.weakKey === a.weakKey);
    if (!b) continue; usedA.add(a); usedB.add(b);
    out.possibleSame.push({ reason: 'same rule and SKU, different discriminator (level or rate differs)', a: [pub(a)], b: [pub(b)], key: null });
  }
  for (const a of ra) if (!usedA.has(a)) {
    const still = stillAtLevel(a, B);
    if (still) out.continuing.push({ ...pub(a), stillAt: still, text: 'No finding in the later period, but its rows still show the SKU at the same per-unit level. The later period has no earlier level inside it to compare with, so nothing was flagged there. This is not a resolution.' });
    else if (B.digest && !['D1', 'D4'].includes(a.rule)) out.removed.push({ ...pub(a), noEvidence: true, text: 'Not found in the later period. That period\'s fee-level history covers per-unit fulfilment fees only, so it cannot say whether this item ended. Absence here is unknown, not an established removal.' });
    else if (['D1', 'D4'].includes(a.rule) && a.finding?.newPerUnit != null && levelOf(a.finding) == null) out.removed.push({ ...pub(a), levelNotComparable: true, text: 'Not found in the later period. Its per-unit level is not an exact amount, so the later rows could not be checked against it.' });
    else out.removed.push(pub(a));
  }
  for (const b of rb) if (!usedB.has(b)) out.added.push(pub(b));
  out.periodTotals = { a: totals(ra), b: totals(rb) };
  out.moneyDeltaMinorByCurrency = {};
  out.moneyDeltaUnsafeByCurrency = {};
  for (const c of new Set([...Object.keys(out.periodTotals.a), ...Object.keys(out.periodTotals.b)])) {
    const ta = out.periodTotals.a[c], tb = out.periodTotals.b[c];
    if (ta?.unsafe || tb?.unsafe) { out.moneyDeltaMinorByCurrency[c] = null; out.moneyDeltaUnsafeByCurrency[c] = true; continue; }
    const d = (tb?.total ?? 0) - (ta?.total ?? 0);
    if (!Number.isSafeInteger(d)) { out.moneyDeltaMinorByCurrency[c] = null; out.moneyDeltaUnsafeByCurrency[c] = true; } else out.moneyDeltaMinorByCurrency[c] = d;
  }
  if (!out.totalsComparable) out.notes.push('Money deltas are shown for reference only; do not read them as a trend.');
  return out;
}
export { HISTORY_LIMITS };
