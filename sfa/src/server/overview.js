// The office overview: one row per client the caller can see, built only from what the server already holds (the report a
// client's check produced and the decisions people recorded). It is pure: no clock, no storage, no permission logic of its own.
// The caller passes only clients the person may view.
//
// What it will not do:
// - add money across currencies, or add a figure that the report marked unsafe: a currency whose total cannot be held exactly is
//   shown as unavailable, never rounded and never zero;
// - count estimates or "needs review" money as ready to claim: ready money is the report's own claimable bucket, nothing else;
// - say a client is fine because nothing was found: a client with no check says "no check yet".
import { addToBucket, isUnsafeBucket, fromMinor } from '../report/money.js';

const FINAL = new Set(['accept', 'dismiss', 'mark_filed_outside']); // a decision that closes a finding; defer and note leave it open
const ACTIONABLE = new Set(['claimable', 'needs_review', 'needs-review']);
const stateOf = (f) => String(f?.claimState ?? f?.state ?? 'unknown');
const own = (o, k) => (o && typeof o === 'object' && Object.hasOwn(o, k) ? o[k] : undefined);

export function buildOverview({ clients = [], dataFor, decisionsFor, keyOf }) {
  const rows = [];
  const office = new Map(); // currency -> bucket of ready-to-claim minor units across clients
  let findings = 0, open = 0, noCheck = 0;
  for (const c of clients) {
    const id = String(c?.id ?? ''); if (!id) continue;
    const found = dataFor(id);
    const report = found?.report;
    if (!report || !Array.isArray(report.findings)) { noCheck += 1; rows.push({ id, name: String(c?.name ?? id), check: false, findings: 0, open: 0, decided: 0, estimates: 0, ready: [], readyKnown: true }); continue; }
    const raw = decisionsFor(id); const decisions = Array.isArray(raw) ? raw : [];
    // A note never replaces the decision in force, so it cannot make a decided finding look open again (security review finding 4).
    const latest = new Map(); for (const d of decisions) { if (String(d?.action) === 'note') continue; latest.set(String(d?.findingKey ?? ''), d); }
    let openN = 0, decided = 0, estimates = 0; let lastAt = null;
    for (const f of report.findings) {
      const d = latest.get(keyOf(f));
      if (d && FINAL.has(d.action)) decided += 1;
      else if (ACTIONABLE.has(stateOf(f))) openN += 1;
      if (stateOf(f) === 'estimate_only') estimates += 1;
    }
    for (const d of decisions) if (typeof d?.at === 'string' && (lastAt === null || d.at > lastAt)) lastAt = d.at;
    // Ready money: the report's own claimable bucket per currency. A report with no totals says nothing, and that is shown as unknown.
    const byCur = report.totals?.byCurrency; const ready = []; let readyKnown = true;
    if (!byCur || typeof byCur !== 'object') readyKnown = report.findings.every((f) => stateOf(f) !== 'claimable');
    else for (const cur of Object.keys(byCur)) {
      const b = own(own(byCur, cur), 'claimable'); if (!b || !(b.count > 0 || b.unsafe)) continue;
      const unsafe = isUnsafeBucket(b) || !Number.isSafeInteger(b.minor);
      ready.push({ currency: cur, count: b.count ?? 0, minor: unsafe ? null : b.minor, money: unsafe ? null : fromMinor(b.minor, cur), unsafe });
      if (!office.has(cur)) office.set(cur, { minor: 0, count: 0 });
      const ob = office.get(cur); if (unsafe) { ob.minor = null; ob.unsafe = true; ob.count += b.count ?? 0; } else addToBucket(ob, b.minor);
    }
    findings += report.findings.length; open += openN;
    rows.push({ id, name: String(c?.name ?? id), check: true, periodId: found.periodId ?? null, findings: report.findings.length, open: openN, decided, estimates, ready, readyKnown, lastDecisionAt: lastAt });
  }
  rows.sort((a, b) => (b.open - a.open) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const ready = [...office.entries()].map(([currency, b]) => ({ currency, count: b.count, minor: b.unsafe ? null : b.minor, money: b.unsafe ? null : fromMinor(b.minor, currency), unsafe: !!b.unsafe })).sort((a, b) => (a.currency < b.currency ? -1 : 1));
  return { clients: rows.length, withCheck: rows.length - noCheck, noCheck, findings, open, ready, rows };
}
