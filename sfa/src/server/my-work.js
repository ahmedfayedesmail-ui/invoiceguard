// "What is mine to do now": the follow-up view across the clients one person may see.
//
// What it answers: for each client this person can view, the findings still waiting for a decision, and the decisions this person
// recorded most recently. What it deliberately does not do:
// - It never assigns work to a person. Nothing in the record assigns a finding to anyone, so this is "waiting in the clients you can
//   see", said plainly, and not a queue with owners invented for it.
// - It never adds money. Each finding carries the amount the check recorded for it, exactly as recorded, and no figure is summed
//   across findings or currencies here: that work belongs to the report layer, which refuses to add across currencies.
// - It never counts an estimate or a needs-review finding as ready money: those are states, and this view shows states.
//
// INVARIANTS (pinned by test/server/my-work.test.js):
// - Open means a claimable or needs-review finding with no final decision. A defer or a note leaves it open, the same rule the office
//   overview uses.
// - A client with no check appears with no findings and is marked as having no check, rather than looking like a client with nothing
//   to do.
// - The "recent" list is this person's own decisions only, newest first, and it is capped.
// - Sign-off: a client that cannot be signed off yet says so, with the record's own blocker sentences and counts, never a paraphrase.
//   The work list does not decide anything here; it only carries what the sign-off checklist already refuses on.

const OPEN_STATES = new Set(['claimable', 'needs_review']);
// A decision that closes a finding. Defer and note leave it open, and so does a decision recorded with no action.
const FINAL_ACTIONS = new Set(['accept', 'dismiss', 'mark_filed_outside', 'close_reimbursed']);

export function buildWorkList({ clients = [], dataFor, decisionsFor, keyOf, signoffFor = null, userKey = null, recent = 5 } = {}) {
  const rows = [];
  const mine = [];
  for (const c of clients) {
    const rec = dataFor(c.id);
    const report = rec?.report ?? null;
    const decided = Array.isArray(decisionsFor(c.id)) ? decisionsFor(c.id) : [];
    const latest = new Map();
    // A note never replaces the decision in force: a note recorded after an accept must not put the finding back in the open list
    // (security review finding 4). The same rule the decision engine uses.
    for (const d of decided) { if (String(d?.action) === 'note') continue; latest.set(String(d.findingKey ?? ''), d); }
    const open = [];
    for (const f of Array.isArray(report?.findings) ? report.findings : []) {
      const state = String(f.claimState ?? f.state ?? '');
      if (!OPEN_STATES.has(state)) continue;
      const d = latest.get(keyOf(f));
      if (d && FINAL_ACTIONS.has(String(d.action))) continue;
      open.push({ key: keyOf(f), id: String(f.id ?? ''), title: String(f.title ?? ''), rule: String(f.rule ?? ''), state, money: f.money ?? null, currency: f.currency ?? null });
    }
    if (userKey) for (const d of decided) {
      if (String(d.by ?? '') !== String(userKey)) continue;
      mine.push({ clientId: c.id, clientName: String(c.name ?? c.id), action: String(d.action ?? ''), at: d.at ?? null, reason: String(d.reason ?? '').slice(0, 200) });
    }
    // Sign-off state and blockers come from the caller, which reads the record; nothing is invented here when there is no sign-off store.
    const so = typeof signoffFor === 'function' ? signoffFor(c.id) : null;
    const signoff = so && typeof so === 'object'
      ? { state: String(so.state ?? ''), blockers: (Array.isArray(so.blockers) ? so.blockers : []).map((b) => ({ id: String(b?.id ?? ''), count: Number(b?.count ?? 0), text: String(b?.text ?? '') })) }
      : null;
    rows.push({ id: c.id, name: String(c.name ?? c.id), check: !!report, open, openCount: open.length, signoff });
  }
  // A client that cannot be signed off yet is the first thing to do, then a client with findings waiting, then by name.
  const blocked = (r) => (r.signoff?.blockers.length ? 1 : 0);
  rows.sort((a, b) => blocked(b) - blocked(a) || b.openCount - a.openCount || String(a.name).localeCompare(String(b.name)));
  mine.sort((a, b) => String(b.at ?? '').localeCompare(String(a.at ?? '')));
  return { rows, openTotal: rows.reduce((n, r) => n + r.openCount, 0), blockedClients: rows.filter((r) => blocked(r)).length, noCheck: rows.filter((r) => !r.check).length, mine: mine.slice(0, recent) };
}
