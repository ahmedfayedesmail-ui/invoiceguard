// B4: trend and portfolio views over many clients and periods. Pure functions, no I/O.
// Everything is per currency; nothing is summed across currencies. Rankings use an ordinal evidence label, never a probability,
// and every list item carries the basis it was computed from. Items are leads for a person to read, never verdicts.
import { findingKey } from './finding-key.js';
import { toMinor } from '../contracts/currency.js';
import { figureFor } from '../report/figure.js';
import { sumMinor, UNSAFE_TOTAL_TEXT } from '../report/money.js';

const DAY = 86400000;
const t = (d) => Date.parse(d + 'T00:00:00Z');
const median = (a) => { const s = [...a].sort((x, y) => x - y); const n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : 0; };
// DECISION 6: a figure enters a portfolio lane only from a finding the gate can stand behind. A held finding (unverified_file, unreliable_file,
// listing_only, advisory, or a state this build does not know) states an amount for a person to look at, and it is never summed into one.
const MONEY_STATES = new Set(['claimable', 'needs_review', 'estimate_only']);
// A finding that carries no claim state at all is not a held finding: there is no hold to respect, and its stated figure counts (NS-A23's contract,
// which is also what the baseline did). A state this build knows as held, or does not know, is held and never summed.
const stateCounts = (f) => f.claimState == null || MONEY_STATES.has(f.claimState);
const moneyRefused = (f) => figureFor(f, f.claimState ?? null).status === 'refused'; // one definition: figure.js refuses two different amounts, a money field that is not a number, a bad currency or an amount not exact in minor units
const minorOf = (f) => { if (f.money == null || !f.currency || !stateCounts(f) || moneyRefused(f)) return null; const m = toMinor(f.money, f.currency); return Number.isSafeInteger(m) ? m : null; }; // NS: Math.round above 2^53 is not an exact integer; it never enters a total (see unsafeMoney) // a JSON-legit huge amount overflows to Infinity in minor units; Infinity is not a JSON number (C4-9)
const estimateMinorOf = (f) => { if (f.extraMoney == null || !f.currency || !stateCounts(f) || moneyRefused(f)) return null; const m = toMinor(f.extraMoney, f.currency); return Number.isSafeInteger(m) ? m : null; };
// NS: true when a finding states an amount that cannot be held exactly (not null, not finite-safe), or one figure.js refuses. Such a group total is unavailable, never a rounded sum.
const unsafeMoney = (v, f) => v != null && ((f.currency && !Number.isSafeInteger(toMinor(v, f.currency))) || moneyRefused(f));
const cleanPeriod = (p) => !p.pruned && (!p.state || p.state === 'clean');
const STRENGTH_ORDER = { strong: 3, moderate: 2, weak: 1 };

export const TREND_LIMITS = Object.freeze({ minHistory: 4, madK: 3, minAbsoluteMinor: 500, madFloorShare: 0.1 });

