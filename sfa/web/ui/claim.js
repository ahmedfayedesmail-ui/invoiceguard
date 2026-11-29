// Submission checklist, submit badge, blocked-money lines and "what this audit did not check".
// Everything here is read from the report and from src/report. This file adds no money and decides no status.
import { el } from './dom.js';
import { clean } from '../../src/report/text.js';
import { submissionChecklist, STATUS } from '../../src/report/submission.js';
import { submitStateOf, submitBlockersOf, claimStateOf } from '../../src/report/state.js';
import { formatMinor } from '../../src/report/money.js';

const BLOCKER_SENTENCE = { // plain next step per blocker code; unknown codes fall back to the engine's own text
  HELD_CLAIM_ID_MISSING: 'Get the Transaction Item ID for this order. Your settlement file does not contain it. The case text says where to find it.',
  HELD_CLAIM_ATTACH: 'Attach the items listed under "You must get this" below. Only you can supply them.',
  NOT_CLAIMABLE: 'This is not a claimable amount, so there is nothing to submit yet. Read the reason shown on this card.',
};
export const blockerSentence = (b) => BLOCKER_SENTENCE[b.code] ?? (clean(b.text, 300) || 'Something must be added before this case can be submitted. Open the checklist below.');

/** The second axis. Never the same badge as the arithmetic state. */
export function submitBadge(f) {
  const s = submitStateOf(f);
  if (s === 'blocked') return el('span', { class: 'badge b-bad' }, '⛔ Cannot be submitted yet');
  if (s === 'ready') return el('span', { class: 'badge b-ok' }, '✓ Nothing blocks submitting');
  return el('span', { class: 'badge b-rev' }, '? Submit-readiness not stated');
}
export function blockerList(f) {
  const bl = submitBlockersOf(f); if (submitStateOf(f) !== 'blocked' || !bl.length) return null;
  return el('div', { class: 'blockers', role: 'group', 'aria-label': 'What blocks submitting' }, el('p', {}, el('b', {}, 'Cannot be submitted until you do this:')), el('ul', {}, bl.map((b) => el('li', {}, blockerSentence(b)))),
    el('p', { class: 'small mut' }, 'The amount above is still the arithmetic on your rows. Being blocked does not change it, and it does not mean it is ready to claim.'));
}

const ST = {
  [STATUS.PRESENT]: { cls: 'cl-present', mark: '✓', head: 'Already in your evidence file' },
  [STATUS.MISSING]: { cls: 'cl-missing', mark: '✗', head: 'You must get this' },
  [STATUS.ACTION_REQUIRED]: { cls: 'cl-action', mark: '→', head: 'You must do this' },
};
/** Amazon's published asks for one finding. Missing first, then actions, then what is already covered, then what only Amazon can supply. */
export function checklistEl(f, rank, book) {
  let sub; try { sub = submissionChecklist(f, { rank, book }); } catch { return el('p', { class: 'small err' }, 'The submission checklist could not be built for this finding. Read Amazon\'s claim form before sending.'); }
  if (!sub.loaded) return el('div', { class: 'checklist' }, el('h4', {}, 'What Amazon asks for'), el('p', { class: 'small' }, clean(sub.note, 500)));
  const by = (s) => sub.requirements.filter((r) => r.status === s);
  const group = (s) => { const L = by(s); if (!L.length) return null; return el('section', { class: 'cl-group ' + ST[s].cls }, el('h5', {}, `${ST[s].mark} ${ST[s].head} (${L.length})`),
    el('ul', {}, L.map((r) => el('li', {}, el('p', { class: 'req' }, el('span', { class: 'vh' }, ST[s].head + ': '), clean(r.requirement, 400)), s === STATUS.PRESENT ? el('p', { class: 'small mut' }, clean(r.detail, 300) + (r.evidence ? ` (${r.evidence})` : '')) : el('p', { class: 'small' }, el('b', {}, 'What to do: '), clean(r.action, 400)), r.source ? el('p', { class: 'small mut' }, 'Amazon source: ', clean(r.source, 200)) : null)))); };
  return el('div', { class: 'checklist' }, el('h4', {}, 'What Amazon asks for, and what you still need'),
    el('p', { class: 'small' }, `${clean(sub.claimType, 120)}. ${sub.requirements.length} published item(s): ${sub.counts.missing} to get, ${sub.counts.action_required} to do, ${sub.counts.present} already covered.`),
    group(STATUS.MISSING), group(STATUS.ACTION_REQUIRED), group(STATUS.PRESENT),
    sub.amazonDecides?.length ? el('section', { class: 'cl-group cl-amazon' }, el('h5', {}, '☎ Only Amazon can supply this (' + sub.amazonDecides.length + ')'), el('p', { class: 'small' }, 'No file of yours can contain these. Ask Seller Support to read its own record.'), el('ul', {}, sub.amazonDecides.map((d) => el('li', {}, clean(d.text, 300))))) : null,
    el('p', { class: 'small mut' }, 'This lists what Amazon\'s published requirements ask for. It does not say the claim will be accepted.'));
}

