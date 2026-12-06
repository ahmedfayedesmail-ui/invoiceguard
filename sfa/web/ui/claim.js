// Submission checklist, submit badge, blocked-money lines and "what this audit did not check".
// Everything here is read from the report and from src/report. This file adds no money and decides no status.
import { blindSpotsOf } from '../../src/report/blindspots.js';
import { plural } from './plural.js';
import { proseToken } from './token.js';
import { el } from './dom.js';
import { clean } from '../../src/report/text.js';
import { submissionChecklist, STATUS } from '../../src/report/submission.js';
import { hasRouteFiles } from '../../src/report/claim-checklist.js';
import { claimStateOf, filingStateOf, filingBlockersOf } from '../../src/report/state.js';
import { SINGLE_LINE_NOT_A_STEP } from '../../src/report/blindspots.js';
// held is what the older tree called blocked. The merged names are the only names read here: no namespace import, no fallback.
const submitStateOf = (f) => { const v = filingStateOf(f); return v === 'held' ? 'blocked' : v === 'ready' ? 'ready' : v == null ? null : 'other'; };
const submitBlockersOf = (f) => filingBlockersOf(f);
import { formatMinor, moneyText as minorText, UNSAFE_TOTAL_TEXT } from '../../src/report/money.js';

/** Cells {money, minor, count} per currency to text. Formats from the integer minor units, never from a float. Currencies are listed apart, never added. */
export const cellsText = (cells) => { const e = Object.entries(cells ?? {}).filter(([, c]) => Number.isSafeInteger(c?.minor) || c?.unsafe === true); return e.length ? e.map(([cur, c]) => (c?.unsafe === true || !Number.isSafeInteger(c?.minor) ? `${UNSAFE_TOTAL_TEXT} ${cur}` : minorText(c.minor, cur))).join(' · ') : null; };

const BLOCKER_SENTENCE = { // plain next step per blocker code; unknown codes fall back to the engine's own text
  HELD_CLAIM_ID_MISSING: 'Get the Transaction Item ID for this order. Your settlement file does not contain it. The case text says where to find it.',
  HELD_CLAIM_ATTACH: 'Attach the items listed under "You must get this" below. Only you can supply them.',
  NOT_CLAIMABLE: 'This is not an amount you can claim, so there is nothing to submit yet. Read the reason shown on this card.',
};
export const blockerSentence = (b) => (Object.hasOwn(BLOCKER_SENTENCE, b.code) ? BLOCKER_SENTENCE[b.code] : null) ?? (clean(b.text, 300) || 'Something must be added before this case can be submitted. Open the checklist below.');

/** The second axis. Never the same badge as the arithmetic state. */
export function submitBadge(f) {
  const s = submitStateOf(f);
  if (s === 'blocked') return el('span', { class: 'badge b-bad' }, '⛔ Cannot be submitted yet');
  if (s === 'ready') return el('span', { class: 'badge b-ok' }, 'Nothing blocks submitting. This is not an approval.');
  return el('span', { class: 'badge b-rev' }, '? Submit-readiness not stated');
}
export function blockerList(f) {
  const bl = submitBlockersOf(f); if (submitStateOf(f) !== 'blocked' || !bl.length) return null;
  return el('div', { class: 'blockers', role: 'group', 'aria-label': 'What blocks submitting' }, el('p', {}, el('b', {}, 'Cannot be submitted until you do this:')), el('ul', {}, bl.map((b) => el('li', {}, blockerSentence(b)))),
    el('p', { class: 'small mut' }, 'The amount above is still the arithmetic on your rows. Being blocked does not change it, and it does not mean it can be claimed.'));
}

