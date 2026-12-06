// Per-finding evidence (ARCHITECTURE-V2 2.12): the original lines from the seller's own files,
// quoted cell for cell, plus paste-ready text. The CSV leads with source,file_name,line and then
// the cells of that line under the source file's own header. A finding that cites rows from more
// than one file gets one block per source, separated by one blank line, each with its own header.
import { READY_NO_DEADLINE } from './claim-form.js';
import { windowReasonLine, windowNotConfirmedLine } from './claim-checklist.js';
import { quotedNote, clean, csvRow, dataText, skuText, titleText, nounFor } from './text.js';
import { packCitationLines } from './citation.js';
import { calendarLine } from './calendar-line.js';
import { KNOWN } from '../dictionary.js';
import { SourceBook, lineAt, refsOf, baselineLabel, neutralFileName } from './sources.js';
import { directionClause, directionOf, claimStateOf, reasonCodesOf, STATE_TEXT, reasonText, reasonTextPlain, claimLanguageAllowed, filingStateOf, filingBlockerCodes, heldUntilText } from './state.js';
import { formatMinor, toMinor } from './money.js';
import { nextStep as deriveNextStep, NEXT_STEP_CAP } from './next-step.js';
import { limitsFor, limitLine } from './limits.js';
import { referralStatement } from './referral.js';
import { partialInfo } from './partial.js';
import { comparisonRows, ROLE, ROLE_TEXT } from './comparison.js';
import { RULE_LABELS } from '../engine/derive/coverage.js';

const SOURCE_ORDER = ['settlement', 'fee_preview', 'declared', 'rulepack'];

function blocks(refs, book) {
  // `refs` may carry a `role`; a cited row with no role is a cited row.
  const groups = new Map();
  // Group by the file a row is actually read from: a ref that names its file is grouped by that name,
  // so a finding that cites two files always produces two blocks even if the indexes disagree.
  for (const r of refs) {
    const name = r.fileName ?? book?.resolve(r.source, r.file)?.fileName ?? null;
    const k = `${r.source}\u0000${name ?? `#${r.file}`}`;
    if (!groups.has(k)) groups.set(k, { source: r.source, file: r.file, name, refs: [] });
    groups.get(k).refs.push(r);
  }
  const list = [...groups.values()].sort((a, b) => (SOURCE_ORDER.indexOf(a.source) - SOURCE_ORDER.indexOf(b.source)) || a.file - b.file);
  return list.map((g) => {
    const rows = [];
    const first = g.refs.map((r) => lineAt(book, r)).find((l) => l.ok);
    const tabular = !!first?.tabular;
    const header = tabular ? ['source', 'file_name', 'line', ...first.header] : ['source', 'file_name', 'line', 'raw_line'];
    // Evidence must reproduce the cell the source file wrote, byte for byte: a negative amount here is data, not text, and an apostrophe
    // would stop the row matching the line it cites (the integration golden digests caught exactly that on all 20 corpus cases). So the
    // cells keep the content-based rule: an amount keeps its bytes, and only text that could start a formula is neutralised.
    rows.push(csvRow([...header, 'evidence_role']));
    for (const r of g.refs.slice().sort((a, b) => a.line - b.line)) {
      const line = lineAt(book, r);
      const name = r.fileName ?? line.fileName ?? `${r.source}-${r.file + 1}`;
      if (!line.ok) { rows.push(csvRow(['unreadable', name, r.line, line.reason, ...Array(Math.max(0, header.length - 4)).fill(''), r.role ?? ROLE.CITED])); continue; }
      {
        const cells = tabular ? line.cells.slice() : [line.raw];
        while (cells.length < header.length - 3) cells.push('');
        rows.push(csvRow([r.source, name, r.line, ...cells, r.role ?? ROLE.CITED]));
      }
    }
    return rows.join('\n');
  });
}

/** The cited rows plus the rows the money depends on, each marked. */
export function evidenceRefs(finding, book, refs) {
  const cmp = comparisonRows(finding, book, refs);
  return { refs: [...refs.map((r) => ({ ...r, role: ROLE.CITED })), ...cmp.rows], comparison: cmp };
}