/** Per period, per currency, per rule: money in minor units. Held or pruned periods are listed but excluded from baselines. */
export function clientTrend(client) {
  const ps = [...client.periods].sort((a, b) => (a.order < b.order ? -1 : a.order > b.order ? 1 : 0));
  const rows = ps.map((p) => {
    const by = {}; const unsafeCells = [];
    for (const f of p.findings ?? []) { if (unsafeMoney(f.money, f)) { if (!unsafeCells.some((u) => u.currency === f.currency && u.rule === f.rule)) unsafeCells.push({ currency: f.currency, rule: f.rule }); continue; } const m = minorOf(f); if (m == null) continue; const c = (by[f.currency] ??= {}); if (unsafeCells.some((u) => u.currency === f.currency && u.rule === f.rule)) continue; const next = (c[f.rule] ?? 0) + m; if (!Number.isSafeInteger(next)) { delete c[f.rule]; unsafeCells.push({ currency: f.currency, rule: f.rule }); continue; } c[f.rule] = next; }
    for (const u of unsafeCells) if (by[u.currency]) delete by[u.currency][u.rule]; // NS: an unavailable cell is flagged in unsafeCells, never a partial or rounded figure
    return { periodId: p.periodId, order: p.order, usableAsBaseline: cleanPeriod(p), byCurrency: by, ...(unsafeCells.length ? { unsafeCells } : {}) };
  });
  const abnormal = [];
  const last = rows[rows.length - 1];
  if (last && last.usableAsBaseline) {
    const hist = rows.slice(0, -1).filter((r) => r.usableAsBaseline);
    for (const [cur, rules] of Object.entries(last.byCurrency)) for (const [rule, v] of Object.entries(rules)) {
      // A clean earlier period with no figure for this rule is a period in which nothing was found for it. It is not a figure of zero, and putting
      // it in as one made the median and MAD zero, so the floor below took over and a modest figure printed a score in the thousands. Only the
      // periods that carry a figure for this rule and currency enter the baseline, and the basis says how many did.
      const xs = hist.map((r) => r.byCurrency[cur]?.[rule]).filter((x) => Number.isFinite(x));
      if (xs.length < TREND_LIMITS.minHistory) { continue; }
      const med = median(xs); const mad = median(xs.map((x) => Math.abs(x - med)));
      const madZero = mad === 0;
      const scale = Math.max(1.4826 * mad, TREND_LIMITS.madFloorShare * Math.max(med, 1));
      const z = (v - med) / scale;
      if (z >= TREND_LIMITS.madK && v - med >= TREND_LIMITS.minAbsoluteMinor) abnormal.push({ clientId: client.clientId, periodId: last.periodId, currency: cur, rule, valueMinor: v, baselineMedianMinor: med, robustZ: Math.round(z * 10) / 10, basis: { periods: xs.length, earlierCleanPeriods: hist.length, earlierPeriodsWithoutFigure: hist.length - xs.length, spread: madZero ? 'zero: the earlier figures were identical, so the score uses a floor of 10% of the median, not a measured spread' : 'MAD of the earlier figures', method: 'median and MAD of earlier clean periods, same currency and rule', k: TREND_LIMITS.madK }, class: 'unusual_for_this_client', text: 'Higher than this client\'s own earlier periods. A higher figure can come from more sales or from a real change; it is not shown to break a rule.' + (madZero ? ' The earlier figures were all the same, so there is no measured spread and the score below rests on a floor of 10% of the median.' : '') });
    }
  } else if (last) { /* held period: no abnormal list, the hold comes first */ }
  const insufficient = rows.filter((r) => r.usableAsBaseline).length - 1 < TREND_LIMITS.minHistory;
  return { clientId: client.clientId, rows, abnormal, ...(rows.some((r) => r.unsafeCells) ? { unsafeCells: rows.filter((r) => r.unsafeCells).flatMap((r) => r.unsafeCells.map((u) => ({ periodId: r.periodId, ...u }))), unsafeNote: UNSAFE_TOTAL_TEXT } : {}), insufficientHistory: insufficient, note: insufficient ? `Fewer than ${TREND_LIMITS.minHistory} earlier clean periods: no unusual-period flag is produced.` : null };
}

/** How long each finding identity has been present across consecutive periods (counting 'continuing' evidence from the compare). */
export function persistence(client, compareFn) {
  const ps = [...client.periods].sort((a, b) => (a.order < b.order ? -1 : a.order > b.order ? 1 : 0));
  const chains = new Map();
  for (let i = 0; i < ps.length; i++) {
    for (const f of ps[i].findings ?? []) { const k = findingKey(f); const c = chains.get(k.key) ?? { key: k.key, rule: f.rule, sku: f.sku ?? null, currency: f.currency ?? null, periods: [], validation: k.validation }; c.periods.push({ periodId: ps[i].periodId, i, moneyMinor: minorOf(f), kind: 'finding' }); chains.set(k.key, c); }
  }
  if (compareFn) for (let i = 1; i < ps.length; i++) { const r = compareFn(ps[i - 1], ps[i]); for (const c of r.continuing) { const ch = chains.get(c.key); if (ch && !ch.periods.some((x) => x.i === i)) ch.periods.push({ periodId: ps[i].periodId, i, moneyMinor: null, kind: 'continuing' }); } }
  return [...chains.values()].map((c) => { c.periods.sort((a, b) => a.i - b.i); let run = 1, best = 1; for (let j = 1; j < c.periods.length; j++) { run = c.periods[j].i === c.periods[j - 1].i + 1 ? run + 1 : 1; best = Math.max(best, run); } return { ...c, periodsPresent: c.periods.length, longestConsecutive: best, firstSeenPeriodId: c.periods[0].periodId }; }).filter((c) => c.periodsPresent >= 2).sort((a, b) => b.longestConsecutive - a.longestConsecutive);
}

