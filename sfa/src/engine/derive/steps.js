// derive/steps: D1 level segmentation per series (running median). Feeds D1, D2 and D4.
import { median, within, isStep, RunMedian, plainToken, pl, vb } from '../shared.js';

// Rows up to the point where the old level comes back. If it comes back, the new run must fill the whole look-ahead (2*minRun-1 rows): a shorter run that returns is treated as stray lines, as before.
const untilOld = (win, level, p) => { const k = win.findIndex((y) => within(y.unit, level, p)); if (k < 0) return win; return k >= 2 * p.minRun - 1 ? win.slice(0, k) : []; };

const r2n = (v) => Math.round(v * 10000) / 10000;
export function deriveSteps(c) {
  const { p, unchecked, series } = c;
  const steps = []; const lastSegOf = new Map(); const belowThreshold = new Map(); let belowThresholdUnknownCurrency = 0; const belowThresholdItems = []; let shortChangeSeries = 0; const shortChangeSkus = [];
  for (const [k, arr] of series) {
    const [sku, desc, cur, mkt] = k.split('\u0000');
    if (arr.length < p.minBase + p.minRun) { unchecked.push({ rule: 'D1', sku, whatWouldUnlockIt: 'Upload settlement files that cover more of the period.', reason: `Only ${pl(arr.length, 'usable line', 'usable lines')} of ${plainToken(desc, 'one fee type')}. At least ${p.minBase + p.minRun} are needed to see a step.` }); continue; }
    // Robust segmentation: a level is the median of its rows; a new level needs minRun rows near it inside the next 2*minRun rows and none near the old level.
    const segs = []; let seg = [arr[0]]; let rm = new RunMedian(); rm.add(arr[0].unit); let level = arr[0].unit;
    let i = 1;
    while (i < arr.length) {
      const x = arr[i];
      if (within(x.unit, level, p)) { seg.push(x); rm.add(x.unit); level = rm.median(); i++; continue; }
      // The new level is judged on the rows BEFORE the old level comes back: a temporary step that returns to the old level is still a step (F8).
      const win = untilOld(arr.slice(i, i + 2 * p.minRun), level, p);
      const near = win.filter((y) => within(y.unit, x.unit, p)).length;
      const ok = isStep(x.unit, level, p) && near >= p.minRun && win.length >= p.minRun && near / win.length >= 0.6;
      if (ok && seg.length >= p.minBase) {
        // rows of the new segment: everything from i until the level changes again; stray rows that are not near the level stay in the segment as outliers
        segs.push({ level, rows: seg }); seg = [x]; rm = new RunMedian(); rm.add(x.unit); level = x.unit; i++;
        while (i < arr.length) { const y = arr[i]; if (within(y.unit, level, p)) { seg.push(y); rm.add(y.unit); level = rm.median(); i++; continue; }
          const w2 = untilOld(arr.slice(i, i + 2 * p.minRun), level, p); const n2 = w2.filter((z) => within(z.unit, y.unit, p)).length;
          if (isStep(y.unit, level, p) && n2 >= p.minRun && w2.length >= p.minRun && n2 / w2.length >= 0.6) break; seg.push(y); rm.add(y.unit); i++; }
        continue;
      }
      i++; /* stray line or run too short: left out of the level */
    }
    segs.push({ level, rows: seg }); lastSegOf.set(k, segs[segs.length - 1]);
    // A change on the last lines of the series, fewer than minRun and not followed by anything: too short to confirm. Listed as not checked, never a finding.
    { let t = 0; while (t < arr.length - 1 && !within(arr[arr.length - 1 - t].unit, level, p) && isStep(arr[arr.length - 1 - t].unit, level, p) && within(arr[arr.length - 1 - t].unit, arr[arr.length - 1].unit, p)) t++; if (t >= 1 && t < p.minRun && seg.length >= p.minBase) unchecked.push({ rule: 'D1', sku, whatWouldUnlockIt: 'Upload settlement files that cover more of the period, so the new level has at least ' + p.minRun + ' lines.', reason: `A change in ${plainToken(desc, 'one fee type')} may begin on ${arr[arr.length - t].day} in the last ${pl(t, 'line', 'lines')} of the file. That is too few lines to confirm a step. No amount is calculated for this possible change.` }); }
    // Earlier level too short: the first segment never reached minBase lines, so no level is established and a later change
    // can never be confirmed. This was silent when no Fee Preview was loaded (the D4 note is the other place it shows). Listed, never a finding (B10).
    { const endIdx = arr.lastIndexOf(seg[seg.length - 1]); const rest = arr.slice(endIdx + 1);
      if (seg.length < p.minBase && rest.some((y) => isStep(y.unit, level, p))) unchecked.push({ rule: 'D1', sku, whatWouldUnlockIt: 'Upload settlement files that cover more of the period.', reason: `The earlier fee level of ${plainToken(desc, 'one fee type')} has only ${pl(seg.length, 'line', 'lines')}. At least ${p.minBase} are needed before a change can be confirmed, so the later lines are not flagged.` }); }
    // A series with no step whose first and last levels differ by more than the level tolerance but less than the step threshold: seen, not flagged, and counted so a zero result is not read as "no change at all".
    // A short change: one or more rows (fewer than minRun) at a different level, with rows at the old level before and after. Too short to be a step, so it is counted for the seller and never flagged.
    if (segs.length === 1) { const lv = segs[0].level; let i = 0, hit = false; while (i < arr.length) { if (!within(arr[i].unit, lv, p) && isStep(arr[i].unit, lv, p)) { let j = i; while (j < arr.length && !within(arr[j].unit, lv, p) && isStep(arr[j].unit, lv, p)) j++; if (i > 0 && j < arr.length && within(arr[i - 1].unit, lv, p) && within(arr[j].unit, lv, p) && j - i < p.minRun) hit = true; i = j; } else i++; } if (hit) { shortChangeSeries++; if (sku && !shortChangeSkus.includes(sku)) shortChangeSkus.push(sku); } }
    if (segs.length === 1) { const lead = median(arr.slice(0, p.minBase).map((x) => x.unit)), tail = median(arr.slice(-p.minRun).map((x) => x.unit)); if (!within(tail, lead, p) && !isStep(tail, lead, p)) { belowThresholdItems.push({ sku: plainToken(sku, 'one SKU'), currency: /^[A-Z]{3}$/.test(String(cur ?? '')) ? cur : null, from: r2n(lead), to: r2n(tail) }); if (/^[A-Z]{3}$/.test(String(cur ?? ''))) belowThreshold.set(cur, (belowThreshold.get(cur) ?? 0) + 1); else belowThresholdUnknownCurrency++; } }
    for (let s = 1; s < segs.length; s++) {
      const prev = segs[s - 1], cur_ = segs[s];
      if (cur_.rows.length < p.minRun) continue;
      steps.push({ sku, desc, cur, mkt, prev, seg: cur_, up: cur_.level > prev.level, next: segs[s + 1] ?? null, firstDay: cur_.rows[0].day, pct: (cur_.level - prev.level) / prev.level * 100 });
    }
  }
  const upSteps = steps.filter((s) => s.up);
  return { steps, lastSegOf, upSteps, belowThreshold, belowThresholdItems, belowThresholdUnknownCurrency, shortChangeSeries, shortChangeSkus };
}
