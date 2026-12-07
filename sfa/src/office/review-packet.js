// Review packet (N2): a private, local ZIP for ONE client and ONE period, built from the saved workspace, for a reviewer to read.
// It is a review packet, not a claim file: nothing in it says a claim can be filed, and nothing is sent or filed from here.
// Pure: no clock (the caller supplies generatedAt), no network, no storage. Reads the stored report, the stored cited lines and the office store; writes none of them.
// INVARIANTS (each has a test): selected findings only; this client only; estimates and held findings never get a counted figure;
// money is summed per currency and per state in BigInt, never across currencies or states; a missing or cut-off cited line is named, never skipped;
// a stale decision is shown as stale and never applied; a claim checklist is printed only where a verified route exists; no deadline is printed.
import { zipStore, readZip, safeEntryName } from '../report/zip.js';
import { sha256Hex } from '../report/sha256.js';
import { TOOL } from '../report/version.js';
import { clean, csvTable, mdText } from '../report/text.js';
import { claimStateOf } from '../report/state.js';
import { figureFor } from '../report/figure.js';
import { normCurrency } from '../report/money.js';
import { neutralFileName } from '../report/sources.js';
import { hasVerifiedRoute } from '../report/routes.js';
import { claimChecklist, marketOf } from '../report/claim-checklist.js';
import { exponentOf } from '../contracts/currency.js';
import { notCheckedLedger, notCheckedCsv } from './not-checked.js';
import { findingKey, indexFindings } from './findings.js';
import { findingIdentity } from './finding-key.js';
import { dispositionOf } from './decisions.js';
import { signoffState } from './signoff.js';
import { loadOffice } from './persist.js';
import { hashValue } from './canon.js';
import { nextStep } from '../report/next-step.js';
import { packCitationLines } from '../report/citation.js';
import { renderClientReport, checkClientReport, REPORT_FILE } from './client-report.js';
import { count, agree } from '../contracts/plural.js';

export const PACKET_FORMAT = 'sfa-review-packet.v1';
export const MAX_SELECTED = 200;
// Conservative bounds (each has a boundary test). A packet over any bound is refused before anything is built.
export const LIMITS = Object.freeze({ idChars: 1000, refsPerFinding: 500, shownLineChars: 1000, packetBytes: 25e6, entries: 450 });
export class PacketRefusal extends Error { constructor(code, text, extra = {}) { super(text); this.name = 'PacketRefusal'; this.code = code; Object.assign(this, extra); } }
const refuse = (code, text, extra) => { throw new PacketRefusal(code, text, extra); };

const utf8 = (s) => new TextEncoder().encode(String(s));
const ID = /^[a-z0-9-]{1,40}$/;
const SHA = /^[0-9a-f]{64}$/;
const COUNTED = new Set(['claimable', 'needs_review']);
const HELD_STATES = new Set(['unreliable_file', 'unverified_file']);
const oneLine = (s, n = 300) => clean(String(s ?? ''), n).replace(/\s+/g, ' ').trim();

/** Exact decimal text of a BigInt count of minor units, for any currency exponent and any size. */
export function minorText(minor, currency) {
  const e = exponentOf(currency); const neg = minor < 0n; const s = String(neg ? -minor : minor);
  const body = e ? s.padStart(e + 1, '0').replace(new RegExp(`(\\d{${e}})$`), '.$1') : s;
  return (neg ? '-' : '') + body;
}
const cur3 = (c) => normCurrency(c);

/** The figure a finding carries in its own state, as integer minor units (BigInt), or why it has none. Never computes money: it reads what the gate wrote. */
function figureOf(f, state, runHeld) {
  const cur = cur3(f.currency);
  if (HELD_STATES.has(state)) return { why: 'held file: no figure is given', held: true };
  if (runHeld && (COUNTED.has(state) || state === 'estimate_only')) return { why: 'the run reports that the settlement file does not add up: no figure is given', held: true };
  if (!COUNTED.has(state) && state !== 'estimate_only') return { why: 'this item carries no money figure by design' };
  if (!cur) return { why: 'currency could not be read: no figure is given', held: true };
  if ((f.holds ?? []).some((h) => h?.dupLines || h?.nearDupLines)) return { why: 'lines repeat in the file: no figure is given until a person checks them', held: true };
  // Which field this state counts is the packet's own rule: an extraMoney on a needs-review item is an estimate figure, never needs-review money
  // (N2, RN2 D2). The amount itself is figure.js's decision, never a second definition here. (Defect found 3:45 AM: this function converted the
  // raw money field with toMinor, so a finding whose two money figures disagree was counted in the packet and in the client report while the
  // report's own totals refused it, putting a refused 5.00 inside a client's 14.99 EUR total.)
  const raw = state === 'claimable' || state === 'needs_review' ? f.money : f.extraMoney;
  if (raw == null) return state === 'needs_review' && f.extraMoney != null ? { why: 'only an estimate figure is stored for this item. It is not counted as needs-review money' } : { why: 'the finding has no amount', held: COUNTED.has(state) };
  const g = figureFor(f, state);
  if (g.status === 'refused') return { why: g.why ?? 'the amount cannot be held exactly as stored: no figure is given', held: true };
  if (g.status !== 'ok' || g.minor == null) return { why: 'the amount cannot be held exactly as stored: no figure is given', held: true };
  if (g.minor < 0) return { why: 'the stored amount is negative, which is not a valid figure here: no figure is given', held: true };
  return { minor: BigInt(g.minor), currency: g.currency ?? cur };
}

const shownLine = (t) => { const full = String(t); const one = oneLine(full, LIMITS.shownLineChars); return full.length > LIMITS.shownLineChars ? `${one}  [CUT OFF: shows ${LIMITS.shownLineChars} of ${full.length} characters]` : one; };
const mdSafe = (t, n) => mdText(t, n).replace(/\(/g, '\\(').replace(/\)/g, '\\)');
const stateWord = { claimable: 'claimable (arithmetic on the cited rows)', needs_review: 'needs review', estimate_only: 'estimate (not counted)', unreliable_file: 'held: file does not add up', unverified_file: 'held: file completeness not checked' };

/**
 * ctx: { clientId, clientLabel?, period: { id, label }, snapshot, excerpts, store?, select: [engine finding id, ...], generatedAt }
 * snapshot and excerpts are what Workspace.period() returns for ONE client and period. store is the office store (decisions, sign-offs) or null.
 * Refuses (PacketRefusal, with a code) rather than build a packet that only looks whole.
 */