// ---- portfolio: the same pattern at several clients ----
const grpKey = (f) => [f.rule, String(f.marketplace ?? '').toLowerCase(), f.currency ?? '', String(f.feeLine ?? f.descriptionLabel ?? '').toLowerCase()].join('\u001f');

/** Same rule, marketplace, currency and fee line at two or more clients, in each client's latest period (or all periods when `allPeriods`). */
export function repeatProblems(clients, { allPeriods = false } = {}) {
  const g = new Map();
  for (const c of clients) {
    const ps = [...c.periods].sort((a, b) => (a.order < b.order ? -1 : 1));
    const use = allPeriods ? ps : ps.slice(-1);
    for (const p of use) { if (!cleanPeriod(p)) continue; for (const f of p.findings ?? []) {
      if (!['D1', 'D4', 'D5', 'D6', 'D7'].includes(f.rule)) continue; // rules where a shared fee line is meaningful
      const k = grpKey(f); const e = g.get(k) ?? { rule: f.rule, marketplace: f.marketplace ?? null, currency: f.currency ?? null, feeLine: f.feeLine ?? f.descriptionLabel ?? null, items: [] };
      const moneyMinor = minorOf(f), estimateMinor = estimateMinorOf(f);
      e.items.push({ clientId: c.clientId, periodId: p.periodId, sku: f.sku ?? null, moneyMinor, estimateMinor, moneyUnsafe: unsafeMoney(f.money, f), estimateUnsafe: unsafeMoney(f.extraMoney, f), confidence: f.confidence ?? null, estimateOnly: f.claimState === 'estimate_only' || (moneyMinor == null && estimateMinor != null), key: findingKey(f).key }); g.set(k, e); } }
  }
  const out = [];
  for (const e of g.values()) {
    const clientsHit = new Set(e.items.map((x) => x.clientId)); if (clientsHit.size < 2) continue;
    const consistent = e.items.filter((x) => x.confidence === 'consistent').length;
    const strength = clientsHit.size >= 3 && consistent / e.items.length >= 0.8 ? 'strong' : consistent ? 'moderate' : 'weak';
    // NS: a total that cannot be held exactly is unavailable, never a rounded Number. Every item is checked, and the running sum is checked at each
    // step by sumMinor (the one helper that owns this); an item whose own figure is not exact makes the whole total unavailable rather than counting
    // as zero, which is what `?? 0` used to do. A Number sum can land back inside the safe range after losing precision, so the total is never trusted
    // on its own value.
    const moneyNotExact = e.items.some((x) => x.moneyUnsafe || (x.moneyMinor != null && !Number.isSafeInteger(x.moneyMinor)));
    const estNotExact = e.items.some((x) => x.estimateUnsafe || (x.estimateMinor != null && !Number.isSafeInteger(x.estimateMinor)));
    const moneySum = moneyNotExact ? null : sumMinor(e.items.map((x) => x.moneyMinor).filter((v) => v != null));
    const estSum = estNotExact ? null : sumMinor(e.items.map((x) => x.estimateMinor).filter((v) => v != null));
    const totalUnsafe = moneyNotExact || moneySum == null;
    const estimateUnsafe = estNotExact || estSum == null;
    const money = totalUnsafe ? null : moneySum; const est = estimateUnsafe ? null : estSum;
    // Estimate money is never added into the money total. It is shown as its own labelled total (C4-7), and the
    // group is an estimate only when no item in it carries a confirmed figure, whatever the rule (C4-7b).
    const totalIsEstimate = e.items.every((x) => x.moneyMinor == null) && e.items.some((x) => x.estimateMinor != null);
    out.push({ ...e, clients: [...clientsHit].sort(), clientCount: clientsHit.size, strength, totalMinor: money, estimateMinor: est, ...(totalUnsafe ? { totalUnsafe: true } : {}), ...(estimateUnsafe ? { estimateUnsafe: true } : {}), totalIsEstimate, basis: 'Number of clients and share of findings the engine marked consistent. An ordinal label of how alike the files are. Not a probability.', note: 'Each client\'s money is its own. The same pattern at several clients is a reason to look, not proof that it is wrong. Estimate totals are estimates: not confirmed, not claimable.' });
  }
  return rank(out, (x) => x.totalMinor ?? -Infinity);
}

