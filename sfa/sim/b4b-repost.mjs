// B4b cross-period re-post simulation (SYNTHETIC, Level 2 synthetic technical). Differential, seeded.
// Fault: a real settlement line from one period is re-posted in a later period's file, with the later file's
// summary total updated to include it (a faithful re-post: the later settlement really settles that amount).
// Variant A keeps the original posting day; variant B moves the posting day into the later settlement's range.
// Measures: per-period audits (D8 alone), one audit over all six files (D8 alone), and the office-layer
// crossPeriodReposts check. Null: clean files, no injection, over 20 seeds.
import { generate } from '../gen/generate.js';
import { parseSettlement } from '../src/parse.js';
import { runAudit } from '../src/engine.js';
import { crossPeriodReposts } from '../src/office/repost.js';

const build = (seed) => generate({ seed, skus: 4, days: 84, periodDays: 14, ordersPerDay: 1.5 });

function inject(files, { moveDay }) {
  const out = [...files];
  const srcLines = out[0].split('\n');
  const header = srcLines[0].split('\t');
  const at = header.indexOf('amount-type'), ad = header.indexOf('amount-description'), oid = header.indexOf('order-id');
  const amt = header.indexOf('amount'), pd = header.indexOf('posted-date'), pdt = header.indexOf('posted-date-time');
  const pick = srcLines.find((l, i) => i > 1 && l.split('\t')[at] === 'ItemFees' && l.split('\t')[ad] === 'FBAPerUnitFulfillmentFee' && l.split('\t')[oid]);
  const cells = pick.split('\t');
  const amount = Number(cells[amt]);
  const orderId = cells[oid];
  // re-post into file 3, and settle it: the later file's settlement id and total both carry the repeated line
  const dst = out[3].split('\n');
  const sum = dst[1].split('\t');
  const tot = header.indexOf('total-amount');
  sum[tot] = (Math.round((Number(sum[tot]) + amount) * 100) / 100).toFixed(2);
  cells[header.indexOf('settlement-id')] = sum[header.indexOf('settlement-id')];
  if (moveDay) { const sd = sum[header.indexOf('settlement-start-date')]; cells[pd] = sd; cells[pdt] = sd + 'T10:00:00+00:00'; }
  dst[1] = sum.join('\t');
  dst.push(cells.join('\t'));
  out[3] = dst.join('\n');
  return { files: out, orderId, amount };
}

const d8Found = (findings, orderId) => findings.some((f) => f.rule === 'D8' && String(f.id).includes(orderId));
const repostFound = (periods, orderId) => crossPeriodReposts(periods).groups.some((g) => g.orderId === orderId);
const toPeriods = (files) => files.map((f, i) => ({ periodId: 'p' + i, order: i, rows: parseSettlement(f).rows.map((r) => ({ ...r, file: 0 })), fileSha256: 'h' + i }));

const result = { seeds: 5, variants: {}, null: { seeds: 20, groupsReported: 0 } };
for (const moveDay of [false, true]) {
  const v = { perPeriodAuditFound: 0, allFilesOneAuditFound: 0, allFilesSilentlyMerged: 0, officeCheckFound: 0, cases: 5 };
  for (let s = 1; s <= 5; s++) {
    const g = build(500 + s);
    const { files, orderId } = inject(g.files, { moveDay });
    if (files.map((f) => runAudit({ settlements: [f] }).findings).some((fs) => d8Found(fs, orderId))) v.perPeriodAuditFound++;
    const repAll = runAudit({ settlements: files });
    if (d8Found(repAll.findings, orderId)) v.allFilesOneAuditFound++;
    // The engine merges a byte-identical repeated order line across files as a presumed duplicate upload
    // (F12c): the line is counted once, with only a data-quality note. That note is not a finding.
    if ((repAll.health?.dataQuality ?? []).some((t) => /counted once/.test(t))) v.allFilesSilentlyMerged++;
    if (repostFound(toPeriods(files), orderId)) v.officeCheckFound++;
  }
  result.variants[moveDay ? 'B_repost_with_later_posting_day' : 'A_repost_same_posting_day'] = v;
}
for (let s = 1; s <= 20; s++) {
  const g = build(900 + s);
  result.null.groupsReported += crossPeriodReposts(toPeriods(g.files)).groups.length;
}
console.log(JSON.stringify(result, null, 1));