const ST = {
  [STATUS.PRESENT]: { cls: 'cl-present', mark: '✓', head: 'Already in your evidence file' },
  [STATUS.MISSING]: { cls: 'cl-missing', mark: '✗', head: 'You must get this' },
  [STATUS.ACTION_REQUIRED]: { cls: 'cl-action', mark: '→', head: 'You must do this' },
};
/** Amazon's published asks for one finding. Missing first, then actions, then what is already covered, then what only Amazon can supply. */
export function checklistEl(f, rank, book) {
  let sub; try { sub = submissionChecklist(f, { rank, book }); } catch { return el('p', { class: 'small err' }, 'The submission checklist could not be built for this finding. Read Amazon\'s claim form before sending.'); }
  // A store with no verified route has no list to show: the Next step sentence already says so, so the section is dropped rather than repeat it.
  if (!sub.loaded && !hasRouteFiles(f)) return null;
  if (!sub.loaded) return el('div', { class: 'checklist' }, el('h4', {}, 'What Amazon asks for'), el('p', { class: 'small' }, clean(sub.note, 500)));
  const by = (s) => sub.requirements.filter((r) => r.status === s);
  const group = (s) => { const L = by(s); if (!L.length) return null; return el('section', { class: 'cl-group ' + ST[s].cls }, el('h5', {}, `${ST[s].mark} ${ST[s].head} (${L.length})`),
    el('ul', {}, L.map((r) => el('li', {}, el('p', { class: 'req' }, el('span', { class: 'vh' }, ST[s].head + ': '), clean(r.requirement, 400)), s === STATUS.PRESENT ? el('p', { class: 'small mut' }, clean(r.detail, 300) + (r.evidence ? ` (${r.evidence})` : '')) : el('p', { class: 'small' }, el('b', {}, 'What to do: '), clean(r.action, 400)), r.source ? el('p', { class: 'small mut' }, 'Amazon source: ', clean(r.source, 200)) : null)))); };
  return el('div', { class: 'checklist' }, el('h4', {}, 'What Amazon asks for, and what you still need'),
    el('p', { class: 'small' }, `${sub.claimType ? clean(sub.claimType, 120) + '. ' : ''}${plural(sub.requirements.length, 'published item')}: ${by(STATUS.MISSING).length} to get, ${by(STATUS.ACTION_REQUIRED).length} to do, ${by(STATUS.PRESENT).length} already covered.`),
    group(STATUS.MISSING), group(STATUS.ACTION_REQUIRED), group(STATUS.PRESENT),
    sub.amazonDecides?.length ? el('section', { class: 'cl-group cl-amazon' }, el('h5', {}, '☎ Only Amazon can supply this (' + sub.amazonDecides.length + ')'), el('p', { class: 'small' }, 'No file of yours can contain these. Ask Seller Support to read its own record.'), el('ul', {}, sub.amazonDecides.map((d) => el('li', {}, clean(d.text, 300))))) : null,
    el('p', { class: 'small mut' }, 'This lists what Amazon\'s published requirements ask for. It does not say the claim will be accepted.'));
}

/** One line per currency: ready and blocked money side by side, never summed. Blockers are named from the findings, with no amounts of their own. */
export function claimableLines(report) {
  const out = [], by = report?.totals?.byCurrency ?? {};
  for (const [cur, b] of Object.entries(by)) {
    const c = b.claimable; if (!c || !(c.ready || c.blocked || c.total)) continue;
    const r = c.ready, k = c.blocked, show = (x) => (x && (x.unsafe === true || !Number.isSafeInteger(x.minor)) ? UNSAFE_TOTAL_TEXT : minorText(x.minor, cur));
    const named = [...new Set((report.findings ?? []).filter((f) => String(f.currency ?? '').toUpperCase() === cur && claimStateOf(f) === 'claimable' && submitStateOf(f) === 'blocked').flatMap((f) => submitBlockersOf(f).map(blockerSentence)))];
    const until = k && k.minor > 0 && named.length ? ', until: ' + named.join(' ') : '';
    const head = c.total && Number.isSafeInteger(c.total.minor) ? `${cur}: ${show(c.total)} is the amount the gate lets you ask Amazon about, of which ${k ? show(k) : 'an unstated part'} is in needs review${until}. ${r ? show(r) : 'An unstated part'} has nothing holding it.` : null; // total is the gate's own cell, never added here
    out.push(head ?? `${cur}: nothing holds ${r ? show(r) : 'a part that was not stated'}. In needs review until something is added: ${k ? show(k) : 'not stated'}${until}${k && k.minor === 0 ? ' (nothing is in needs review)' : ''}. These are two separate figures.`);
  }
  // A currency that has findings but no totals entry means its summary total could not be read. Never shown as 0.00.
  const missing = [...new Set((report?.findings ?? []).map((f) => String(f.currency ?? '').toUpperCase()).filter((c) => c && !Object.hasOwn(by, c)))];
  // The reason comes from the file's own status, never from the absence of a totals entry: a healthy file whose findings carry no money has no total either, and nothing is held. An unknown status counts as a problem (fail closed).
  const fileProblem = !(report?.reliable === true && report?.completenessChecked === true);
  for (const cur of missing) {
    const hasAmount = (report?.findings ?? []).some((f) => String(f.currency ?? '').toUpperCase() === cur && [f.money, f.extraMoney].some((v) => typeof v === 'number' && Number.isFinite(v)));
    const fileOk = report?.partial === false ? ' The file adds up and no file problem is reported.' : ''; // only an explicit false lets us say the file adds up: a missing field fails closed // a partial run skipped rows: never say the file is fine
    out.push(fileProblem
      ? `${cur}: no total is shown, because the total written in the file could not be read. The findings in ${cur} are held. This is not a zero.`
      : hasAmount
        ? `${cur}: no total is shown. Some listed lines in ${cur} carry amounts, shown on their cards, not in any total.${fileOk} This is not a zero.`
        : `${cur}: no money figure is shown, because the findings in ${cur} are listed lines with no amount we can claim.${fileOk} This is not a zero.`);
  }
  return out;
}

