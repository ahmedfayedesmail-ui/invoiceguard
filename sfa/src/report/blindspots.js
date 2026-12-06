// "What this audit did not check" (blindSpots). One list, every gap in one place, in plain sentences.
// Every source of a gap feeds it: a refused run or file, a rule that did not run, a SKU or rule held in
// `unchecked`, rows the reader skipped or truncated, a file that does not add up or has no summary,
// the engine's own blind spots and data-quality notes, findings held out of the totals, claim
// steps that are not researched for a marketplace, claim windows that sources disagree about, and
// rows with no SKU. Nothing is read from a finding's money or claim state, and nothing here is
// dropped silently: if it was not checked, it appears.
//
// Each entry: { code, severity: 'high'|'medium'|'low', what, why, whatWouldUnlockIt }.
import { clean, dataText, idToken, nounFor } from './text.js';
import { groupUnchecked, MD_HELD_PER_RULE } from './bounds.js';
import { claimChecklist, windowStatusOf, windowSettled, windowReasonLine } from './claim-checklist.js';
import { RULE_LABELS, ruleWords } from '../engine/derive/coverage.js';
import { reconcileStatusOf } from './reconcile-status.js';

const SEV_ORDER = { high: 0, medium: 1, low: 2 };
const text = (s, n = 400) => dataText(s, n);
// A value that came from the seller's file is printed in prose only as a plain token ([A-Za-z0-9._:-], at most 64), as it is, or not at all:
// it is replaced by a positional reference. No sanitise-and-truncate middle path. The machine code stays stable and the reference sits beside it in `ref`.
const TOKEN = /^[A-Za-z0-9._:-]{1,64}$/;
const tok = (v, positional) => (typeof v === 'string' && TOKEN.test(v) ? v : positional);
const spot = (code, severity, what, why, whatWouldUnlockIt, ref = null) => ({
  code: clean(code, 80), severity, what: text(what), why: text(why), whatWouldUnlockIt: text(whatWouldUnlockIt), ...(ref ? { ref: clean(ref, 80) } : {}),
});

/**
 * What would unlock a held rule: the engine's own field when it sends one, otherwise the one generic sentence. This never reads the
 * reason text for a phrase (a control made of prose switches itself off when someone rewords the prose).
 */
/** Why a lone fee line flags no rule, said where the audit explains what it did not check. D1 needs a per-unit step with an
 *  earlier level to compare against, so one line, however far it sits from the rest, is not a step and is not checked as one. */
export const SINGLE_LINE_NOT_A_STEP = 'A single fee line is never a step on its own: a per-unit change needs an earlier level to compare with, so one line, however far it sits from the rest, is not checked as a step.';
export const GENERIC_UNLOCK = 'Fix the cause named above and run the audit again.';
/** D3 and D4 compare a settlement fee with a Fee Preview row, so a Fee Preview file for the same period is what lets them run. */
const UNLOCK_BY_RULE = { D3: 'Upload the Fee Preview file for the same period.', D4: 'Upload the Fee Preview file for the same period.' };
function unlockFor(item) {
  const u = item?.whatWouldUnlockIt ?? item?.unlock;
  if (typeof u === 'string' && u.trim()) return u;
  // The engine sent no field. A rule whose cause is known has its own line, keyed by rule code (never read from the reason's wording); the generic line is for a rule we do not know.
  const rules = Array.isArray(item?.rules) ? item.rules : item?.rule ? [item.rule] : [];
  if (rules.length && rules.every((r) => Object.prototype.hasOwnProperty.call(UNLOCK_BY_RULE, r))) return UNLOCK_BY_RULE[rules[0]];
  return GENERIC_UNLOCK;
}
function unlockForError(code, e) {
  if (code === 'MISSING_CONTEXT_COLUMNS' || code === 'MISSING_COLUMNS') return `Download the settlement report again with ${Array.isArray(e.missing) && e.missing.length ? 'the ' + e.missing.join(' and ') + ' column' : 'every column'}, and upload it.`;
  if (code === 'DUPLICATE_COLUMN') return 'Download the report again from Seller Central and upload it unchanged. A header that repeats a column cannot be read, and re-saving the file in a spreadsheet is the usual cause.';
  if (code === 'BLANK_HEADER') return 'Download the report again from Seller Central. If you edited the header row, put a name on every column before uploading it.';
  if (code === 'NO_INPUT' || code === 'EMPTY' || code === 'NO_ROWS') return 'Upload at least one settlement report that has rows.';
  if (code === 'ENCODING' || code === 'NOT_TSV') return 'Upload the settlement report as downloaded from Seller Central, without re-saving it in a spreadsheet.';
  if (code === 'TOO_LARGE' || code === 'TOO_MANY_ROWS' || code === 'MEMORY_ESTIMATE_TOO_HIGH') return 'Split the period into smaller settlement reports: by month, or by marketplace when a single month is still too big.';
  if (code === 'MEMORY_EXHAUSTED') return 'Add a smaller date range, or add fewer files in one run. The file ran out of memory while it was being read, so nothing was checked.';
  // A re-download gives the same refusal for these, so each family gets the action that can actually change the outcome.
  if (code === 'ARCHIVE_DAMAGED') return 'Download the report again and add the new file. Unzipping a damaged archive does not repair it, so a second download is the step that can change this.';
  if (code === 'ARCHIVE_ENCRYPTED') return 'Unzip the file yourself with the password and add the report file. A password-protected zip is not opened here.';
  if (code === 'ARCHIVE_ENTRY_TOO_LARGE') return 'A single report inside the zip is over the per-file limit, so unzipping it does not make it smaller. Split that report by marketplace, or add the other report files on their own.';
  if (String(code).startsWith('ARCHIVE_')) return 'Unzip the file yourself and add the report files on their own. Downloading the same zip again gives the same refusal.';
  if (code === 'RECORD_TOO_LARGE') return 'One line in the report is longer than this check can hold. Open the report, find the longest line, and download it again; if it is still refused, split the period.';
  if (code === 'ENCODING_JAPANESE') return 'Open the report as downloaded, save it as UTF-8 text without changing anything else, and add it again.';
  return 'Download the report again from Seller Central and upload it unchanged.';
}