export async function buildReviewPacket(ctx = {}) {
  const { generatedAt, clientId, period, snapshot, excerpts, store = null } = ctx;
  if (!generatedAt || typeof generatedAt !== 'string' || Number.isNaN(Date.parse(generatedAt)) || new Date(Date.parse(generatedAt)).toISOString() !== generatedAt) refuse('NO_GENERATED_AT', 'A packet needs an ISO generatedAt supplied by the caller. Nothing here reads the clock.');
  if (typeof clientId !== 'string' || !ID.test(clientId)) refuse('BAD_CLIENT', 'The client id is not in the form this workspace writes, so no file name can be made from it.');
  if (!period || typeof period.id !== 'string' || !ID.test(period.id)) refuse('BAD_PERIOD', 'The period id is not in the form this workspace writes, so no file name can be made from it.');
  if (!snapshot || !excerpts || snapshot.pruned || ctx.pruned) refuse('PERIOD_PRUNED', 'This period is stored as a summary only (retention removed its detail), so there are no findings or cited lines to put in a packet.');
  if (snapshot.clientId !== clientId || snapshot.periodId !== period.id || (excerpts.clientId !== undefined && excerpts.clientId !== clientId) || (excerpts.periodId !== undefined && excerpts.periodId !== period.id)) refuse('WRONG_CLIENT_OR_PERIOD', 'The stored period does not belong to the client and period asked for. Nothing was built.');
  const report = snapshot.report;
  if (!report || report.ok !== true || !Array.isArray(report.findings)) refuse('REPORT_NOT_OK', 'The stored run did not finish, so there is nothing to put in a packet.');
  // A clean period (nothing found) is reached only on purpose: the caller says so (cleanPeriod) AND the stored run finished, is reliable and holds zero findings.
  // An empty selection by itself is still NO_SELECTION, so a click on nothing never builds a "nothing found" page.
  const cleanPeriod = ctx.cleanPeriod === true;
  if (cleanPeriod && (report.reliable === false || report.findings.length > 0)) refuse('CLEAN_NOT_ESTABLISHED', 'This run is not a finished, reliable run with no findings, so a "nothing found" page cannot be made from it.');
  const select = cleanPeriod ? [] : Array.isArray(ctx.select) ? ctx.select : [];
  if (!select.length && !cleanPeriod) refuse('NO_SELECTION', 'No finding was selected. Choose at least one finding.');
  if (select.some((s) => typeof s !== 'string' || !s)) refuse('BAD_SELECTION', 'A selected finding id is not text.');
  const wanted = [...new Set(select)];
  if (wanted.length > MAX_SELECTED) refuse('TOO_MANY', `A packet holds at most ${MAX_SELECTED} findings. Select fewer and build a second packet.`);

  const run = { runId: String(snapshot.runSeq ?? ''), ruleVersion: String(snapshot.toolVersion ?? ''), report };
  if (!run.runId || !run.ruleVersion) refuse('NO_RUN', 'The stored run has no run number or tool version, so decisions cannot be tied to it.');
  const { ambiguous } = indexFindings(report);
  // The identity a caller selects by: an in-memory report carries `id`, the stored client file carries `finding_key` and no id.
  const byId = new Map(); for (const f of report.findings) { const k = findingIdentity(f); if (!byId.has(k)) byId.set(k, []); byId.get(k).push(f); }
  const badId = wanted.find((id) => clean(id, LIMITS.idChars + 100) !== id || /^[=+\-@\t\r]/.test(id)); if (badId !== undefined) refuse('ID_UNSUPPORTED', 'A selected finding id has a control, invisible or direction character, or starts with = + - or @. This packet cannot carry such an id exactly in its CSV files, and it will not change it. Nothing was built.', { id: oneLine(badId, 60) });
  const longId = wanted.find((id) => id.length > LIMITS.idChars); if (longId) refuse('ID_TOO_LONG', `A selected finding id is longer than ${LIMITS.idChars} characters. A cut id is not the exact id, so no packet was built.`);
  const missing = wanted.filter((id) => !byId.has(id));
  if (missing.length) refuse('NOT_IN_RUN', `${missing.length} selected finding${missing.length === 1 ? ' is' : 's are'} not in this run. The packet was not built; nothing was left out silently.`, { missing: missing.map((m) => oneLine(m, 80)) });

  // inputs: the files the run read, by hash. Raw files are not stored; cited lines are.
  const inputs = (Array.isArray(snapshot.inputs) ? snapshot.inputs : []).map((i) => ({ source: String(i.source ?? 'settlement'), index: Number.isInteger(i.index) ? i.index : 0, sha256: String(i.sha256 ?? ''), bytes: i.bytes, lines: i.lines }));
  if (!inputs.length || inputs.some((i) => !SHA.test(i.sha256))) refuse('NO_INPUT_HASHES', 'The stored run does not carry the SHA-256 of every file it read, so the source manifest cannot be written.');
  const shaOf = new Map(inputs.map((i) => [`${i.source}:${i.index}`, i.sha256]));
  const xfiles = excerpts.files && typeof excerpts.files === 'object' ? excerpts.files : {};

  const decisions = (store?.decisions?.[clientId] ?? []).filter((d) => d.clientId === clientId);
  const signoffs = (store?.signoffs?.[clientId] ?? []).filter((s) => s.clientId === clientId);

  // ---- one record per selected finding, in the order of the run (not the order selected), so the packet does not depend on click order ----
  const rows = []; let seq = 0;
  const wantSet = new Set(wanted);
  for (const f of report.findings) {
    const id = findingIdentity(f); if (!wantSet.has(id)) continue;
    if (rows.some((r) => r.id === id)) continue; // the same id twice in the run: handled below as ambiguous, listed once
    if ((Array.isArray(f.refs) ? f.refs.length : 0) > LIMITS.refsPerFinding) refuse('TOO_MANY_ROWS', `A selected finding cites more than ${LIMITS.refsPerFinding} rows. Nothing was built, and nothing was cut.`, { id: id.slice(0, 80) });
    seq += 1; const no = 'F-' + String(seq).padStart(3, '0');
    const dup = byId.get(id).length > 1; const key = findingKey(f); const amb = dup || ambiguous.has(key);
    const state = claimStateOf(f); const runHeld = report.reliable === false;
    const fig = amb ? { why: 'two findings in this run share this identity: no figure is given and no decision applies' } : figureOf(f, state, runHeld);
    const disp = amb ? null : dispositionOf(decisions, f, { ruleVersion: run.ruleVersion });
    const verChanged = Boolean(disp && disp.decision && disp.ruleVersionChanged); const notInForce = Boolean(disp && (disp.stale || verChanged));
    // cited lines: every ref, with the stored text or the plain statement that it is not stored
    const refs = Array.isArray(f.refs) ? f.refs : []; const cited = []; let stored = 0;
    for (const r of refs) {
      const src = String(r?.source ?? 'settlement'), idx = Number.isInteger(r?.file) ? r.file : 0, ln = Number(r?.line);
      const sha = shaOf.get(`${src}:${idx}`); const ex = sha ? xfiles[sha] : null; const text = ex && Number.isInteger(ln) && typeof ex.lines?.[ln] === 'string' ? ex.lines[ln] : null;
      if (text !== null) stored += 1;
      cited.push({ source: src, file: idx, line: Number.isInteger(ln) ? ln : null, sha256: sha ?? null, header: ex && typeof ex.header === 'string' ? ex.header : null, text });
    }
    const total = Number.isInteger(f.refsTotal) ? f.refsTotal : refs.length;
    const held = HELD_STATES.has(state) || amb || runHeld || fig.held === true;
    rows.push({ no, f, id, key, amb, held, state, fig, disp, verChanged, notInForce, runHeld, cited, stored, total, market: marketOf(f) ?? '' });
  }

  // ---- figures: per currency, per state, BigInt. Held, estimate and figure-less items are counted as items only ----
  const lanes = new Map(); // `${cur}|${state}` -> { cur, state, n, minor }
  let heldCount = 0, noFigure = 0;
  for (const r of rows) {
    if (r.held) heldCount += 1;
    if (r.fig.minor === undefined) { noFigure += 1; continue; }
    const k = `${r.fig.currency}|${r.state}`; const l = lanes.get(k) ?? { cur: r.fig.currency, state: r.state, n: 0, minor: 0n }; l.n += 1; l.minor += r.fig.minor; lanes.set(k, l);
  }
  if (!cleanPeriod && !rows.some((r) => r.fig.minor !== undefined) && rows.every((r) => r.held)) refuse('ALL_HELD', 'Every selected finding is held or has an identity this packet cannot tell apart, so there is nothing a reviewer could read as a figure. Nothing was built.');
  const laneList = [...lanes.values()].sort((a, b) => (a.cur < b.cur ? -1 : a.cur > b.cur ? 1 : a.state < b.state ? -1 : a.state > b.state ? 1 : 0));

  const reportDigest = hashValue(JSON.parse(JSON.stringify(report))); const sourceDigest = hashValue(inputs.map((i) => [i.source, i.index, i.sha256]));
  const identity = `${clientId}/${period.id}/run-${run.runId}/report-${reportDigest.slice(0, 16)}/sources-${sourceDigest.slice(0, 16)}`;
  const sign = signoffState(signoffs, { periodId: period.id, run, decisions });
  const ledger = notCheckedLedger(report, null);
  const label = oneLine(ctx.clientLabel ?? '', 80);
  const periodLabel = oneLine(period.label ?? snapshot.label ?? '', 40);

  // ---------------- files ----------------
  const files = []; const add = (name, text) => { if (!safeEntryName(name) || name.length > 80) throw new Error('internal: unsafe packet entry name'); files.push({ name, bytes: utf8(text) }); };

  // 01 findings
  // The amount columns of the packet's own CSVs: only these keep a number's bytes; every other column neutralises a leading =, +, -, @, tab or CR.
  const AMT = new Set(['amount', 'amount_minor']);
  const NONE = new Set();
  const H1 = ['no', 'client_id', 'finding_id', 'finding_key', 'run_id', 'period_id', 'rule', 'sku', 'marketplace', 'state', 'packet_state', 'counted_in_figure', 'currency', 'amount_minor', 'amount', 'no_figure_because', 'disposition', 'decision_stale', 'rows_cited', 'rows_cited_total', 'rows_with_stored_text', 'evidence_file', 'claim_checklist'];
  const checklistFor = new Map();
  const T1 = rows.map((r) => {
    const counted = r.fig.minor !== undefined && COUNTED.has(r.state);
    let cl = 'not included: this item is not claimable arithmetic';
    if (r.state === 'claimable' && r.held) cl = 'not included: this item is held (' + (r.fig.why ?? 'see no_figure_because') + ')';
    else if (r.state === 'claimable' && !r.amb) {
      if (hasVerifiedRoute(r.market)) { const c = claimChecklist(r.f); if (c.loaded && c.routeStatus === 'loaded') { checklistFor.set(r.no, c); cl = `claim-checklist/${r.no}.txt`; } else cl = 'not included: no researched checklist for this rule on this store'; }
      else cl = `not included: no verified claim route for store ${r.market || 'unknown'}`;
    }
    const d = r.disp;
    return { no: r.no, client_id: clientId, finding_id: r.id, finding_key: r.amb ? '' : r.key, run_id: run.runId, period_id: period.id, rule: r.f.rule ?? '', sku: r.f.sku ?? '', marketplace: r.market, state: r.state, packet_state: r.held ? 'held' : r.state, counted_in_figure: counted ? 'yes' : 'no', currency: r.fig.currency ?? '', amount_minor: r.fig.minor !== undefined ? String(r.fig.minor) : '', amount: r.fig.minor !== undefined ? minorText(r.fig.minor, r.fig.currency) : '', no_figure_because: r.fig.why ?? '', disposition: d ? (r.verChanged ? 'open' : d.state) : 'ambiguous', decision_stale: d ? (d.stale ? 'yes' : r.verChanged ? 'yes: tool version changed' : 'no') : '', rows_cited: r.cited.length, rows_cited_total: r.total, rows_with_stored_text: r.stored, evidence_file: `evidence/${r.no}.txt`, claim_checklist: cl };
  });
  add('01-findings.csv', csvTable(H1, T1, AMT));

  // 02 figures. Design decision F: with no arithmetic figure and not everything held, the packet is evidence-only and says so in a machine-readable row.
  const countBy = new Map(); for (const r of rows) { const k = r.held ? 'held' : r.state; countBy.set(k, (countBy.get(k) ?? 0) + 1); }
  const breakdown = [...countBy.entries()].sort().map(([k, n]) => `${k === 'held' ? 'held' : (stateWord[k] ?? k)}: ${n}`).join('; ');
  const noFig = laneList.length === 0;
  add('02-figures-by-currency.csv', csvTable(['currency', 'state', 'items', 'amount_minor', 'amount', 'counted_as', 'no_figures_reason'], noFig ? [{ currency: '', state: 'no_figures', items: rows.length, amount_minor: '', amount: '', counted_as: '', no_figures_reason: `No arithmetic figures in this packet. ${cleanPeriod ? 'Nothing was found in this period\'s run (clean-period packet).' : `It is an evidence-only packet. Selected items by state: ${breakdown}`}` }] : laneList.map((l) => ({ currency: l.cur, state: l.state, items: l.n, amount_minor: String(l.minor), amount: minorText(l.minor, l.cur), counted_as: COUNTED.has(l.state) ? 'figure of its own state; never added to another state or currency' : 'estimate: not a claimable figure, shown on its own' })), AMT));

  // 03 decisions: this client's events on the selected findings, latest first not assumed: log order
  const keys = new Set(rows.filter((r) => !r.amb).map((r) => r.key)); const dRows = [];
  for (const d of decisions) if (keys.has(d.findingKey)) {
    const r = rows.find((x) => x.key === d.findingKey && !x.amb); const inForce = r.disp?.decision?.id === d.id && !r.verChanged; const verOld = r.disp?.decision?.id === d.id && r.verChanged; const staleHere = r.disp?.staleDecision?.id === d.id;
    dRows.push({ finding_no: r.no, finding_id: r.id, decision_id: d.id, at: d.at, by_label_typed_by_office: d.by, action: d.action, reason_typed_by_office_unverified: d.reason, made_on_run: d.runId, this_packet_run: run.runId, status: verOld ? `NOT IN FORCE: recorded under tool version ${oneLine(d.ruleVersion, 40)}, this packet is tool version ${oneLine(run.ruleVersion, 40)}; not applied` : inForce ? 'in force on the finding as stored; matched by finding identity only; decisions are saved per client so this does not confirm the period' : staleHere ? 'STALE: the finding changed after this was recorded; not applied' : d.supersedes === undefined && d.action === 'note' ? 'note' : 'earlier or superseded', tool_version_recorded_with_decision: d.ruleVersion });
  }
  add('03-decisions.csv', csvTable(['finding_no', 'finding_id', 'decision_id', 'at', 'by_label_typed_by_office', 'action', 'reason_typed_by_office_unverified', 'made_on_run', 'this_packet_run', 'status', 'tool_version_recorded_with_decision'], dRows, NONE));

  // 04 sign-off
  const so = [`Sign-off record for period ${periodLabel || period.id} (run ${run.runId})`, '', `state: ${sign.state}`];
  if (sign.event) { const e = sign.event; so.push(`recorded at: ${oneLine(e.at, 40)}`, `prepared by (label typed by the office): ${oneLine(e.preparedBy ?? '', 80) || 'none recorded'}`, `reviewed by (label typed by the office): ${oneLine(e.reviewedBy ?? '', 80) || 'none recorded'}`, `run: ${oneLine(e.runId, 40)}, tool version recorded: ${oneLine(e.ruleVersion, 60)}`, `snapshot hash at that time: ${oneLine(e.snapshotHash, 70)}`, '', 'Checklist at that time:', ...(Array.isArray(e.checklist) ? e.checklist.map((c) => `- [${c.ok ? 'ok' : 'open'}] ${oneLine(c.text, 300)}`) : []));
    if (sign.state === 'invalidated') so.push('', 'This sign-off no longer matches the run and decisions in this packet. It is shown for history and is not in force.'); } else so.push('No sign-off has been recorded for this period.');
  so.push('', 'Labels are self-entered text typed by the office. They are not a verified identity or an authorization. This tool has no login.');
  add('04-signoff.txt', so.join('\n') + '\n');

  // 05 not checked
  add('05-not-checked.csv', notCheckedCsv(ledger));
  const own = [
    ['packet', 'original settlement files', 'Not loaded for this packet. Only the lines each finding cites were kept in the workspace, with the SHA-256 of the whole files.'],
    ['packet', 'rows no finding cites', 'Not shown and not checked here.'],
    ['packet', 'Amazon-side facts', 'Whether Amazon accepts, rejects or has already paid any item is not known to this tool.'],
    ['packet', 'filing routes and form fields', 'Only stated where a verified route exists (see 01-findings.csv, claim_checklist). Elsewhere no step is given and none should be assumed.'],
    ['packet', 'claim-by dates', 'No date is stated in this packet. Check the window with Seller Central.'],
    ['packet', 'other clients and other periods', 'Not included on purpose.'],
    ['packet', 'office audit log', 'Not included: the log spans every client in the workspace and no entry is tied to this client, period and run on its own.'],
  ];
  if (report.completenessChecked === false) own.unshift(['run', 'the settlement files as a whole', 'The run could not check that these files are complete. A person has to confirm the set. Figures from them are not counted.']);
  if (report.addsUp === false || (report.addsUp === undefined && report.reliable === false && report.completenessChecked !== false)) own.unshift(['run', 'the settlement file as a whole', 'The run reports that this file does not add up. Figures from it are not counted.']);
  // A finding whose id repeats is left out of a select-all packet (an id that names two findings cannot be decided on). It is named here, never dropped
  // in silence: a packet that says "3 findings" while the run held 4 would read as complete and not be.
  const leftOut = [...byId.entries()].filter(([id, list]) => list.length > 1 && id && !rows.some((r) => r.id === id)).map(([id]) => id);
  if (leftOut.length) own.unshift(['selection', 'findings whose id repeats in this run', `${count(leftOut.length, 'finding')} ${agree(leftOut.length, 'shares', 'share')} its id with another finding in the run and ${agree(leftOut.length, 'is', 'are')} not in this packet: an id that names two findings cannot be decided on. Left out, not guessed at: ${leftOut.map((id) => oneLine(id, 80)).join('; ')}`]);
  const cutShown = rows.reduce((n, r) => n + r.cited.filter((c) => c.text !== null && c.text.length > LIMITS.shownLineChars).length, 0);
  if (cutShown) own.unshift(['evidence', 'cited lines shown cut off', `${count(cutShown, 'cited line')} ${agree(cutShown, 'is', 'are')} longer than ${LIMITS.shownLineChars} characters and are shown cut off, with their full length stated in the evidence files.`]);
  if (rows.some((r) => r.stored < r.cited.length)) own.unshift(['evidence', 'cited lines not stored', `${count(rows.reduce((n, r) => n + (r.cited.length - r.stored), 0), 'cited line')} ${agree(rows.reduce((n, r) => n + (r.cited.length - r.stored), 0), 'has', 'have')} no stored text (see the evidence files). Their position and the SHA-256 of the file are given instead.`]);
  if (rows.some((r) => r.cited.length < r.total)) own.unshift(['evidence', 'cited lines cut off by the run', `${count(rows.reduce((n, r) => n + Math.max(0, r.total - r.cited.length), 0), 'cited line')} ${agree(rows.reduce((n, r) => n + Math.max(0, r.total - r.cited.length), 0), 'is', 'are')} counted by the run but not listed in it, so they cannot be shown here.`]);
  add('05-not-checked-packet.csv', csvTable(['scope', 'subject', 'reason'], own.map(([scope, subject, reason]) => ({ scope, subject, reason })), NONE));

  // 06 source manifest
  add('06-source-manifest.csv', csvTable(['source', 'file', 'sha256', 'bytes', 'lines', 'stored_in_packet'], inputs.map((i) => ({ source: i.source, file: neutralFileName(i.source, i.index, ''), sha256: i.sha256, bytes: Number.isInteger(i.bytes) ? i.bytes : '', lines: Number.isInteger(i.lines) ? i.lines : '', stored_in_packet: 'no: only cited lines, in evidence/' })), NONE));

  // 07 client report: one page for the client, made from the rows above. It reads the same lanes and rows; it adds nothing up on its own.
  {
    const nextOf = (r) => {
      if (r.amb) return 'This item shares its identity with another finding in the run, so no step is given.';
      if (r.held) return 'Held: nothing is done with this item until the hold on it is cleared.';
      if (r.state === 'needs_review') return 'A person decides first: confirm the condition named in the reasons before the figure is used.';
      if (r.state === 'estimate_only') return 'Load the fee table and measurements this estimate needs. It is not a charge found in the file.';
      if (r.state === 'claimable') { // The existing next-step printer decides only whether a verified claim route exists for the store. Its own action sentence is not copied: it asks Seller Support to "correct" a charge, which presumes an error this page must not state.
      try { const n = nextStep(r.f, { state: r.state, marketplace: r.market }); if (n && n.hasRoute === false) return 'No claim route is verified for this store, so no filing step is given here. A person reads the cited rows first.'; } catch { return 'A person reads the cited rows and decides whether to ask Amazon Seller Support to look at this fee.'; }
      return 'A person reads the cited rows and decides whether to ask Amazon Seller Support to look at this fee. The calculation above is the question to put to them. It is not a finding that the fee was wrong.'; }
      return 'This item carries no money figure by design. Read the rows and decide whether it needs attention.';
    };
    const model = {
      clean: cleanPeriod, checked: { files: inputs.length, lines: inputs.reduce((n, i) => n + (Number.isInteger(i.lines) ? i.lines : 0), 0) }, firmName: ctx.firmName, clientId, clientLabel: label, periodId: period.id, periodLabel, runId: run.runId, toolVersion: run.ruleVersion, identity, generatedAt, signState: sign.state,
      lanes: laneList.map((l) => ({ cur: l.cur, state: l.state, n: l.n, minor: l.minor, text: minorText(l.minor, l.cur) })),
      rows: rows.map((r) => ({ no: r.no, id: r.id, rule: r.f.rule ?? '', sku: r.f.sku ?? '', title: r.f.title, state: r.state, held: r.held, cur: r.fig.currency ?? cur3(r.f.currency) ?? '', figText: r.fig.minor !== undefined ? minorText(r.fig.minor, r.fig.currency) : null, why: r.fig.why ?? '',
        confidence: r.f.confidence, formula: r.f.formula, doesNotProve: r.f.doesNotProve, disposition: r.disp ? (r.verChanged ? 'open' : r.disp.state) : 'ambiguous', stale: r.notInForce,
        reasons: [...(r.f.reasons ?? []).slice(0, 10).map((x) => x?.text).filter(Boolean), ...(r.f.claimHold ?? []).slice(0, 10).map((h) => h?.text ?? h?.code).filter(Boolean).map((x) => 'claim hold: ' + x)],
        sourceLines: packCitationLines(r.f), nextText: nextOf(r), total: r.total, stored: r.stored,
        cited: r.cited.map((c) => ({ where: `${c.source} file ${c.file + 1}, line ${c.line}, sha256 ${c.sha256 ?? 'unknown'}`, text: c.text !== null ? shownLine(c.text) : null })) })),
      notChecked: [...(ledger?.entries ?? []).map((e) => ({ subject: `${e.scope}: ${e.subject}`, reason: e.reason })), ...own.map(([, subject, reason]) => ({ subject, reason }))],
    };
    add(REPORT_FILE, renderClientReport(model));
  }

  // evidence per finding
  for (const r of rows) {
    const L = [`${r.no}  finding id (exact, JSON text): ${JSON.stringify(r.id)}`, `finding id (display form): ${clean(r.id, LIMITS.idChars + 100).replace(/\s+/g, ' ')}`, `rule: ${oneLine(r.f.rule, 20)}   sku: ${oneLine(r.f.sku, 80)}   state: ${stateWord[r.state] ?? oneLine(r.state, 40)}`, `title: ${oneLine(r.f.title, 300)}`, `how the figure is built: ${oneLine(r.f.formula, 600) || 'not stated by the run'}`, `what it does not show: ${oneLine(r.f.doesNotProve, 500) || 'not stated by the run'}`];
    for (const x of (r.f.reasons ?? []).slice(0, 10)) if (x?.text) L.push(`reason: ${oneLine(x.text, 300)}`);
    for (const h of (r.f.claimHold ?? []).slice(0, 10)) L.push(`claim hold: ${oneLine(h?.text ?? h?.code ?? h, 300)}`);
    L.push('', `cited lines: ${r.cited.length} listed, ${r.total} counted by the run, ${r.stored} with stored text`);
    if (r.cited.length < r.total) L.push(`NOT LISTED: ${count(r.total - r.cited.length, 'cited line')} ${agree(r.total - r.cited.length, 'is', 'are')} counted by the run but not listed in it.`);
    const hdr = r.cited.find((c) => c.header)?.header; if (hdr) L.push(`column names (line 1): ${oneLine(hdr, 600)}`);
    for (const c of r.cited) L.push(c.text !== null ? `${c.source} file ${c.file + 1}, line ${c.line}, sha256 ${c.sha256}: ${shownLine(c.text)}` : `${c.source} file ${c.file + 1}, line ${c.line}, sha256 ${c.sha256 ?? 'unknown'}: NOT STORED in the workspace (the line is not in this packet)`);
    add(`evidence/${r.no}.txt`, L.join('\n') + '\n');
  }
  for (const [no, c] of checklistFor) {
    const L = [`${no}  claim checklist (research on file for this rule and store; not a statement that a claim can be filed)`, `store: ${oneLine(c.marketplace, 20)}`, `route: ${oneLine(c.route, 1600)}`, '', 'Needed:', ...c.required.map((x) => `- ${x}`), '', 'Also useful:', ...c.recommended.map((x) => `- ${x}`), '', 'Check yourself:', ...c.checkYourself.map((x) => `- ${x}`), '', 'Amazon decides:', ...c.amazonDecides.map((x) => `- ${x.text}`), '', 'Not verified:', ...c.unverified.map((x) => `- ${x}`), '', 'Sources:', ...c.sources.map((x) => `- ${x}`), '', 'No deadline is stated here. Check the window with Seller Central.'];
    add(`claim-checklist/${no}.txt`, L.join('\n') + '\n');
  }

  // 00 cover sheet
  const C = ['# Review packet', '', 'This is a review packet. It is not a claim file and it is not ready to send. Nothing has been filed, sent or claimed.', '',
    `- Client id: ${clientId}${label ? `  (label typed by the office: ${mdSafe(label, 100)})` : ''}`, `- Period: ${mdSafe(periodLabel || period.id, 60)}  (period id ${period.id})`, `- Run: ${run.runId} (a number local to this period), tool version ${mdText(run.ruleVersion, 40)}, stored at ${mdText(snapshot.ranAt, 40)}`, `- Packet identity: ${identity}`, '- Rule and fee-table versions: not recorded in the stored run. The tool version above is not a rule version.',
    `- Packet made: ${generatedAt} (clock supplied by the caller)`, `- Sign-off state of this period: ${sign.state}`, `- Findings in this packet: ${rows.length} (${rows.filter((r) => r.held).length} held, ${rows.filter((r) => r.state === 'estimate_only').length} estimate)`, '', '## Figures (only the findings selected for this packet)', '',
    laneList.length ? 'Each line is one currency and one state. They are never added together.' : 'No arithmetic figures in this packet. It is an evidence-only packet: the findings below carry no figure of their own that this tool adds up.', ''];
  if (noFig) C.push(cleanPeriod ? 'Nothing was found in this period\'s run. This is a limit of what was checked (see 05-not-checked.csv and 05-not-checked-packet.csv), not a finding that the charges are right.' : `Selected items by state: ${breakdown}`, '');
  for (const l of laneList) C.push(`- ${l.cur}, ${stateWord[l.state] ?? l.state}: ${minorText(l.minor, l.cur)} (${l.n} item${l.n === 1 ? '' : 's'})`);
  if (noFigure) C.push('', `${noFigure} selected item${noFigure === 1 ? ' has' : 's have'} no figure (held, estimate-less or not exactly representable). See no_figure_because in 01-findings.csv.`);
  C.push('', '## Read first', '');
  if (report.completenessChecked === false) C.push('- The run could not check that the settlement files are complete. A person has to confirm the set. Held items are listed without a figure.');
  if (report.addsUp === false || (report.addsUp === undefined && report.reliable === false && report.completenessChecked !== false)) C.push('- The run reports that the settlement file does not add up. Held items are listed without a figure.');
  if (rows.some((r) => r.notInForce)) C.push(`- ${count(rows.filter((r) => r.notInForce).length, 'decision')} ${agree(rows.filter((r) => r.notInForce).length, 'is', 'are')} stale: the finding or the tool version changed after the decision. ${agree(rows.filter((r) => r.notInForce).length, 'It is', 'They are')} shown in 03-decisions.csv and are not applied.`);
  C.push('- Decisions are saved per client, not per period. A decision shown here was matched by finding identity, and a matching run number does not show the period.');
  if (rows.some((r) => r.stored < r.cited.length)) C.push('- Some cited lines have no stored text. They are named in the evidence files and in 05-not-checked-packet.csv.');
  if (rows.some((r) => r.amb)) C.push('- Some selected findings share an identity with another finding in the run. They are listed without a figure and no decision is applied to them.');
  C.push('- A figure marked needs review waits for a person. An estimate is never counted in another figure.', '- Where no verified claim route exists for a store, no filing step is given.', '- Labels in the decisions and sign-off files are self-entered text, not a verified identity or an authorization.', '', '## Findings', '');
  for (const r of rows) C.push(`- ${r.no}  id ${mdSafe(r.id, LIMITS.idChars + 100)}  rule ${mdText(r.f.rule, 12)}  ${r.held ? 'held' : (stateWord[r.state] ?? r.state)}${r.fig.minor !== undefined ? `  ${minorText(r.fig.minor, r.fig.currency)} ${r.fig.currency}` : '  no figure'}  disposition: ${r.disp ? (r.verChanged ? 'open' : r.disp.state) + (r.notInForce ? ' (stale decision)' : '') : 'ambiguous'}${r.fig.minor === undefined && r.fig.why ? `  reason for no figure: ${mdText(r.fig.why, 200)}` : r.amb ? `  reason for no figure: ${mdText(r.fig.why, 200)}` : ''}`);
  C.push('', '## Files', '', '- 01-findings.csv: exact finding ids, keys, run id, states, figures, disposition, claim checklist status', '- 02-figures-by-currency.csv: one line per currency and state', '- 03-decisions.csv: saved decisions on these findings, with stale ones marked', '- 04-signoff.txt: sign-off record for the period', '- 05-not-checked.csv and 05-not-checked-packet.csv: what the run and this packet did not check', '- 06-source-manifest.csv: SHA-256 of every file the run read', '- 07-client-report.html: one page for the client: summary in plain words, then the evidence appendix', '- evidence/: the cited lines kept in the workspace, per finding', '- PACKET-MANIFEST.txt: SHA-256 of every file here', '', 'To re-check the hashes, compute SHA-256 of each file and compare with PACKET-MANIFEST.txt.');
  files.unshift({ name: '00-COVER-SHEET.md', bytes: utf8(C.join('\n') + '\n') });

  // manifest
  const hashed = []; for (const f of files) hashed.push({ ...f, sha256: await sha256Hex(f.bytes) });
  const M = [`${PACKET_FORMAT}`, `tool: ${TOOL.name} ${TOOL.version}`, `client: ${clientId}`, `period: ${period.id}`, `run: ${run.runId}`, `identity: ${identity}`, ...(cleanPeriod ? ['kind: clean-period'] : []), `generatedAt: ${generatedAt}`, `findings: ${rows.map((r) => r.no).join(' ')}`, `finding-ids-sha256: ${hashValue(rows.map((r) => r.id))}`, '', 'SHA-256, BYTES AND NAME OF EVERY OTHER FILE IN THIS PACKET', ...hashed.map((f) => `${f.sha256}  ${String(f.bytes.length).padStart(8)}  ${f.name}`), '', 'These hashes catch accidents and partial edits. Anyone who can edit a file and this manifest together can make them agree.'].join('\n') + '\n';
  const entries = [...hashed.map((f) => ({ name: f.name, bytes: f.bytes })), { name: 'PACKET-MANIFEST.txt', bytes: utf8(M) }];
  const total = entries.reduce((n, e) => n + e.bytes.length, 0);
  if (entries.length > LIMITS.entries || total > LIMITS.packetBytes) refuse('PACKET_TOO_LARGE', `This packet would be ${total} bytes in ${entries.length} files; the limits are ${LIMITS.packetBytes} bytes and ${LIMITS.entries} files. Nothing was built. Select fewer findings.`);
  const zip = zipStore(entries, { date: new Date(generatedAt) });
  const v = await verifyReviewPacket(zip);
  if (!v.ok) throw new Error('the packet does not read back as built: ' + v.problems[0]);
  return { identity, zip, fileName: `sfa-review-packet-${clientId}-${period.id}.zip`, files: hashed.map((f) => ({ name: f.name, sha256: f.sha256, bytes: f.bytes.length })), manifest: M, figures: laneList.map((l) => ({ currency: l.cur, state: l.state, items: l.n, minor: l.minor })), findings: rows.map((r) => ({ no: r.no, id: r.id, state: r.state, held: r.held, stale: Boolean(r.disp?.stale), storedLines: r.stored, citedLines: r.cited.length })), generatedAt };
}

