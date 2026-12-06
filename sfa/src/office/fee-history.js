// B4: fee-level history. A per-period digest of the per-unit FBA fee level of every SKU and fee line, with source file
// hash and line, and a timeline across periods. Pure functions over parsed settlement rows (parseSettlement().rows).
//
// What it adds over per-period audits: the engine needs at least 3 earlier lines inside ONE audited window to see
// a step. A step that falls on a period boundary, or in the first days of a period, is invisible to a per-period run.
// The timeline compares the level at the end of one period with the level at the start of the next and lists a
// boundary change with the rows on both sides. It is an observation of the seller's own file, never a claim:
// the estimate it carries is flagged estimate_only and is not claimable money.
import { classifyPair } from '../ingest/dictionary.js';
import { exponentOf } from '../contracts/currency.js';

export const HISTORY_LIMITS = Object.freeze({ minRowsPerLevel: 3, edgeRows: 5, minEdgeAgreement: 3, minChangeRatio: 0.01, minChangeMinor: 2 }); // history display limits only; the engine's detection thresholds are untouched
const isoDay = /^\d{4}-\d{2}-\d{2}$/;
const gkey = (g) => [g.marketplace, g.currency, g.sku, g.feeLine].join('\u001f');

function mode(values) {
  const m = new Map(); for (const v of values) m.set(v, (m.get(v) ?? 0) + 1);
  let best = null, n = 0; for (const [v, c] of m) if (c > n || (c === n && v < best)) { best = v; n = c; }
  return { value: best, count: n };
}

/** rows: parseSettlement rows. ctx: { fileSha256?: string|string[] (per file index) }. */
export function feeLevelDigest(rows, ctx = {}) {
  const sha = (i) => (Array.isArray(ctx.fileSha256) ? ctx.fileSha256[i] : ctx.fileSha256) ?? null;
  const itemQty = new Map();
  for (const x of rows) if (x.desc === 'Principal' && x.qty && x.orderId && classifyPair(x.amountType, x.desc) === 'item_price') itemQty.set([x.orderId, x.orderItemCode, x.currency].join('|'), x.qty);
  const groups = new Map(); let unusable = 0;
  for (const x of rows) {
    if (classifyPair(x.amountType, x.desc) !== 'fba_fee') continue;
    if (!(x.amount < 0) || /refund|reversal/i.test(String(x.type ?? ''))) continue;
    const qty = x.qty || itemQty.get([x.orderId, x.orderItemCode, x.currency].join('|'));
    if (!x.sku || !qty || !x.currency || !x.day || !isoDay.test(x.day)) { unusable++; continue; }
    const g = { marketplace: x.marketplace ?? '', currency: x.currency, sku: x.sku, feeLine: x.desc };
    const k = gkey(g); let e = groups.get(k); if (!e) groups.set(k, e = { ...g, pts: [] });
    e.pts.push({ day: x.day, line: x.line, file: x.file ?? 0, qty, level: Math.round((-x.amount / qty) * 10 ** exponentOf(x.currency)) });
  }
  const out = [];
  for (const e of groups.values()) {
    e.pts.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.file - b.file || a.line - b.line));
    const by = new Map();
    for (const p of e.pts) { let l = by.get(p.level); if (!l) by.set(p.level, l = { perUnitMinor: p.level, rows: 0, units: 0, firstDay: p.day, lastDay: p.day, first: { file: p.file, line: p.line }, last: { file: p.file, line: p.line } }); l.rows++; l.units += p.qty; l.lastDay = p.day; l.last = { file: p.file, line: p.line }; }
    // edge level: the value that most of the first (or last) rows agree on, within a rounding tolerance of 1 minor unit; the median of the agreeing rows
    const edge = (pts) => {
      let best = null;
      for (const c of new Set(pts.map((p) => p.level))) { const hit = pts.filter((p) => Math.abs(p.level - c) <= 1); if (!best || hit.length > best.hit.length || (hit.length === best.hit.length && c < best.c)) best = { c, hit }; }
      if (!best || best.hit.length < HISTORY_LIMITS.minEdgeAgreement) return null;
      const lv = best.hit.map((p) => p.level).sort((a, b) => a - b), lvl = lv[Math.floor((lv.length - 1) / 2)];
      return { perUnitMinor: lvl, agree: best.hit.length, of: pts.length, day: best.hit[0].day, refs: best.hit.slice(0, 3).map((p) => ({ file: p.file, line: p.line, day: p.day, fileSha256: sha(p.file) })), lastDayAtLevel: best.hit[best.hit.length - 1].day };
    };
    const n = HISTORY_LIMITS.edgeRows;
    out.push({
      marketplace: e.marketplace, currency: e.currency, sku: e.sku, feeLine: e.feeLine, rows: e.pts.length, units: e.pts.reduce((a, p) => a + p.qty, 0),
      firstDay: e.pts[0].day, lastDay: e.pts[e.pts.length - 1].day,
      levels: [...by.values()].filter((l) => l.rows >= HISTORY_LIMITS.minRowsPerLevel).map((l) => ({ ...l, fileSha256: sha(l.first.file) })),
      singleRowLevels: [...by.values()].filter((l) => l.rows < HISTORY_LIMITS.minRowsPerLevel).length,
      startEdge: edge(e.pts.slice(0, n)), endEdge: edge(e.pts.slice(-n)),
    });
  }
  out.sort((a, b) => gkey(a).localeCompare(gkey(b)));
  return { groups: out, unusableRows: unusable };
}

