// derive/globals: SKUs with enough data and the set of steps that look like one account-wide change. Feeds D1 and D2.
import { median } from '../shared.js';

export function deriveGlobals(c) {
  const { p, series, upSteps } = c;
  // An account-wide change is judged inside one marketplace and one currency: fees differ per marketplace, and SKUs of another marketplace or currency neither confirm nor dilute it.
  const activeSkus = new Set(); const activeBy = new Map();
  for (const [k, arr] of series) if (arr.length >= p.minBase + p.minRun) { const [sku, , cur, mkt] = k.split('\u0000'); activeSkus.add(sku); const g = cur + '|' + (mkt ?? ''); if (!activeBy.has(g)) activeBy.set(g, new Set()); activeBy.get(g).add(sku); }
  const gk = (s) => s.cur + '|' + (s.mkt ?? '');
  const byDay = new Map(); for (const s of upSteps) { const key = gk(s) + '|' + s.desc; if (!byDay.has(key)) byDay.set(key, []); byDay.get(key).push(s); }
  const globalMembers = new Set();
  for (const group of byDay.values()) {
    const sorted = [...group].sort((a, b) => a.seg.rows[0].t - b.seg.rows[0].t);
    for (let a = 0; a < sorted.length; a++) {
      const t0 = sorted[a].seg.rows[0].t; const win = sorted.filter((s) => Math.abs(s.seg.rows[0].t - t0) <= 2 * 86400000);
      const med = median(win.map((s) => s.pct)); const sim = win.filter((s) => Math.abs(s.pct - med) <= p.globalSpreadPts);
      if (sim.length >= p.globalMinSkus && sim.length >= Math.ceil((activeBy.get(gk(sorted[a])) ?? activeSkus).size * p.globalSharePct / 100)) { for (const s of sim) globalMembers.add(s); }
    }
  }
  for (const g of [...new Set([...globalMembers].map(gk))]) { const mem = [...globalMembers].filter((m) => gk(m) === g); // a sparse SKU may show its first post-change line days later: same percentage, and its earlier level was seen before the change day
    const t0 = Math.min(...mem.map((m) => m.seg.rows[0].t)); const med = median(mem.map((m) => m.pct));
    for (const s of upSteps) if (!globalMembers.has(s) && gk(s) === g && Math.abs(s.pct - med) <= p.globalSpreadPts && s.seg.rows[0].t >= t0 && s.prev.rows[s.prev.rows.length - 1].t <= t0) globalMembers.add(s);
  }
  return { activeSkus, activeBy, globalMembers };
}
