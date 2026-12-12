// derive/globals: SKUs with enough data and the set of steps that look like one account-wide change. Feeds D1 and D2.
import { median } from '../shared.js';

export function deriveGlobals(c) {
  const { p, series, upSteps } = c;
  const activeSkus = new Set(); for (const [k, arr] of series) if (arr.length >= p.minBase + p.minRun) activeSkus.add(k.split('\u0000')[0]);
  // Group key: currency | marketplace | fee description. Fees differ legitimately per marketplace, so steps in two marketplaces are never one account-wide change,
  // and the share of active SKUs is counted inside the marketplace (and currency) the steps are in.
  const gk = (cur, mkt) => cur + '|' + (mkt ?? '');
  const activeByGroup = new Map(); for (const [k, arr] of series) if (arr.length >= p.minBase + p.minRun) { const [sku, , cur, mkt] = k.split('\u0000'); const g = gk(cur, mkt); if (!activeByGroup.has(g)) activeByGroup.set(g, new Set()); activeByGroup.get(g).add(sku); }
  const byDay = new Map(); for (const s of upSteps) { const key = gk(s.cur, s.mkt) + '|' + s.desc; if (!byDay.has(key)) byDay.set(key, []); byDay.get(key).push(s); }
  const globalMembers = new Set();
  for (const group of byDay.values()) {
    const sorted = [...group].sort((a, b) => a.seg.rows[0].t - b.seg.rows[0].t);
    const need = (a) => Math.ceil((activeByGroup.get(gk(sorted[a].cur, sorted[a].mkt))?.size ?? activeSkus.size) * p.globalSharePct / 100);
    if (sorted.some((s) => !Number.isFinite(s.seg.rows[0].t) || !Number.isFinite(s.pct))) { windowsSlow(sorted, p, need, globalMembers); continue; }
    windowsFast(sorted, p, need, globalMembers);
  }
  // a sparse SKU may show its first post-change line days later: same percentage, same currency, marketplace and fee description, and its earlier level was seen before the change day
  const members = [...globalMembers]; const groups = new Map();
  for (const m of members) { const k = gk(m.cur, m.mkt) + '|' + m.desc; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(m); }
  const stepsByCur = new Map(); for (const s of upSteps) { if (!stepsByCur.has(s.cur)) stepsByCur.set(s.cur, []); stepsByCur.get(s.cur).push(s); } // only groups that HAVE members are scanned, and only within their currency
  for (const [k, ms] of groups) {
    const t0 = Math.min(...ms.map((m) => m.seg.rows[0].t)); const med = median(ms.map((m) => m.pct));
    for (const s of stepsByCur.get(ms[0].cur) ?? []) if (!globalMembers.has(s) && gk(s.cur, s.mkt) + '|' + s.desc === k && Math.abs(s.pct - med) <= p.globalSpreadPts && s.seg.rows[0].t >= t0 && s.prev.rows[s.prev.rows.length - 1].t <= t0) globalMembers.add(s);
  }
  return { activeSkus, activeByGroup, globalMembers };
}

// Reference implementation of the window test: for each step, every step within 2 days; kept for inputs with non-finite times or percentages and as the oracle in test/c-runtime/globals-equivalence.test.js.
export function windowsSlow(sorted, p, need, globalMembers) {
  for (let a = 0; a < sorted.length; a++) {
    const t0 = sorted[a].seg.rows[0].t; const win = sorted.filter((s) => Math.abs(s.seg.rows[0].t - t0) <= 2 * 86400000);
    const med = median(win.map((s) => s.pct)); const sim = win.filter((s) => Math.abs(s.pct - med) <= p.globalSpreadPts);
    if (sim.length >= p.globalMinSkus && sim.length >= need(a)) { for (const s of sim) globalMembers.add(s); }
  }
}

// Same result as windowsSlow in O(n log n) for the usual case. The window is a contiguous run of the time-sorted steps (two pointers); the median and the count of steps within the spread come from a Fenwick tree over the
// percentage ranks; members are added in the same order as before, visiting only steps not yet added (a skip list), so one account-wide change of n steps no longer costs n x n.
export function windowsFast(sorted, p, need, globalMembers) {
  const n = sorted.length; if (!n) return; const W = 2 * 86400000;
  for (let i = 1; i < n; i++) if (sorted[i].seg.rows[0].t < sorted[i - 1].seg.rows[0].t) return windowsSlow(sorted, p, need, globalMembers); // the two-pointer window needs time order; never return a different answer if the sort changes
  const t = sorted.map((s) => s.seg.rows[0].t), pct = sorted.map((s) => s.pct);
  const vals = [...new Set(pct)].sort((x, y) => x - y), rank = new Map(vals.map((v, i) => [v, i + 1])), R = vals.length, bit = new Int32Array(R + 1);
  const add = (r, d) => { for (; r <= R; r += r & -r) bit[r] += d; };
  const prefix = (r) => { let c = 0; for (; r > 0; r -= r & -r) c += bit[r]; return c; };
  let top = 1; while (top * 2 <= R) top *= 2;
  const kth = (k) => { let pos = 0; for (let b = top; b; b >>= 1) if (pos + b <= R && bit[pos + b] < k) { pos += b; k -= bit[pos]; } return vals[pos]; }; // k is 1-based
  const rk = pct.map((v) => rank.get(v));
  const next = new Int32Array(n + 2); for (let i = 0; i < n + 2; i++) next[i] = i;
  const find = (i) => { let r = i; while (next[r] !== r) r = next[r]; while (next[i] !== r) { const j = next[i]; next[i] = r; i = j; } return r; };
  let lo = 0, hi = 0; // window is [lo, hi)
  for (let a = 0; a < n; a++) {
    while (hi < n && t[hi] - t[a] <= W) { add(rk[hi], 1); hi++; } // t sorted ascending, so Math.abs(t - t0) <= W is t - t0 <= W for t at or after a
    while (lo < a && t[a] - t[lo] > W) { add(rk[lo], -1); lo++; }
    const w = hi - lo, m = w >> 1; const med = w % 2 ? kth(m + 1) : (kth(m) + kth(m + 1)) / 2;
    // distinct values within the spread of med form an interval: first value >= med splits a falling side from a rising side
    let L = 0, H = R; while (L < H) { const mid = (L + H) >> 1; if (vals[mid] >= med) H = mid; else L = mid + 1; } const split = L;
    let l = 0, h = split; while (l < h) { const mid = (l + h) >> 1; if (Math.abs(vals[mid] - med) <= p.globalSpreadPts) h = mid; else l = mid + 1; } const firstIn = l;
    l = split; h = R; while (l < h) { const mid = (l + h) >> 1; if (Math.abs(vals[mid] - med) <= p.globalSpreadPts) l = mid + 1; else h = mid; } const lastIn = l; // exclusive
    const simCount = lastIn > firstIn ? prefix(lastIn) - prefix(firstIn) : 0;
    if (simCount >= p.globalMinSkus && simCount >= need(a)) {
      for (let i = find(lo); i < hi; i = find(i + 1)) { if (Math.abs(pct[i] - med) <= p.globalSpreadPts) { globalMembers.add(sorted[i]); next[i] = i + 1; } }
    }
  }
}