/** Item 6: the first useful number, above the group tiles. The money the gate lets the seller ask about in the first
 *  currency that has any, else the count and what is missing. One line, no verdict, nothing added across currencies. */
export function firstNumberText(report, totals, nFiles) {
  const by = totals?.byCurrency ?? {};
  const findings = report?.findings ?? [];
  // Every currency with claimable money, in code order so the line does not depend on the order the file listed them.
  const curs = Object.keys(by).filter((c) => Number.isSafeInteger(by[c]?.claimable?.minor) && by[c].claimable.minor > 0).sort();
  // A total that cannot be held exactly is named, never read as "no amount" (NS, fail closed).
  const unsafeCurs = Object.keys(by).filter((c) => { const cl = by[c]?.claimable; return cl && (cl.unsafe === true || (cl.minor == null && (cl.count ?? 0) > 0)); }).sort();
  const unsafeNote = unsafeCurs.length ? `${unsafeCurs.map((c) => `${c}: ${UNSAFE_TOTAL_TEXT}`).join('; ')}.` : '';
  if (!curs.length && unsafeCurs.length) return `${plural(findings.length, 'finding')} in ${plural(nFiles ?? 0, 'file')}. ${unsafeNote}`;
  if (!curs.length) {
    // Nothing is confirmed yet, but a card may still show an amount that a decision or a missing file gates. Saying only
    // "no amount" beside a card showing 5.60 reads as a contradiction, so the line names which kind of amount it means.
    const gated = Object.keys(by).filter((c) => (Number(by[c]?.needsReview?.minor) || 0) > 0 || (Number(by[c]?.estimate?.minor) || 0) > 0).sort();
    if (gated.length) return `${plural(findings.length, 'finding')} in ${plural(nFiles ?? 0, 'file')}, and no amount is confirmed yet: the amounts on the cards are not money you can point to in your files until the decision or the file each card names is settled.`;
    return `${plural(findings.length, 'finding')} in ${plural(nFiles ?? 0, 'file')}, and no amount you can point to in your files yet: each one says what is missing.`;
  }
  const amounts = curs.map((c) => minorText(by[c].claimable.minor, c)).join(' and ');
  const count = curs.reduce((n, c) => n + Number(by[c].claimable.count ?? 0), 0);
  const sep = curs.length > 1 ? ' These are separate currencies and are not added together.' : '';
  // The caveat names the actual cause, read from the gate's own filing cells. With no filing cells the figure is listed as "no claim route stated" (fail closed, as summary.js does).
  const sum = (k) => curs.reduce((n, c) => { const cell = by[c].filing?.[k] ?? (k === 'noRoute' && !by[c].filing ? by[c].claimable : null); return n + (cell?.unsafe === true ? 1 : Number(cell?.minor ?? 0)); }, 0); // NS: an unavailable (unsafe) part counts as present, never as 0, so its caveat is kept
  const why = [sum('noRoute') > 0 && 'no claim route stated here', sum('held') > 0 && 'some in needs review', sum('pastWindow') > 0 && 'some past the window'].filter(Boolean);
  const held = why.length ? ` (${why.join('; ')}, see below)` : '';
  if (report?.partial !== false) return `Part of your file could not be read, so this is not a full count. In what was read: ${amounts}${held} in your own files (${plural(count, 'finding')}).${sep}${unsafeNote ? ' ' + unsafeNote : ''}`;
  return `You can point to ${amounts}${held} in your own files (${plural(count, 'finding')}).${sep}${unsafeNote ? ' ' + unsafeNote : ''}`;
}
export function firstNumberEl(report, totals, nFiles) {
  return el('p', { id: 'first-number', class: 'first-number' }, firstNumberText(report, totals, nFiles));
}

