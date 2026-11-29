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
    for (let a = 0; a < sorted.length; a++) {
      const t0 = sorted[a].seg.rows[0].t; const win = sorted.filter((s) => Math.abs(s.seg.rows[0].t - t0) <= 2 * 86400000);
      const med = median(win.map((s) => s.pct)); const sim = win.filter((s) => Math.abs(s.pct - med) <= p.globalSpreadPts);
      if (sim.length >= p.globalMinSkus && sim.length >= Math.ceil((activeByGroup.get(gk(sorted[a].cur, sorted[a].mkt))?.size ?? activeSkus.size) * p.globalSharePct / 100)) { for (const s of sim) globalMembers.add(s); }
    }
  }
  // a sparse SKU may show its first post-change line days later: same percentage, same currency, marketplace and fee description, and its earlier level was seen before the change day
  const members = [...globalMembers]; const groups = new Map();
  for (const m of members) { const k = gk(m.cur, m.mkt) + '|' + m.desc; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(m); }
  for (const [k, ms] of groups) {
    const t0 = Math.min(...ms.map((m) => m.seg.rows[0].t)); const med = median(ms.map((m) => m.pct));
    for (const s of upSteps) if (!globalMembers.has(s) && gk(s.cur, s.mkt) + '|' + s.desc === k && Math.abs(s.pct - med) <= p.globalSpreadPts && s.seg.rows[0].t >= t0 && s.prev.rows[s.prev.rows.length - 1].t <= t0) globalMembers.add(s);
  }
  return { activeSkus, activeByGroup, globalMembers };
}