const NAME_OK = /^(00-COVER-SHEET\.md|0[1-6]-[a-z-]+\.(csv|txt)|07-client-report\.html|PACKET-MANIFEST\.txt|evidence\/F-\d{3}\.txt|claim-checklist\/F-\d{3}\.txt)$/;
/** Independent check of a packet's bytes: names, hashes against the manifest, and the per-currency figures recomputed from 01-findings.csv in BigInt. Reads nothing else. */
export async function verifyReviewPacket(bytes) {
  const problems = [];
  if (!(bytes instanceof Uint8Array) || bytes.length > LIMITS.packetBytes + 1e6) return { ok: false, problems: ['the file is larger than a packet can be'] };
  let entries; try { entries = readZip(bytes); } catch (e) { return { ok: false, problems: ['the file is not a readable packet: ' + oneLine(e?.message, 160)] }; }
  if (entries.length > LIMITS.entries) problems.push('too many entries'); if (entries.reduce((n, e) => n + e.bytes.length, 0) > LIMITS.packetBytes) problems.push('the entries are larger than a packet can be');
  const by = new Map(); for (const e of entries) { if (by.has(e.name)) problems.push('duplicate entry ' + oneLine(e.name, 60)); by.set(e.name, e); if (!safeEntryName(e.name) || !NAME_OK.test(e.name)) problems.push('entry name not allowed: ' + oneLine(e.name, 60)); }
  const man = by.get('PACKET-MANIFEST.txt'); if (!man) return { ok: false, problems: [...problems, 'PACKET-MANIFEST.txt is missing'] };
  const mt = new TextDecoder().decode(man.bytes); if (!mt.startsWith(PACKET_FORMAT + '\n')) problems.push('the manifest is not a ' + PACKET_FORMAT + ' manifest');
  const listed = new Map(); for (const l of mt.split('\n')) { const m = /^([0-9a-f]{64})  +(\d+)  (.+)$/.exec(l); if (m) { if (listed.has(m[3])) problems.push('manifest lists ' + oneLine(m[3], 60) + ' twice'); listed.set(m[3], { sha: m[1], bytes: Number(m[2]) }); } }
  for (const [n, e] of by) { if (n === 'PACKET-MANIFEST.txt') continue; const w = listed.get(n); if (!w) { problems.push('not in the manifest: ' + oneLine(n, 60)); continue; } if (w.bytes !== e.bytes.length) problems.push('size differs from the manifest: ' + oneLine(n, 60)); if ((await sha256Hex(e.bytes)) !== w.sha) problems.push('hash differs from the manifest: ' + oneLine(n, 60)); }
  for (const n of listed.keys()) if (!by.has(n)) problems.push('listed in the manifest but missing: ' + oneLine(n, 60));
  for (const must of ['00-COVER-SHEET.md', '01-findings.csv', '02-figures-by-currency.csv', '05-not-checked-packet.csv', '06-source-manifest.csv']) if (!by.has(must)) problems.push('required file missing: ' + must);
  // figures re-derived from the findings file, then the cover sheet and the manifest header checked against them
  const f1 = by.get('01-findings.csv'), f2 = by.get('02-figures-by-currency.csv'), cov = by.get('00-COVER-SHEET.md');
  if (f1 && f2) {
    const rowsOf = (b) => parseCsv(new TextDecoder().decode(b));
    const a = rowsOf(f1.bytes), b = rowsOf(f2.bytes); const h = a[0] ?? [], ix = (n) => h.indexOf(n);
    for (const n of ['no', 'client_id', 'finding_id', 'run_id', 'period_id', 'state', 'currency', 'amount_minor', 'amount', 'counted_in_figure']) if (ix(n) < 0) problems.push('01-findings.csv has no column ' + n);
    const sums = new Map(); const dataRows = a.slice(1); const text = (r, n) => r[ix(n)] ?? '';
    for (const r of dataRows) {
      const m = text(r, 'amount_minor'), cur = text(r, 'currency');
      if (m !== '') { if (!/^\d+$/.test(m)) { problems.push('an amount is not a plain non-negative whole number of minor units: ' + oneLine(text(r, 'no'), 10)); continue; } if (!/^[A-Z]{3}$/.test(cur)) { problems.push('an amount has no currency: ' + oneLine(text(r, 'no'), 10)); continue; } if (text(r, 'amount') !== minorText(BigInt(m), cur)) problems.push('the amount text differs from amount_minor: ' + oneLine(text(r, 'no'), 10)); }
      if (text(r, 'counted_in_figure') === 'no' && text(r, 'state') !== 'estimate_only') { if (m) problems.push('a held or figure-less item carries an amount: ' + oneLine(text(r, 'no'), 10)); continue; }
      if (m === '') continue;
      const k = `${cur}|${text(r, 'state')}`; const s2 = sums.get(k) ?? { n: 0, v: 0n }; s2.n += 1; s2.v += BigInt(m); sums.set(k, s2);
    }
    const bh = b[0] ?? []; const bi = (n) => bh.indexOf(n); const seen = new Set();
    const nf = b.slice(1).filter((r) => r[bi('state')] === 'no_figures'); if (nf.length && (nf.length !== 1 || b.length !== 2 || sums.size || nf[0][bi('amount_minor')] || !/^No arithmetic figures in this packet/.test(nf[0][bi('no_figures_reason')] ?? ''))) problems.push('a no_figures line is beside a figure or carries an amount');
    if (!nf.length && !sums.size) problems.push('02-figures-by-currency.csv is empty without a no_figures reason');
    for (const r of b.slice(1)) { if (r[bi('state')] === 'no_figures') continue; const k = `${r[bi('currency')]}|${r[bi('state')]}`; seen.add(k); const s2 = sums.get(k); if (!s2 || String(s2.v) !== r[bi('amount_minor')] || String(s2.n) !== r[bi('items')]) problems.push('figure line does not match the findings: ' + oneLine(k, 30)); else if (/^[A-Z]{3}$/.test(r[bi('currency')]) && r[bi('amount')] !== minorText(s2.v, r[bi('currency')])) problems.push('figure amount text differs from its minor units: ' + oneLine(k, 30)); }
    for (const k of sums.keys()) if (!seen.has(k)) problems.push('figure line missing: ' + oneLine(k, 30));
    // cover sheet: its figure lines and finding lines must be the ones 02 and 01 give
    if (cov) {
      const ct = new TextDecoder().decode(cov.bytes); const stateOf = new Map(Object.entries(stateWord).map(([k, v]) => [v, k]));
      const coverFig = ct.split('\n').map((l) => /^- ([A-Z]{3}), (.+): (\d+(?:\.\d+)?) \((\d+) items?\)$/.exec(l)).filter(Boolean).map((m) => `${m[1]}|${stateOf.get(m[2]) ?? m[2]}|${m[3]}|${m[4]}`).sort();
      const want = [...sums.entries()].map(([k, v2]) => { const [cur, st] = k.split('|'); return `${cur}|${st}|${minorText(v2.v, cur)}|${v2.n}`; }).sort();
      if (JSON.stringify(coverFig) !== JSON.stringify(want)) problems.push('the cover sheet figures do not match 02-figures-by-currency.csv');
      for (const r of dataRows) { const no = text(r, 'no'); const line = ct.split('\n').find((l) => l.startsWith(`- ${no}  `)); if (!line) { problems.push('the cover sheet does not list ' + oneLine(no, 10)); continue; } const m = text(r, 'amount_minor'); const tail = m !== '' ? `  ${text(r, 'amount')} ${text(r, 'currency')}  disposition:` : '  no figure  disposition:'; if (!line.includes(tail)) problems.push('the cover sheet amount differs from 01-findings.csv for ' + oneLine(no, 10)); }
      const cr = by.get(REPORT_FILE);
      if (cr) { const hd = (n) => { const m = new RegExp('^' + n + ': (.*)$', 'm').exec(mt.split('\n\nSHA-256')[0] ?? ''); return m ? m[1] : ''; }; const ff = new Map(dataRows.map((r) => [text(r, 'no'), { minor: text(r, 'amount_minor'), cur: text(r, 'currency') }])); for (const x of checkClientReport(cr.bytes, { identity: hd('identity'), sums, findingFigures: ff })) problems.push(x); }
      const idLine = /^- Packet identity: (.+)$/m.exec(ct); const cl = /^- Client id: ([^ \n]+)/m.exec(ct);
      // manifest header against 01 and the cover sheet
      const head = (n) => { const m = new RegExp('^' + n + ': (.*)$', 'm').exec(mt.split('\n\nSHA-256')[0] ?? ''); return m ? m[1] : null; };
      const clients = new Set(dataRows.map((r) => text(r, 'client_id'))), periods = new Set(dataRows.map((r) => text(r, 'period_id'))), runs = new Set(dataRows.map((r) => text(r, 'run_id')));
      const isClean = head('kind') === 'clean-period';
      if (isClean !== (dataRows.length === 0)) problems.push(isClean ? 'the manifest says clean-period but the findings file lists findings' : 'a packet with no findings must say that it is a clean-period packet');
      if (!isClean) {
      if (clients.size !== 1 || head('client') !== [...clients][0]) problems.push('the manifest client does not match the findings');
      if (periods.size !== 1 || head('period') !== [...periods][0]) problems.push('the manifest period does not match the findings');
      if (runs.size !== 1 || head('run') !== [...runs][0]) problems.push('the manifest run does not match the findings');
      }
      if (head('findings') !== dataRows.map((r) => text(r, 'no')).join(' ')) problems.push('the manifest findings list does not match the findings');
      if (head('finding-ids-sha256') !== hashValue(dataRows.map((r) => text(r, 'finding_id')))) problems.push('the manifest finding ids do not match the findings');
      if (!idLine || idLine[1] !== head('identity')) problems.push('the cover identity does not match the manifest');
      if (!cl || cl[1] !== head('client')) problems.push('the cover client does not match the manifest');
      const idm = /^([^/]+)\/([^/]+)\/run-([^/]+)\//.exec(head('identity') ?? ''); if (!idm || idm[1] !== head('client') || idm[2] !== head('period') || idm[3] !== head('run')) problems.push('the manifest identity does not match its own client, period and run');
    }
  }
  return { ok: problems.length === 0, problems, files: [...by.keys()] };
}
/** Small RFC-4180 reader for the packet's own CSVs (quoted cells, doubled quotes, newlines inside quotes). */
function parseCsv(t) {
  const out = []; let row = [], cell = '', q = false;
  for (let i = 0; i < t.length; i++) { const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(cell); cell = ''; } else if (c === '\n') { row.push(cell); out.push(row); row = []; cell = ''; } else cell += c; }
  if (cell || row.length) { row.push(cell); out.push(row); }
  return out;
}