/** Step events: engine D1 steps (exact first day) and period-boundary changes from fee-history (a day interval). */
export function stepEvents(client, boundaryChanges = []) {
  const ev = [];
  for (const p of client.periods) for (const f of p.findings ?? []) if (f.rule === 'D1' && f.firstDay && f.baselinePerUnit && f.newPerUnit) ev.push({ clientId: client.clientId, periodId: p.periodId, sku: f.sku, marketplace: f.marketplace ?? '', currency: f.currency, feeLine: f.feeLine, from: t(f.firstDay), to: t(f.firstDay), ratio: f.newPerUnit / f.baselinePerUnit, source: 'engine_D1' });
  for (const b of boundaryChanges) { const old = b.lastSeenAtOld.reduce((m, r) => (r.day > m ? r.day : m), ''), nw = b.firstSeenAtNew.reduce((m, r) => (m === '' || r.day < m ? r.day : m), ''); if (old && nw) ev.push({ clientId: client.clientId, periodId: b.toPeriodId, sku: b.sku, marketplace: b.marketplace, currency: b.currency, feeLine: b.feeLine, from: t(old), to: t(nw), ratio: b.ratio, source: 'period_boundary' }); }
  return ev;
}
export const MARKET_WIDE = Object.freeze({ minClients: 3, slackDays: 3, ratioTolerance: 0.01, permutations: 200, maxChanceP: 0.05 });
// seeded so the same input always gives the same answer
function prng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let x = Math.imul(a ^ (a >>> 15), 1 | a); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }; }
function clusterGroup(s) { // s sorted by from; returns [{ members:[idx], lo, hi, clients:Set }]
  const used = new Set(), out = [];
  for (let i = 0; i < s.length; i++) {
    if (used.has(i)) continue;
    const members = [i]; let lo = s[i].from, hi = s[i].to;
    for (let j = i + 1; j < s.length; j++) {
      if (used.has(j)) continue;
      const near = s[j].from <= hi + MARKET_WIDE.slackDays * DAY && s[j].to >= lo - MARKET_WIDE.slackDays * DAY;
      const r0 = median(members.map((m) => s[m].ratio));
      if (near && Math.abs(s[j].ratio / r0 - 1) <= MARKET_WIDE.ratioTolerance) { members.push(j); lo = Math.min(lo, s[j].from); hi = Math.max(hi, s[j].to); }
    }
    const clients = new Set(members.map((m) => s[m].clientId)); if (clients.size < MARKET_WIDE.minClients) continue;
    members.forEach((m) => used.add(m)); out.push({ members, lo, hi, clients });
  }
  return out;
}
/** Chance check: put the same events on random days across the data span and see how often a cluster this large
 *  appears by luck. Events pinned to a settlement edge by period-boundary detection do not get random days: they
 *  are placed on one of the pinned edges observed in the data, so a shared calendar edge is priced as the
 *  coincidence it is, not as luck over the whole span (C4-12). */
const isPinned = (e) => e.source === 'period_boundary' || e.from !== e.to;
function chanceP(s, observed, span) {
  const R = prng(s.length * 7919 + Math.round(span.from / DAY)); let ge = 0;
  const nDays = Math.max(1, Math.round((span.to - span.from) / DAY) + 1);
  const edges = [...new Set(s.filter(isPinned).map((e) => e.from))];
  for (let k = 0; k < MARKET_WIDE.permutations; k++) {
    const sh = s.map((e) => {
      const f = isPinned(e) && edges.length ? edges[Math.floor(R() * edges.length)] : span.from + Math.floor(R() * nDays) * DAY;
      return { ...e, from: f, to: f + (e.to - e.from) };
    }).sort((a, b) => a.from - b.from);
    const best = Math.max(0, ...clusterGroup(sh).map((c) => c.clients.size)); if (best >= observed) ge++;
  }
  return (ge + 1) / (MARKET_WIDE.permutations + 1);
}
/** Cluster step events that several unrelated clients show in the same days on the same fee line with a similar ratio.
 *  A cluster is kept only when a random-day test says it is unlikely to be luck (chanceP <= maxChanceP). */
