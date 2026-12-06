// D2: most SKUs stepped on the same day by a similar percentage (account-wide change).
import { r2, r4, median, fmt, refList, netExcess, NOT_PROVE } from '../shared.js';
import { identityId } from '../identity.js';

export function runD2(c) {
  const { p, fee, activeSkus, activeByGroup, globalMembers } = c;
  const health = { rulesRun: [], rulesNotRun: [], dataQuality: [], notes: [] }, findings = [], explained = [], unchecked = [];
  health.rulesRun.push('D2');
  // one finding per currency and marketplace: a finding never mixes marketplaces. The id carries the group (currency|marketplace) so it is a function of the finding alone, not of how many other groups exist.
  const groups = new Map(); for (const s of globalMembers) { const k = s.cur + '|' + (s.mkt ?? ''); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(s); }
  for (const [gkey, mem] of groups) {
    const nActive = activeByGroup?.get(gkey)?.size ?? activeSkus.size; const skus = [...new Set(mem.map((s) => s.sku))];
    const rowsAll = mem.flatMap((s) => s.seg.rows); const money = mem.reduce((a, s) => a + s.seg.rows.reduce((b, x) => b + netExcess(x, s.prev.level), 0), 0);
    const firstDay = mem.map((s) => s.firstDay).sort()[0];
    const cur = mem[0].cur; const f0 = rowsAll[0].file;
    findings.push({ id: identityId('D2', ['*', firstDay, gkey]), marketplace: mem[0].mkt ?? null, rule: 'D2', kind: 'schedule_change', sku: null, skus, firstDay, currency: cur, units: rowsAll.reduce((a, x) => a + x.q, 0), orders: new Set(rowsAll.map((x) => x.orderId)).size, deltaPerUnit: r4(median(mem.map((s) => s.seg.level - s.prev.level))), money: null, extraMoney: r2(money), formula: `${skus.length} of ${nActive} items with enough data show a higher per-unit fee from about ${firstDay}, by a similar percentage (median ${r2(median(mem.map((s) => s.pct)))}%). Extra fees in these rows = sum of units x (new per-unit fee - earlier per-unit fee) = ${fmt(money, cur)}.`, title: `Most of your items changed fee on about ${firstDay}`, confidence: 'pattern', proposal: 'listing', ...refList(rowsAll, f0, p.maxRefs), refsFiles: [...new Set(rowsAll.map((x) => x.file))], doesNotProve: NOT_PROVE.D2, assumptions: ['Per-unit fee = fee amount divided by quantity.'] });
  }
  return { findings, explained, unchecked, health };
}
