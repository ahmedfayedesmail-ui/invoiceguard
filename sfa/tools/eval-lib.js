// Scoring, independent of the engine: compares findings with the generator's fault ledger.
const dayDiff = (a, b) => (a && b ? Math.abs(Date.parse(a) - Date.parse(b)) / 86400000 : 1e9);
export function score(report, g, tolPct = 1, tolAbs = 0.02, dateTol = 0, atLeast = false) {
  const res = { tp: {}, fp: {}, fn: {}, fpList: [], fnList: [], confidentFp: 0, confident: 0 };
  const inc = (o, k) => { o[k] = (o[k] || 0) + 1; };
  const used = new Set();
  // The ledger rounds the counterfactual baseline per line (fees are charged in whole cents); the engine carries the
  // unrounded rate. Comparing the two accumulates up to half a cent per ledger row, so the tolerance must cover that
  // accumulation (0.005 x rows) in addition to the percentage band. Without this a 0.5pt referral step on 48 lines
  // misses the band by rounding alone (round 6).
  const moneyOk = (a, b, rows = 0) => (atLeast ? a >= 0.8 * b - tolAbs && a <= 4 * b + 1 : Math.abs(a - b) <= Math.max(tolAbs, Math.abs(b) * tolPct / 100, rows * 0.005));
  const matches = (f, l, rule) => {
    if (f.rule !== rule) return false;
    if (l.kind === 'other_lump') return dayDiff(f.firstDay, l.firstDay) <= dateTol && f.netAmount != null && moneyOk(-f.netAmount, l.money, l.rows ? l.rows.length : 0);
    if (l.kind === 'global') return f.kind === 'schedule_change' && dayDiff(f.firstDay, l.firstDay) <= dateTol && (l.skus || []).every((s) => (f.skus || []).includes(s));
    if (l.kind === 'dim_inflate') return f.sku === l.sku;
    return f.sku === l.sku && dayDiff(f.firstDay, l.firstDay) <= dateTol && (l.money == null || ((f.money ?? f.extraMoney) != null && moneyOk(f.money ?? f.extraMoney, l.money, l.rows ? l.rows.length : 0)));
  };
  for (const l of g.ledger) for (const rule of l.detectableBy) {
    const hit = report.findings.find((f, i) => !used.has(i + ':' + rule + ':' + l.id) && matches(f, l, rule));
    if (hit) { inc(res.tp, rule); used.add('f' + report.findings.indexOf(hit)); } else { inc(res.fn, rule); res.fnList.push(rule + ' ' + l.id); }
  }
  report.findings.forEach((f, i) => {
    const isConf = f.confidence === 'consistent'; if (isConf) res.confident++;
    if (used.has('f' + i)) return;
    // A D7 listing of lines the dictionary does not recognise is not a claim and not a fault verdict: it keeps money visible when no fee rule can run on it (changed 2026-11-29 with the D7 fee-line rule; disclosed).
    if (f.rule === 'D7' && (f.claimState === 'listing_only' || f.claimable === false)) return;
    // a finding is only a false positive if no ledger entry of that rule matches it
    const ok = g.ledger.some((l) => l.detectableBy.includes(f.rule) && matches(f, l, f.rule));
    if (!ok) { inc(res.fp, f.rule); res.fpList.push(f.id); if (isConf) res.confidentFp++; }
  });
  return res;
}
export function merge(list) { const t = { tp: {}, fp: {}, fn: {}, confidentFp: 0, confident: 0, runs: list.length, fpList: [], fnList: [] }; for (const r of list) { for (const k of ['tp', 'fp', 'fn']) for (const [a, b] of Object.entries(r[k])) t[k][a] = (t[k][a] || 0) + b; t.confidentFp += r.confidentFp; t.confident += r.confident; t.fpList.push(...r.fpList); t.fnList.push(...r.fnList); } return t; }
export function summarize(t) { const rules = [...new Set([...Object.keys(t.tp), ...Object.keys(t.fp), ...Object.keys(t.fn)])].sort(); return rules.map((r) => { const tp = t.tp[r] || 0, fp = t.fp[r] || 0, fn = t.fn[r] || 0; return { rule: r, tp, fp, fn, precision: tp + fp ? tp / (tp + fp) : null, recall: tp + fn ? tp / (tp + fn) : null, precisionDen: tp + fp, recallDen: tp + fn }; }); }