export function blindSpotsOf(report, opts = {}) {
  const out = [];
  const r = report ?? {};
  const h = r.health ?? {};
  const fileLabel = (i) => `file ${Number.isInteger(i) ? i + 1 : '?'}`;

  if (r.ok === false) {
    out.push(spot(`RUN_HELD:${r.error ?? 'UNKNOWN'}`, 'high', 'The whole audit was held: nothing was checked.', r.message ?? r.error ?? 'The run was refused.', unlockForError(r.error, r)));
  }
  for (const e of h.rejected ?? []) {
    const code = String(e?.error ?? e?.code ?? 'FILE_REFUSED');
    out.push(spot(`FILE_REFUSED:${code}:${fileLabel(e?.file)}`, 'high', `${fileLabel(e?.file)} was refused and none of its rows were checked.`, e?.message ?? code, unlockForError(code, e ?? {})));
  }
  for (const n of h.rulesNotRun ?? []) {
    const rules = (n?.rules ?? []).join('+') || 'unknown';
    const names = (n?.rules ?? []).map((x) => RULE_LABELS[x] ?? 'a check').join(', ') || 'a check';
    out.push(spot(`RULE_NOT_RUN:${rules}`, 'medium', `${(n?.rules ?? []).length > 1 ? 'Checks' : 'Check'} not run: ${names}.`, n?.reason ?? 'No reason was given.', unlockFor(n)));
  }
  // The SKU of a held rule prints only when it is a plain token; anything else is "SKU N" by position. The code never carries the SKU: it carries the position.
  // A file with one row per SKU holds a rule for each SKU: the first MD_HELD_PER_RULE per rule are listed, the rest are one line with the exact count.
  for (const [rule, items] of groupUnchecked(r)) {
    for (const { u, index: ui } of items.slice(0, MD_HELD_PER_RULE)) {
      const sref = `SKU ${ui + 1}`;
      const shown = u?.sku ? tok(String(u.sku), sref) : null;
      out.push(spot(`HELD:${u?.rule ?? '?'}${u?.sku ? ':' + (ui + 1) : ''}`, 'medium', `${u?.rule ?? 'A rule'} was held${shown ? ` for ${shown === sref ? sref : `SKU ${shown}`}` : ''}.`, u?.reason ?? 'No reason was given.', unlockFor(u)));
    }
    const more = items.length - MD_HELD_PER_RULE;
    if (more > 0) out.push(spot(`HELD_MORE:${rule}`, 'medium', `${rule} was held for ${more} more ${nounFor(more, 'SKU')}, not listed here.`, `The first ${MD_HELD_PER_RULE} are listed above. All ${items.length} are counted by reason in report.json (uncheckedSummary), and the first entries are kept there in full.`, unlockFor(items[0].u)));
  }
  (h.files ?? []).forEach((f, i) => {
    const label = fileLabel(f?.file ?? i);
    const s = f?.skipped ?? {};
    const parts = [['badAmount', 'row with an amount that could not be read', 'rows with an amount that could not be read'], ['badDate', 'row with a date that could not be read', 'rows with a date that could not be read'], ['ambiguousDate', 'row with a date that could be read two ways', 'rows with a date that could be read two ways'], ['shortLine', 'line with too few cells', 'lines with too few cells'], ['longLine', 'line with too many cells (shifted columns)', 'lines with too many cells (shifted columns)']].filter(([k]) => s[k] > 0);
    const skipOne = parts.length === 1 && s[parts[0][0]] === 1; // one item in one group reads "was"; every other case is plural by construction
    if (parts.length) out.push(spot(`ROWS_SKIPPED:${label}`, 'high', `${label}: ${parts.map(([k, one, many]) => `${s[k]} ${s[k] === 1 ? one : many}`).join(', ')} ${skipOne ? 'was' : 'were'} skipped and ${skipOne ? 'is' : 'are'} not in any total.`, 'A row the reader cannot interpret is left out rather than guessed.', 'Check those lines in the original file, or download the report again.'));
    if (f?.truncated) out.push(spot(`ROWS_TRUNCATED:${label}`, 'high', `${label} was cut off at the row limit: rows after it were not checked.`, 'The file is longer than the audit reads.', 'Split the period into smaller settlement reports.'));
    if (f?.collapsedDuplicates > 0) out.push(spot(`ROWS_COLLAPSED:${label}`, 'low', `${label}: ${f.collapsedDuplicates} repeated ${nounFor(f.collapsedDuplicates, 'row')} ${f.collapsedDuplicates === 1 ? 'was' : 'were'} collapsed.`, 'Identical repeated settlement rows can come from a file uploaded twice.', 'Check that the file was not uploaded twice.'));
    (f?.reconcile ?? []).forEach((rec, ri) => {
      const sref = `settlement ${ri + 1}`; const sid = tok(rec?.settlementId == null ? null : String(rec.settlementId), sref);
      // A set a person confirmed is not a blind spot: nothing is missing from it any more, so it is left out here rather than
      // described as unverified. The confirmation itself is named on the settlement card (report/settlement-check.js).
      // Every state is read from the one map (report/reconcile-status.js): it decides whether the state is silent here and
      // which sentence it gets, so a state this file does not name can never inherit a sentence about a missing summary row.
      const st = rec?.status ? reconcileStatusOf(rec.status) : null;
      if (st && !st.silent) {
        const why = typeof st.blindWhy === 'function' ? st.blindWhy({ rec }) : st.blindWhy;
        out.push(spot('FILE_RECONCILE', st.severity, `${label}: ${sid === sref ? sref : `settlement ${sid}`} ${st.blindWhat}.`, why, st.remedy, `${label}, ${sref}`));
      }
    });
  });
  const cov = h.coverage ?? {};
  if (cov.settlementSkusMissingFromPreview > 0) out.push(spot('SKUS_NOT_IN_PREVIEW', 'low', `${cov.settlementSkusMissingFromPreview} ${nounFor(cov.settlementSkusMissingFromPreview, 'SKU')} in the settlement ${cov.settlementSkusMissingFromPreview === 1 ? 'is' : 'are'} not in the Fee Preview file.`, 'Fee Preview comparisons need the SKU in both files.', 'Upload a Fee Preview file that lists every SKU.'));
  // The fee-name list is this tool's own and is not complete. That is true of every run, so it is stated on every run that names a dictionary, and it is keyed on the dictionary field being present, never on any wording in it.
  if (typeof h.dictionary === 'string' && h.dictionary) out.push(spot('FEE_NAMES_UNOFFICIAL', 'low', 'Fee type names are matched against this tool\'s own list.', 'The list is ours and it is not complete. A fee type outside it is shown as unclassified, not judged.', 'Nothing a seller can load; the list is reviewed with each release.'));
  (h.blindSpots ?? []).forEach((b, bi) => {
    if (typeof b === 'string') out.push(spot('ENGINE_BLIND_SPOT', 'medium', b, 'The audit reported this as something it cannot see.', 'Fix the cause named above and run the audit again.', `blind spot ${bi + 1}`));
    else out.push(spot(tok(typeof b?.code === 'string' ? b.code : null, 'ENGINE_BLIND_SPOT'), ['high', 'medium', 'low'].includes(b?.severity) ? b.severity : 'medium', b?.what ?? '', b?.why ?? '', b?.whatWouldUnlockIt ?? 'Fix the cause named above and run the audit again.', `blind spot ${bi + 1}`));
  });
  (h.notes ?? []).forEach((n, ni) => out.push(spot('ENGINE_NOTE', 'low', n, 'The audit recorded this note while reading the files.', 'Read the note; no input is known to change it.', `note ${ni + 1}`)));
  const dq = [...new Set([...(r.dataQuality ?? []), ...(h.dataQuality ?? [])].map(String))];
  for (const d of dq) out.push(spot(`DATA_QUALITY:${clean(d, 60)}`, 'medium', d, 'The audit found a data problem that limits what it can say.', 'Check the file named in the note and download it again if it looks wrong.'));
  // Red team pass 2, BREAK 2. A settlement carried by more than one file, where every file states the whole total and nothing in them says they
  // are all of it, is not a file with a missing summary row and not an unreliable audit. Every sentence here is chosen on the record's own status,
  // never on prose: a set that is held for completeness gets the part-and-set wording and the remedy that can actually help.
  const splitHeld = (Array.isArray(r.health?.files) ? r.health.files : []).some((f) => (Array.isArray(f?.reconcile) ? f.reconcile : []).some((x) => x?.status === 'split_unverified'));
  if (r.ok !== false && r.reliable === false) {
    if (splitHeld) out.push(spot('REPORT_NOT_RELIABLE', 'high', 'A settlement is carried by more than one file, and its own lines do not equal the total it states when each file is read alone.', 'Each file is a part of a set, and nothing in the files says the parts are all of it, so a figure from them cannot be called complete.', 'Bring the rest of the settlement, or confirm that these files are all of it.'));
    else out.push(spot('REPORT_NOT_RELIABLE', 'high', 'The audit as a whole is marked not reliable.', 'A file did not add up to its own total.', 'Download the settlement reports again.'));
  }
  if (r.ok !== false && r.completenessChecked === false) {
    if (splitHeld) out.push(spot('COMPLETENESS_NOT_CHECKED', 'high', 'Whether any rows are missing was not checked.', 'A settlement is carried by more than one file, and nothing in the files says they are all of it.', 'Bring the rest of the settlement, or confirm that these files are all of it.'));
    else out.push(spot('COMPLETENESS_NOT_CHECKED', 'high', 'Whether any rows are missing was not checked.', 'No file had a readable summary row to check against.', 'Download the settlement reports again with their summary rows.'));
  }

  const findings = Array.isArray(r.findings) ? r.findings : [];
  const heldOut = findings.filter((f) => f?.unreliable || f?.unverified);
  if (heldOut.length) {
    const anySplit = heldOut.some((f) => f?.splitHeld);
    out.push(spot('FINDINGS_HELD_OUT_OF_TOTALS', 'high', `${heldOut.length} ${nounFor(heldOut.length, 'finding')} ${heldOut.length === 1 ? 'is' : 'are'} held out of every total: ${heldOut.map((f) => idToken(f.id, findings.indexOf(f) + 1)).slice(0, 5).join(', ')}${heldOut.length > 5 ? ', ...' : ''}.`,
      anySplit ? 'A settlement behind them is carried by more than one file, and nothing in the files says they are all of it.' : 'Their files do not add up or could not be checked for completeness.',
      anySplit ? 'Bring the rest of the settlement, or confirm that these files are all of it.' : 'Download the settlement reports again with their summary rows.'));
  }
  const noSku = findings.filter((f) => f?.rule === 'D7').map((f) => (Number.isInteger(f.linesWithoutOrderOrSku) && f.linesWithoutOrderOrSku > 0 ? f.linesWithoutOrderOrSku : 0)).reduce((a, b) => a + b, 0);
  if (noSku > 0) out.push(spot('ROWS_WITHOUT_SKU', 'low', `${noSku} ${nounFor(noSku, 'row')} ${noSku === 1 ? 'has' : 'have'} no order and no SKU and cannot be tied to a product.`, 'Without an order or SKU a line cannot be compared with anything.', 'Nothing to load. The files do not say what the line is for.'));

  // Claim steps: a marketplace the research does not cover, and windows the sources disagree about.
  const noClaim = new Map(); const conflicts = new Map(); const euGaps = new Map();
  for (const f of findings) {
    // A finding with no money figure has no claim to take steps for: it never gets a claim-steps hold.
    if (typeof f?.money !== 'number') continue;
    if (f?.claimable === false && !['D1', 'D3', 'D4', 'D5', 'D6', 'D9', 'D8', 'D2', 'D7'].includes(f?.rule)) continue;
    const c = claimChecklist(f, { marketplace: opts.marketplace, checklists: opts.checklists });
    if (!c.loaded) {
      const k = `${f?.marketplace ?? 'unknown'}|${c.windowOnly ? 'window' : 'none'}`;
      if (!noClaim.has(k)) noClaim.set(k, { market: f?.marketplace ?? null, note: c.note, rules: new Set() });
      noClaim.get(k).rules.add(f?.rule);
      const w = c.windowOnly;
      if (w) {
        const hasDocs = !!w.hasDocuments;
        const mk = tok(String(w.market ?? f?.marketplace ?? ''), 'this-marketplace');
        if (!hasDocs && !euGaps.has(`${mk}|nodocs`)) euGaps.set(`${mk}|nodocs`, spot(`EU_NO_PUBLISHED_DOCUMENT_LIST:${mk}`, 'medium', `No published document list was found for some claim types on Amazon.${mk.toLowerCase()} (checks: ${[...noClaim.get(k).rules].sort().map((x) => RULE_LABELS[x] ?? 'a check').join(', ')}). The report shows the route as a case in Seller Central and never another store's list.`, 'The research found no Amazon page or forum post with a document list for this store and claim type.', 'Check in Seller Central which documents the case needs, or wait for a published list.'));
        const spread = new Set((w.windows ?? []).map((x) => `${x.maxDays}|${x.maxMonths}`));
        if (spread.size > 1 && !euGaps.has(`${mk}|${[...spread].sort().join(',')}`)) euGaps.set(`${mk}|${[...spread].sort().join(',')}`, spot(`CLAIM_WINDOW_UNVERIFIED:${mk}:${f?.rule}`, 'medium', `The sources found for Amazon.${mk.toLowerCase()} give different claim windows for ${ruleWords(f?.rule ?? null)}. Every candidate is shown with its source and no deadline is chosen.`, 'The windows come from forum posts that disagree.', 'Confirm the window in Seller Central.'));
      }
    } else if (!windowSettled(c) && !conflicts.has(c.id)) conflicts.set(c.id, c);
  }
  [...noClaim.values()].forEach((v, vi) => { const isTok = !!v.market && TOKEN.test(String(v.market)); const mkTok = v.market ? tok(String(v.market), `marketplace ${vi + 1}`) : null; out.push(spot('CLAIM_STEPS_NOT_RESEARCHED', 'medium', `Claim steps are not researched for ${v.market ? (isTok ? `marketplace ${mkTok}` : mkTok) : 'a marketplace this audit could not identify'}${v.rules.size ? ` (checks: ${[...v.rules].sort().map((x) => RULE_LABELS[x] ?? 'a check').join(', ')})` : ''}: no document list is shown.`, v.note, 'Read the claim form for your marketplace in Seller Central before sending.', mkTok ?? 'marketplace not identified')); });
  for (const g of euGaps.values()) out.push(g);
  for (const c of conflicts.values()) out.push(spot(`CLAIM_WINDOW_UNVERIFIED:${c.id}`, 'medium', { conflict: `The claim window for "${c.title}" is not settled: Amazon sources disagree.`, unassessed: `The claim window for "${c.title}" has not been assessed, so no deadline is stated. That does not mean there is none.`, no_window: `We have no claim window for "${c.title}". That is a gap in what we found, not a statement that none applies.` }[windowStatusOf(c)], windowReasonLine(c) || 'Every statement is shown with its source; none is turned into a deadline.', 'Confirm the window in Seller Central.'));

  const seen = new Set(); const key = (b) => `${b.code}|${b.ref ?? ''}`;
  return out
    .filter((b) => (seen.has(key(b)) ? false : (seen.add(key(b)), true)))
    .sort((a, b) => (SEV_ORDER[a.severity] - SEV_ORDER[b.severity]) || (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
}

/** Plain sentences for report.md, one bullet per gap. */
export function blindSpotLines(spots) {
  return (spots ?? []).map((b) => `- (${b.severity}) ${b.what} Why: ${b.why} What would unlock it: ${b.whatWouldUnlockIt}`);
}