/** The scope of a run with no findings: what ran and what was not and cannot be checked. Fixed limits are written plainly; nothing here is a verdict. */
export function cleanScopeEl(report, nFiles) {
  const rules = report?.health?.rulesRun, notRun = report?.health?.rulesNotRun;
  const ran = Array.isArray(rules) ? `Checked: ${plural(rules.length, 'rule')} ran on ${plural(nFiles ?? 0, 'file')} (${rules.map((r) => clean(r, 12)).join(', ')}).` : 'Checked: this engine version does not list which rules ran.';
  const skipped = Array.isArray(notRun) && notRun.length ? ` ${plural(notRun.length, 'rule')} did not run because something it needs was not loaded (listed below under what could not be checked).` : '';
  return el('div', { id: 'clean-scope', class: 'small' },
    el('p', {}, ran + skipped),
    el('p', {}, 'Not checked: whether the fees match Amazon\'s published rates (this tool has no verified rate source), anything in a report you did not load, and charges that never appeared as rows in these files. ' + SINGLE_LINE_NOT_A_STEP),
    el('p', {}, 'This describes the checks above. It is not a verdict on the fees.'));
}

/**
 * The gap list the page renders, and the one the heading counts. The export's own list (blindSpotsOf, in report.blindSpots) is the
 * complete one: it holds every rule that did not run, every held SKU, every skipped row and every claim step not researched.
 * report.health.blindSpots is the engine's shorter list of plain sentences and must never replace it, or the heading says (0)
 * beside a summary that says three rules did not run. A plain-sentence list is still shown when it is all there is.
 */
export function blindSpotList(report) {
  const structured = Array.isArray(report?.blindSpots) && report.blindSpots.some((b) => b && typeof b === 'object') ? report.blindSpots : null;
  if (structured) return structured;
  // The page reads the export view, which does not carry the list (report.json adds it). Build it here from the same function report.json
  // and report.md use, so a run with findings never falls through to "this engine version does not list its gaps".
  let built = null; try { built = report && typeof report === 'object' ? blindSpotsOf(report) : null; } catch { built = null; }
  if (Array.isArray(built) && built.length) return built;
  const strings = Array.isArray(report?.health?.blindSpots) ? report.health.blindSpots : Array.isArray(report?.blindSpots) && report.blindSpots.every((b) => typeof b === 'string') ? report.blindSpots : null;
  return strings && strings.length ? strings.map((what) => ({ code: 'ENGINE_NOTE', what })) : null;
}

/** The gap list: code, severity, what, why, whatWouldUnlockIt. A calm list, always next to the findings. */
export function blindSpotsEl(report) {
  const raw = blindSpotList(report);
  if (!Array.isArray(raw)) return el('div', { class: 'card', id: 'blind' }, el('h3', {}, 'What this audit did not check'), el('p', { class: 'small' }, 'This engine version does not list its gaps. Assume it checked only what the plan above said would run, and that anything else was not looked at.'));
  const rules = report?.health?.rulesRun, notRun = report?.health?.rulesNotRun;
  const ran = Array.isArray(rules) ? `Checked: ${plural(rules.length, 'rule')} ran.` : '';
  const head = `What this audit did not check (${raw.length})`;
  return el('details', { class: 'card', id: 'blind', open: raw.length > 0 }, el('summary', {}, head),
    ran ? el('p', { class: 'small' }, ran + (Array.isArray(notRun) && notRun.length ? ` Not run: ${notRun.length}.` : '')) : null,
    el('p', { class: 'small', id: 'blind-single-line' }, SINGLE_LINE_NOT_A_STEP),
    raw.length ? el('ul', { class: 'blind' }, raw.map((b) => el('li', {}, el('p', {}, el('b', {}, clean(b.what ?? b.code, 300))), b.why ? el('p', { class: 'small' }, 'Why: ' + clean(b.why, 400)) : null, b.whatWouldUnlockIt ? el('p', { class: 'small' }, 'What would let it be checked: ' + clean(b.whatWouldUnlockIt, 400)) : null))) : el('p', { class: 'small' }, 'The engine lists no gaps. That is not a promise that everything was checked.'));
}

/** Data-quality signals, three states. `problems`: something was reported. `clean`: the engine said dataQuality is empty. `unsaid`: the engine did not say (never read as clean).
 *  health.rejected[] is {file (0-based), error, message}; a rejected file can sit next to a successful audit of the others. */
