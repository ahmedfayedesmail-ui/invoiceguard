// Attention Inbox from a real workspace file (.sfaws): every client, every stored period. Check-card items come from the
// FULL cards in each period snapshot (the client index keeps only the compact roll-up, which the adapter would refuse);
// finding items come from the stored report of each period. Periods kept as a summary only (retention), and periods that
// cannot be read, are listed with a reason, never skipped silently. The bytes stay in this tab; nothing is uploaded.
import { openWorkspace } from '../../src/workspace/workspace.js';
import { itemsFromChecks, coverageFromChecks, itemsFromPortfolio, itemsFromRepost, itemsFromAmazonInvoicer, normalizeItems } from '../../src/office/attention-items.js';
import { portfolioWorldFromWorkspace } from '../../src/workspace/portfolio-adapter.js';
import { repostScan } from '../../src/office/repost-scan.js';

const msg = (e) => String(e?.message ?? e).slice(0, 200);

/** One underlying finding = one inbox item. The check card restates its findings as check results
 *  (finding_other / finding_needs_review / finding_arithmetic / finding_estimate) and as count groups
 *  (findings:other etc.); when the finding lane reads the period's stored report it lists each finding
 *  once, with its real title, so those restatements are duplicates and are dropped. They are the ONLY
 *  signal for a period whose report is pruned or whose findings could not all be indexed, so for such
 *  a period every check item is kept (a restatement is better than silence). Nothing is dropped to
 *  lower the number: listing-only/advisory findings stay openly counted in the world's skipped tally. */
const FINDING_DERIVED = /^check:(?:findings:(?:claimable|estimate|other|needs_review)|finding_(?:other|needs_review|arithmetic|estimate):(?:needs_human|not_checked))$/;
export const isFindingDerivedCheckItem = (itemId) => FINDING_DERIVED.test(String(itemId ?? ''));

/** worldFromWorkspace(bytes) -> { workspaceLabel, clients, periods, items, events: [], coverage, rejected, skipped }.
 *  items/events/coverage/rejected are the world the inbox screen mounts; skipped counts adapter-set-asides by state. */
export async function worldFromWorkspace(bytes) {
  const ws = await openWorkspace(bytes); // refuses a non-workspace file with a plain message
  return worldFromOpenWorkspace(ws);
}

/** worldFromOpenWorkspace(ws): the same world, read from an already-open workspace (the workspace page hosts the
 *  inbox on the workspace it holds in memory; no file round-trip, no second source of truth). */
export async function worldFromOpenWorkspace(ws) {
  const clients = ws.list();
  const labelOf = new Map();
  const rawItems = [], coverage = [], rejected = [];
  const skipped = { total: 0, byState: {} };
  let periods = 0;
  for (const rec of clients) {
    let sums;
    try { sums = await ws.periods(rec.id); } catch (e) { rejected.push({ clientId: rec.id, periodId: null, reason: `client ${rec.label}: the period list could not be read (${msg(e)})` }); continue; }
    for (const p of sums) {
      periods += 1;
      labelOf.set(rec.id + '\u001f' + p.id, p.label ?? p.id);
      const ctx = { clientId: rec.id, clientLabel: rec.label, periodId: p.id, periodLabel: p.label, runId: `run-${p.runSeq ?? 1}`, checkedOn: typeof p.ranAt === 'string' ? p.ranAt.slice(0, 10) : null };
      let full = null;
      try { full = await ws.period(rec.id, p.id); } catch (e) { rejected.push({ clientId: rec.id, periodId: p.id, reason: `${rec.label} ${p.label}: this period could not be read (${msg(e)})` }); }
      const snap = full?.snapshot ?? null;
      const pr = itemsFromPortfolio([{ clientId: rec.id, label: rec.label, periods: [{ periodId: p.id, label: p.label, runId: ctx.runId, snapshot: p.snapshot, prunedReason: full?.pruned?.reason ?? p.prunedReason, report: snap?.report ?? null }] }]);
      // The finding lane covers this period only when it read the stored report and set no finding aside as ambiguous.
      const covered = Boolean(snap?.report) && pr.rejected.length === 0;
      if (Array.isArray(snap?.checks)) {
        const r = itemsFromChecks(snap.checks, ctx, { withSkipped: true });
        rawItems.push(...(covered ? r.items.filter((i) => !isFindingDerivedCheckItem(i.itemId)) : r.items)); skipped.total += r.skipped;
        coverage.push(coverageFromChecks(snap.checks, ctx));
      }
      // Amazon-invoicer watch: the import stored what Amazon's own VIDR says about the invoices Amazon itself issues.
      // A missing section means no VIDR was imported (nothing to say); a failed one is named with its reason.
      if (snap?.amazonInvoicer) rawItems.push(...itemsFromAmazonInvoicer(snap.amazonInvoicer, ctx));
      else if (snap?.amazonInvoicerError) rejected.push({ clientId: rec.id, periodId: p.id, reason: `${rec.label} ${p.label}: ${snap.amazonInvoicerError}` });
      rawItems.push(...pr.items);
      rejected.push(...pr.rejected);
      skipped.total += pr.skipped.total;
      for (const [k, v] of Object.entries(pr.skipped.byState)) skipped.byState[k] = (skipped.byState[k] ?? 0) + v;
      for (const x of pr.periodsNotChecked) rejected.push({ clientId: x.clientId, periodId: x.periodId, reason: `${rec.label} ${p.label}: ${x.reason}, so its findings are not in this list` });
    }
  }
  // Cross-period duplicate exceptions (the re-post scan) join the same list: one triage surface for every client.
  // A scan failure is listed with its reason and never takes the inbox down.
  try {
    const scan = repostScan((await portfolioWorldFromWorkspace(ws)).clients);
    const ri = itemsFromRepost(scan, { periodLabel: (cid, pid) => labelOf.get(cid + '\u001f' + pid) ?? null });
    rawItems.push(...ri.items);
    rejected.push(...ri.rejected);
  } catch (e) { rejected.push({ clientId: null, periodId: null, reason: `the cross-period duplicate check could not run (${msg(e)})` }); }
  const norm = normalizeItems(rawItems);
  for (const r of norm.rejected) rejected.push({ clientId: null, periodId: null, reason: r.reason });
  return { workspaceLabel: String(ws.meta?.label ?? 'workspace'), clients: clients.length, periods, items: norm.items, events: [], coverage, rejected, skipped };
}
