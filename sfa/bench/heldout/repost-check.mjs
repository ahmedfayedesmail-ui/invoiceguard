// Supplementary (not the scorer): run src/office/repost.js crossPeriodReposts on each client-market's 6 files and compare to truth duplicates.
import fs from 'fs';
import { parseSettlement } from '../../src/parse.js';
import { crossPeriodReposts } from '../../src/office/repost.js';
const set = process.argv[2];
const man = JSON.parse(fs.readFileSync(`${set}/inputs/manifest.json`)); const tr = JSON.parse(fs.readFileSync(`${set}/truth/truth.json`));
let groups = 0, matched = new Set(), unmatched = [], total = {}, t0 = Date.now(), sample = null;
for (const c of man.clients) for (const m of c.markets) {
  const periods = m.files.map((f, i) => { const r = parseSettlement(fs.readFileSync(`${set}/inputs/${f}`, 'utf8')); const rows = (r.rows ?? []).map((x) => ({ ...x, file: 0 })); return { periodId: i, order: i, rows }; });
  if (!sample) sample = Object.keys(periods[0].rows[0] ?? {});
  const out = crossPeriodReposts(periods);
  const truthDup = (tr.clients[c.id]?.issues ?? []).filter((i) => i.class === 'duplicate' && i.market === m.market);
  for (const g of out.groups) {
    groups++;
    const later = g.occurrences.slice(1);
    const hit = truthDup.find((i) => i.rows.some((r) => later.some((o) => o.periodId === r.period && o.line === r.line)));
    if (hit) matched.add(hit.id); else unmatched.push([c.id, m.market, g.orderId, g.periods.join(','), g.possibleExcessMinor]);
  }
  for (const [k, v] of Object.entries(out.totalsByCurrency)) { total[k] = (total[k] ?? 0) + v.possibleExcessMinor; }
}
const allDup = Object.values(tr.clients).flatMap((c) => c.issues.filter((i) => i.class === 'duplicate'));
console.log(JSON.stringify({ rowKeys: sample, groups, truthDupMatched: matched.size, truthDups: allDup.length, unmatchedGroups: unmatched.length, unmatchedSample: unmatched.slice(0, 5), totalsMinorByCurrency: total, ms: Date.now() - t0 }));