export function dataQualityView(report, names = [], localWarnings = []) {
  const label = (f) => (Number.isInteger(f) ? clean(names[f] ?? 'file ' + (f + 1), 80) : 'A file');
  const health = Array.isArray(report?.health?.rejected) ? report.health.rejected : [];
  const notRead = Array.isArray(report?.filesNotRead) ? report.filesNotRead : [];
  const rejected = [...health, ...notRead.filter((n) => !health.some((h) => h?.file === n?.file)).map((n) => ({ file: n.file, error: n.error, message: typeof n.error === 'string' ? n.error : '' }))];
  const runNotes = {}; for (const r of rejected) if (Number.isInteger(r?.file)) runNotes[r.file] = `could not be read. See file ${r.file + 1}.`;
  const rej = rejected.map((r) => (Number.isInteger(r?.file) ? `${label(r.file)} could not be read. See file ${r.file + 1}.` : 'A file could not be read.'));
  // encodings: one per audited file. null encoding/guessed means "we do not know how it was read", never "fine". Only a guessed encoding is reported.
  const encs = Array.isArray(report?.encodings) ? report.encodings : [];
  const guessed = [];
  for (const e of encs) { if (e && e.guessed === true && typeof e.encoding === 'string') { const m = `${label(e.file)} was read as ${proseToken(e.encoding, 'encoding', 0)} (detected from the bytes, not stated by the file). The file was read, but check that the SKUs and descriptions look right.`; guessed.push(m); if (Number.isInteger(e.file)) runNotes[e.file] = [runNotes[e.file], m].filter(Boolean).join(' '); }
    if ((e?.issues ?? []).some((i) => i?.message && i.code !== 'BOM_STRIPPED') && Number.isInteger(e.file)) guessed.push(`${label(e.file)} could not be read cleanly. See file ${e.file + 1}.`); }
  const dq = Array.isArray(report?.dataQuality) ? report.dataQuality : [];
  // A local warning that states a fact the engine's own notes already state (a settlement that does not add up, a missing summary row) is the same fact: say it once, in the engine's words.
  const sameFact = (w) => [/(does|do) not add up/i, /no summary row/i].some((re) => re.test(w) && dq.some((d) => re.test(d)));
  // Two engine notes are plain facts about a normal file (a byte order mark was removed, the encoding the file itself declared). They are listed quietly, not in the red box. The engine's words are printed as they are.
  // The last INFO pattern is a limit of our list, not a problem with the file: quiet, never the red box (UX-11).
  const INFO = [/byte order mark was removed\.?$/i, /^file \d+ was read as [\w-]+\.?$/i, /not seen in other sellers' reports.*limit of our list, not a finding about the lines\.$/i]; const isInfo = (d) => typeof d === 'string' && INFO.some((re) => re.test(d.trim()));
  const info = dq.filter(isInfo);
  const notes = [...rej, ...guessed, ...dq.filter((d) => !isInfo(d)), ...localWarnings.filter((w) => !dq.includes(w) && !sameFact(w))];
  const state = notes.length ? 'problems' : report?.dataQuality === undefined ? 'unsaid' : 'clean';
  const partial = report?.partial === true || rejected.length > 0;
  const encodingUnknown = encs.some((e) => e && (e.encoding == null || e.guessed == null));
  return { state, notes, info, runNotes, encodingUnknown, partial, partialWithFindings: partial && (report?.findings?.length ?? 0) > 0 };
}

/** ingestSummary: [{file, items:[{code, count, text, severity}]}], the parser's own sentences. Shown word for word, never reworded. Absent means the engine did not say. */
export function ingestEl(report, names = []) {
  const sum = report?.ingestSummary; if (!Array.isArray(sum)) return null;
  const files = sum.filter((f) => Array.isArray(f?.items) && f.items.length);
  const total = files.reduce((n, f) => n + f.items.length, 0);
  return el('details', { class: 'card', id: 'ingest' }, el('summary', {}, `How each file was read (${total} note${total === 1 ? '' : 's'})`),
    total ? files.map((f) => el('section', {}, el('h4', {}, Number.isInteger(f.file) ? clean(names[f.file] ?? 'file ' + (f.file + 1), 80) : 'A file'), el('ul', { class: 'small' }, f.items.map((i) => el('li', { 'data-code': clean(i.code, 60) }, el('span', { class: 'vh' }, (i.severity ? clean(i.severity, 20) + ': ' : '')), String(i.text ?? ''))))))
      : el('p', { class: 'small' }, 'The reader had nothing to report about how the files were read.'));
}