/** periods: [{ periodId, label, order, digest }] -> timelines and boundary changes. `order` must be an integer where consecutive periods differ by exactly 1; a gap in `order` marks periods as not adjacent. */
export function feeTimeline(periods) {
  const ps = [...periods].sort((a, b) => (a.order < b.order ? -1 : a.order > b.order ? 1 : 0));
  const idx = new Map(); // gkey -> [{period, group}]
  for (const p of ps) for (const g of p.digest.groups) { const k = gkey(g); if (!idx.has(k)) idx.set(k, []); idx.get(k).push({ p, g }); }
  const timelines = [], boundaryChanges = [];
  for (const [, seq] of idx) {
    const g0 = seq[0].g;
    timelines.push({ marketplace: g0.marketplace, currency: g0.currency, sku: g0.sku, feeLine: g0.feeLine, points: seq.map(({ p, g }) => ({ periodId: p.periodId, label: p.label, startMinor: g.startEdge?.perUnitMinor ?? null, endMinor: g.endEdge?.perUnitMinor ?? null, levels: g.levels.map((l) => ({ perUnitMinor: l.perUnitMinor, rows: l.rows, firstDay: l.firstDay, lastDay: l.lastDay, ref: { ...l.first, fileSha256: l.fileSha256 } })) })) });
    for (let i = 1; i < seq.length; i++) {
      const a = seq[i - 1], b = seq[i];
      // Adjacency is known only from an integer order that differs by exactly 1. Array position is not evidence:
      // periods with no recorded order, or a gap in order, are not adjacent, and no estimate crosses the gap (C4-6).
      const orderKnown = Number.isInteger(a.p.order) && Number.isInteger(b.p.order);
      const adjacent = orderKnown && b.p.order - a.p.order === 1;
      const ea = a.g.endEdge, sb = b.g.startEdge;
      if (!ea || !sb || ea.perUnitMinor === sb.perUnitMinor) continue;
      const delta = sb.perUnitMinor - ea.perUnitMinor;
      // A zero earlier level (a sub-minor per-unit fee) makes the ratio meaningless: the absolute floor decides,
      // and the reported ratio is null, never Infinity (C4-5).
      if (Math.abs(delta) < HISTORY_LIMITS.minChangeMinor || (ea.perUnitMinor > 0 && Math.abs(delta) / ea.perUnitMinor < HISTORY_LIMITS.minChangeRatio)) continue; // rounding jitter in the file is not a level change
      const unitsAtNew = b.g.levels.filter((l) => l.perUnitMinor === sb.perUnitMinor).reduce((s, l) => s + l.units, 0);
      boundaryChanges.push({
        marketplace: g0.marketplace, currency: g0.currency, sku: g0.sku, feeLine: g0.feeLine,
        fromPeriodId: a.p.periodId, toPeriodId: b.p.periodId, adjacentPeriods: adjacent,
        fromPerUnitMinor: ea.perUnitMinor, toPerUnitMinor: sb.perUnitMinor, deltaPerUnitMinor: delta, ratio: ea.perUnitMinor > 0 ? Math.round((sb.perUnitMinor / ea.perUnitMinor) * 10000) / 10000 : null,
        lastSeenAtOld: ea.refs.map((r) => ({ ...r, periodId: a.p.periodId })), firstSeenAtNew: sb.refs.map((r) => ({ ...r, periodId: b.p.periodId })),
        // A change of level seen only at a period edge. Gap between the two observations is stated, never filled in.
        gapNote: adjacent ? 'The change happened between the last rows of the first period and the first rows of the next.' : orderKnown ? 'The two periods are not consecutive in this workspace: the change may have happened in a period that is not loaded.' : 'The order of these two periods is not recorded, so whether they are consecutive is unknown: the change may have happened in a period that is not loaded.',
        direction: delta > 0 ? 'higher' : 'lower',
        estimate: delta > 0 && adjacent ? { class: 'estimate_only', minor: delta * unitsAtNew, unitsAtNewLevel: unitsAtNew, basis: 'units at the new level in the later period x change per unit; not a claim, not proven to break a documented rule' } : null,
      });
    }
  }
  return { timelines, boundaryChanges };
}