export function evidenceCsv(finding, book, opts = {}) {
  const base = opts.refs ?? refsOf(finding, book);
  const refs = evidenceRefs(finding, book, base).refs;
  if (!refs.length) {
    return [csvRow(['source', 'file_name', 'line', 'note']), csvRow(['none', '', '', 'This finding cites no rows: it compares values you entered with a figure from another file.'])]
      .join('\n') + '\n';
  }
  return blocks(refs, book).join('\n\n') + '\n';
}

export const PASTE_START = 'Your claim text starts on the next line.';
export const PASTE_END = 'Your claim text ends above.';
export const ADVICE_START = 'FOR YOU, NOT FOR AMAZON (our notes, not part of your claim):';
export function caseText(report, finding, book, opts = {}) {
  const rank = opts.rank ?? 1;
  const refs = opts.refs ?? refsOf(finding, book);
  const state = opts.state ?? claimStateOf(finding);
  const reasons = reasonCodesOf(finding);
  const next = opts.nextStep ?? deriveNextStep(finding, { rank, state, fileNames: opts.fileNames ?? [], asOf: opts.asOf, generatedAt: opts.generatedAt });
  const t = []; // the claim: what the seller pastes to Amazon
  const v = []; // our advice to the seller, printed below the divider and never part of the claim
  { // The claim is pasted into a form the marketplace reads, so it names the file by its role and never by the name the
    // seller's own system gave it: an accounting office names a file for the client it belongs to, and that client's name
    // has no business reaching Amazon. MANIFEST.txt ties the role to the exact bytes by SHA-256.
    const src = (opts.fileNames ?? [])[0];
    t.push(`Fee evidence from the settlement report I uploaded${src ? ` (${neutralFileName('settlement', 0, src)}, listed in MANIFEST.txt with its SHA-256)` : ''}. Generated by an independent tool; the marketplace has not confirmed it.`); }
  t.push('');
  const pInfo = partialInfo(report, book);
  if (pInfo.partial) t.push(pInfo.sentence);
  t.push(`What I found: ${titleText(finding, rank, 300, KNOWN)}`);
  { const cl2 = calendarLine(finding); if (cl2) v.push(`Fee calendar: ${cl2}`); }
  v.push(`Rule: ${RULE_LABELS[finding.rule] ?? 'a check'}`);
  v.push(`Claim state: ${state} - ${STATE_TEXT[state] ?? 'state not described'}`);
  const fil = filingStateOf(finding);
  if (fil === 'ready') v.push('Filing state: a claim route is stated and nothing is held, so this is something you can ask Amazon about. The route found applies only if the cause is a measurement; see the route below.' + (finding.deadlineUnconfirmed ? ' ' + READY_NO_DEADLINE : ''));
  else if (fil === 'held') {
    const codes = filingBlockerCodes(finding);
    v.push(`Filing state: held until ${heldUntilText(codes)}. This amount is not part of what you can ask Amazon about.`);
  } else if (fil === 'past_window') {
    v.push(`Filing state: the window you entered has passed${finding.deadline?.date ? ` (it ended ${clean(finding.deadline.date, 20)})` : ''}, so this money cannot be claimed now on that window. This amount is not part of what you can ask Amazon about.`);
  } else if (fil === 'no_route_stated') v.push('Filing state: money found, but no claim route is stated for it. This amount is not part of what you can ask Amazon about.');
  if (reasons.length) v.push(`Why it is flagged: ${clean(reasonTextPlain(reasons), 600)}`);
  if (finding.sku) t.push(`SKU: ${skuText(finding.sku, rank)}`);
  if (finding.firstDay) t.push(`First posted: ${finding.firstDay}`);
  if (finding.lastDay) t.push(`Last posted in the file: ${finding.lastDay}`);
  if (finding.units != null) t.push(`Units affected: ${finding.units}`);
  if (finding.orders != null) t.push(`Orders affected: ${finding.orders}`);
  // A figure that is not exact in whole minor units is refused and said so; it is never omitted and never rounded.
  const exact = (v) => (typeof v === 'number' ? toMinor(v, finding.currency) : undefined);
  const refusedLine = (what) => t.push(`${what}: not shown, because the figure is not exact in whole minor units, so it is refused rather than rounded`);
  if (exact(finding.money) === null) refusedLine('Calculated difference');
  if (exact(finding.extraMoney) === null) refusedLine('Estimate');
  const money = typeof exact(finding.money) === 'number' ? formatMinor(exact(finding.money), finding.currency) : null;
  const extra = typeof exact(finding.extraMoney) === 'number' ? formatMinor(exact(finding.extraMoney), finding.currency) : null;
  const canClaim = claimLanguageAllowed(finding, state);
  if (canClaim && money) t.push(`Calculated difference: ${money} ${finding.currency ?? ''}`.trim());
  else if (money) t.push(`Amount in question, not money we can point to in your files as it stands (${state}${(finding.holds ?? []).some((h) => h.dupLines || h.nearDupLines) ? '; may be double counted, unverified' : ''}): ${money} ${finding.currency ?? ''}${directionClause(finding, (x) => `${formatMinor(toMinor(x, finding.currency), finding.currency)} ${finding.currency ?? ''}`.trim()) ? `, ${directionClause(finding, (x) => `${formatMinor(toMinor(x, finding.currency), finding.currency)} ${finding.currency ?? ''}`.trim())}` : ''}`.trim());
  else if (extra && state === 'advisory') t.push(`Cost observation, not an amount to claim (advisory): ${extra} ${finding.currency ?? ''}`.trim());
  else if (extra) t.push(`Estimate, not money we can point to in your files (${state}): ${extra} ${finding.currency ?? ''}`.trim());
  else t.push('Money figure: none calculated for this finding.');
  const refl = referralStatement(finding, finding.marketplace);
  if (refl) v.push(`Referral category: ${refl}`);
  for (const l of packCitationLines(finding)) v.push(l);
  for (const l of limitsFor(finding.rule, report?.params)) v.push(`Limit: ${limitLine(l)}`);
  t.push(`How it is calculated: ${clean(finding.formula, 600)}${(finding.holds ?? []).some((h) => h.dupLines || h.nearDupLines) ? ' (the amount may be double counted, unverified)' : ''}`);
  const shown = refs.length;
  const total = finding.refsTotal ?? shown;
  t.push(`Rows: ${total} ${nounFor(total, 'line')} of my files${shown < total ? ` (the first ${shown} are listed in evidence-${rank}.csv)` : ` (listed in evidence-${rank}.csv)`}.`);
  const cmp = comparisonRows(finding, book, refs);
  if (finding.baselineRefs?.length) t.push(`Earlier level (baseline) read from: ${clean(baselineLabel(finding, book), 400)}. These rows are listed apart from the rows above, which are the ones carrying the difference.`);
  if (cmp.rows.length) {
    const parts = Object.entries(cmp.counts).map(([k, n]) => `${n} ${k} ${nounFor(k, 'row')}`);
    t.push(`Comparison rows also in evidence-${rank}.csv (column evidence_role): ${parts.join(', ')}. Rows marked baseline are the earlier level this difference is measured against.`);
  }
  for (const g of cmp.gaps) t.push('Rows missing from this evidence: ' + clean(g, 300));
  if (finding.assumptions?.length) { t.push('Assumptions:'); for (const a of finding.assumptions) t.push('- ' + clean(a, 300)); }
  if (finding.windowNote) v.push('Note: ' + clean(finding.windowNote, 400));
  if (quotedNote(finding.deadline?.sourceNote)) v.push(quotedNote(finding.deadline.sourceNote));
  if (finding.deadline?.date) v.push('Deadline from the window I entered: ' + finding.deadline.date + '. ' + clean(finding.deadline.basis, 300));
  if (next) {
    v.push('');
    v.push('Next step: ' + clean(next.action, NEXT_STEP_CAP));
    if (next.claimType) v.push('What to ask for: ' + clean(next.claimType, 120));
    if (next.attach?.length) v.push('Attach from this bundle: ' + clean(next.attach.join('; '), 400));
    if (next.attachBySeller?.length) v.push('You must also attach (your own): ' + clean(next.attachBySeller.join('; '), 400));
    if (next.deadlineText) v.push('Timing: ' + clean(next.deadlineText, 1100));
    if (next.checklist?.loaded) {
      if (next.checklist.route) v.push('Where to open this claim (Amazon\'s own route): ' + clean(next.checklist.route, 1600));
      { const nc = windowNotConfirmedLine(next.checklist); if (nc) v.push(nc); }
      if (next.checklist.window) { v.push('Claim window as the research found it: ' + clean(next.checklist.window, 700)); const wr = windowReasonLine(next.checklist); if (wr) v.push(clean(wr, 1000)); }
      if (next.checklist.required?.length) v.push('The form asks for: ' + clean(next.checklist.required.join('; '), 600));
      if (next.checklist.recommended?.length) v.push('Also worth attaching: ' + clean(next.checklist.recommended.join('; '), 400));
      if (next.checklist.checkYourself?.length) v.push('Check these yourself before you raise this. A settlement file cannot show them, and this report does not say the product is eligible: ' + clean(next.checklist.checkYourself.join('; '), 600) + '.');
      if (next.checklist.rejections?.length) v.push('Stated reasons claims get rejected: ' + clean(next.checklist.rejections.map((r) => r.text).join('; '), 600));
      if (next.checklist.sources?.length) v.push('Where that comes from: ' + clean(next.checklist.sources.join('; '), 400));
      if (next.checklist.confidence) v.push('How sure the research is: ' + clean(next.checklist.confidence, 300));
      if (next.checklist.unverified?.length) v.push('Not verified by the research: ' + clean(next.checklist.unverified.join('; '), 300));
    } else if (next.checklist) {
      if ((next.checklist.note ?? '') !== next.action) v.push('Claim checklist: ' + clean(next.checklist.note ?? 'no researched checklist covers this case, so no requirement from the claim form is stated here.', 500));
      if (next.checklist.windowOnly?.lines?.length) for (const l of next.checklist.windowOnly.lines) v.push(clean(l, 900));
    }
    if (next.conflict) { v.push(clean(next.conflict.text, 300)); for (const o of next.conflict.options) v.push(`- ${clean(o.window, 200)} (${clean(o.source, 200)})`); }
    if (next.reimbursedCheck) v.push('Not already reimbursed: ' + clean(next.reimbursedCheck, 400));
    if (next.statedWindow) {
      const w = next.statedWindow;
      v.push(`Amazon's stated window: ${clean(w.text, 300)}${w.source ? ` (source ${clean(w.source, 200)}, accessed ${clean(w.accessedOn, 40)})` : ''}.`);
      if (w.latestDate) v.push(`Calculated from Amazon's stated window, not a deadline Amazon confirmed: the charge posted on ${clean(w.chargeDate, 20)}, so the window counted from that charge ends ${w.latestDate}${w.earliestDate ? `; not before ${w.earliestDate}` : ''}. Confirm in Seller Central before relying on this date.`);
      else v.push(`The charge posted on ${clean(w.chargeDate ?? 'a date this case does not carry', 20)}. No end date is calculated for it here; confirm the window in Seller Central.`);
    }
    if (next.duplicateWarning) v.push('Amazon states a claim like this is declined: ' + clean(next.duplicateWarning.text, 300));
    if (next.blockers?.length) { v.push('Before sending, note:'); for (const b of next.blockers) v.push('- ' + clean(b, 300)); }
  }
  t.push('');
  t.push('Limits of this evidence: ' + finding.doesNotProve);
  t.push('Please review the rows above and tell me how the fee was calculated for this item.');
  const out = [PASTE_START, ...t, PASTE_END];
  if (v.length) out.push('', ADVICE_START, ...v);
  return out.join('\n') + '\n';
}

/** Backwards-compatible entry point (legacy export.js and web/app.js): (report, finding, sources). */
export function evidencePack(report, finding, sources, opts = {}) {
  const book = opts.book ?? new SourceBook(sources);
  const rank = opts.rank ?? 1;
  const refs = opts.refs ?? refsOf(finding, book);
  const state = opts.state ?? claimStateOf(finding);
  const next = opts.nextStep ?? null;
  return { csv: evidenceCsv(finding, book, { refs }), text: caseText(report, finding, book, { rank, refs, state, nextStep: next }), name: `evidence-${rank}` };
}