/** The workspace path: reads one client's one period and the office store from an opened Workspace. Never reads another client. */
export async function buildReviewPacketFromWorkspace(ws, { clientId, periodId, select, generatedAt, firmName }) {
  const rec = ws.list().find((r) => r.id === clientId); if (!rec) refuse('NO_CLIENT', 'That client is not in this workspace.');
  let data; try { data = await ws.period(clientId, periodId); } catch (e) { if (e?.code === 'NO_PERIOD') refuse('NO_PERIOD', 'That period is not stored for this client.'); throw e; }
  if (data.pruned) refuse('PERIOD_PRUNED', 'This period is stored as a summary only (retention removed its detail), so there are no findings or cited lines to put in a packet.');
  let cleanPeriod = false;
  if (select === 'all' && Array.isArray(data.snapshot?.report?.findings) && data.snapshot.report.findings.length === 0) { cleanPeriod = true; select = []; } else
  if (select === 'all') { // every finding whose id is unique in the run; a repeated id is left out and named in the packet's own limits, never guessed at
    const seenIds = new Map(); for (const f of data.snapshot?.report?.findings ?? []) { const k = findingIdentity(f); seenIds.set(k, (seenIds.get(k) ?? 0) + 1); }
    select = [...seenIds.entries()].filter(([k, n]) => k && n === 1).map(([k]) => k);
  }
  let store = null; try { store = await loadOffice(ws); } catch (e) { refuse('OFFICE_STORE_UNREADABLE', 'The decisions and sign-offs saved in this workspace did not pass their own checks (' + oneLine(e?.message, 160) + '). No packet was built, because a packet without them would look whole and not be.'); }
  return buildReviewPacket({ clientId, clientLabel: rec.label, period: { id: periodId, label: data.summary.label }, snapshot: data.snapshot, excerpts: data.excerpts, store, select, generatedAt, firmName, cleanPeriod });
}