/** One line per currency, the blocked part named. Reads the engine's ready and blocked cells, never adds. */
export function claimableLines(totals, findings = []) {
  const out = [];
  for (const [cur, b] of Object.entries(totals?.byCurrency ?? {})) {
    const c = b.claimable; if (!c || !c.count) continue;
    const money = (x) => formatMinor(x.minor, cur) + ' ' + cur;
    const unstated = findings.some((f) => String(f.currency ?? '').toUpperCase() === cur && claimStateOf(f) === 'claimable' && submitStateOf(f) == null);
    if (!c.blocked || unstated) { out.push(`${cur}: claimable ${money(c)}. Whether the cases can be submitted is not stated, so do not read this as ready to claim.`); continue; }
    const names = Object.entries(c.blockedBy ?? {}).map(([code, v]) => `${money(v)} (${blockerSentence({ code, text: '' }).replace(/\.$/, '')})`);
    out.push(c.blocked.minor > 0 ? `${cur}: claimable ${money(c)}, of which ${money(c.blocked)} is blocked${names.length ? ': ' + names.join('; ') : ''}. The rest, ${money(c.ready)}, has nothing blocking it.` : `${cur}: claimable ${money(c)}. Nothing is blocked.`);
  }
  return out;
}

/** report.health.blindSpots: code, severity, what, why, whatWouldUnlockIt. A calm list, always next to the findings. */
export function blindSpotsEl(report) {
  const raw = report?.health?.blindSpots ?? report?.blindSpots;
  if (!Array.isArray(raw)) return el('div', { class: 'card', id: 'blind' }, el('h3', {}, 'What this audit did not check'), el('p', { class: 'small' }, 'This engine version does not list its gaps. Assume it checked only what the plan above said would run, and that anything else was not looked at.'));
  const rules = report?.health?.rulesRun, notRun = report?.health?.rulesNotRun;
  const ran = Array.isArray(rules) ? `Checked: ${rules.length} rule(s) ran.` : '';
  const head = `What this audit did not check (${raw.length})`;
  return el('details', { class: 'card', id: 'blind', open: raw.length > 0 }, el('summary', {}, head),
    ran ? el('p', { class: 'small' }, ran + (Array.isArray(notRun) && notRun.length ? ` Not run: ${notRun.length}.` : '')) : null,
    raw.length ? el('ul', { class: 'blind' }, raw.map((b) => el('li', {}, el('p', {}, el('b', {}, clean(b.what ?? b.code, 300))), b.why ? el('p', { class: 'small' }, 'Why: ' + clean(b.why, 400)) : null, b.whatWouldUnlockIt ? el('p', { class: 'small' }, 'What would let it be checked: ' + clean(b.whatWouldUnlockIt, 400)) : null))) : el('p', { class: 'small' }, 'The engine lists no gaps. That is not a promise that everything was checked.'));
}