export function marketWideSteps(events, opts = {}) {
  // the data span the luck check spreads events over: given by the caller, else the range of all events, at least 56 days
  const lo0 = Math.min(...events.map((e) => e.from)), hi0 = Math.max(...events.map((e) => e.to));
  const span = { from: opts.spanFrom ?? lo0, to: Math.max(opts.spanTo ?? hi0, (opts.spanFrom ?? lo0) + 55 * DAY) };
  const by = new Map();
  for (const e of events) { if (e.ratio <= 1) continue; const k = [e.marketplace.toLowerCase(), e.currency, String(e.feeLine).toLowerCase()].join('\u001f'); (by.get(k) ?? by.set(k, []).get(k)).push(e); }
  const out = [];
  for (const evs of by.values()) {
    const s = [...evs].sort((a, b) => a.from - b.from);
    for (const c of clusterGroup(s)) {
      const p = chanceP(s, c.clients.size, span); if (p > MARKET_WIDE.maxChanceP) continue;
      const members = c.members, cl = c.clients, lo = c.lo, hi = c.hi;
      const exact = members.every((m) => s[m].from === s[m].to);
      out.push({ marketplace: s[members[0]].marketplace, currency: s[members[0]].currency, feeLine: s[members[0]].feeLine, windowFrom: new Date(lo).toISOString().slice(0, 10), windowTo: new Date(hi).toISOString().slice(0, 10), medianRatio: Math.round(median(members.map((m) => s[m].ratio)) * 1000) / 1000, clientCount: cl.size, clients: [...cl].sort(), skuCount: new Set(members.map((m) => s[m].clientId + '|' + s[m].sku)).size, events: members.map((m) => ({ clientId: s[m].clientId, sku: s[m].sku, source: s[m].source })), chanceP: Math.round(p * 1000) / 1000, strength: cl.size >= 5 && exact && p <= 0.01 ? 'strong' : 'moderate',
        basis: `at least ${MARKET_WIDE.minClients} unrelated clients, same fee line and marketplace, first days within ${MARKET_WIDE.slackDays} days, ratio within ${MARKET_WIDE.ratioTolerance * 100}%; kept only if a ${MARKET_WIDE.permutations}-run luck test over the data span gives this many clients together by luck in at most ${MARKET_WIDE.maxChanceP * 100}% of runs (chanceP). In that test, events detected at a period boundary stay on the settlement edges observed in the data, because those edges are shared across sellers; other events get random days. chanceP is a luck check on the dates, not a probability about the change itself.`,
        text: 'Several clients show the same change on the same fee line in the same days. That is consistent with something shared (a marketplace-side change or a common setting). It does not say whether the change is allowed: compare it with Amazon\'s published fee notices for those dates before filing anything per client.' });
    }
  }
  return rank(out, (x) => x.clientCount);
}

function rank(list, value) { return list.sort((a, b) => (STRENGTH_ORDER[b.strength] - STRENGTH_ORDER[a.strength]) || ((value(a) === value(b)) ? 0 : (value(b) > value(a) ? 1 : -1))); } // NS: null/unsafe values (-Infinity) sort last; -Infinity - -Infinity is never computed

/** One view for the office: unusual periods, repeat problems, shared steps. Lists are per currency lanes where money is shown. */
export function portfolioView(clients, compareFn, boundaryByClient = {}) {
  const trends = clients.map(clientTrend);
  const events = clients.flatMap((c) => stepEvents(c, boundaryByClient[c.clientId] ?? []));
  return {
    unusualPeriods: trends.flatMap((t_) => t_.abnormal).sort((a, b) => b.robustZ - a.robustZ),
    repeatProblems: repeatProblems(clients),
    marketWide: marketWideSteps(events),
    persistent: clients.map((c) => ({ clientId: c.clientId, chains: persistence(c, compareFn).slice(0, 10) })).filter((x) => x.chains.length),
    clientsWithoutHistory: trends.filter((x) => x.insufficientHistory).map((x) => x.clientId),
  };
}
