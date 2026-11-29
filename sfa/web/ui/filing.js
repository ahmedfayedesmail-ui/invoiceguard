// The one place that reads D's filing block (TOTALS-CONTRACT.md) and turns it into the summary and the per-finding state.
// byCurrency[cur].filing = { ready, held, noRoute, pastWindow, heldBy, readyDeadlineUnconfirmed }, each part {money, minor, count}.
// Rule: an absent block renders nothing at all. A part with count 0 inside a present block is a real zero and prints. This file adds no money.
// A rename on D's side is an edit to PARTS or FIELD below, not a rewrite of the page.
import { el } from './dom.js';
import { clean } from '../../src/report/text.js';
import { moneyText } from '../../src/report/money.js';
import * as R from '../../src/report/index.js';
import { blockerSentence } from './claim.js';
import { plural } from './plural.js';

// The four words a seller sees. The word "ready" is not one of them. They describe what happened to the money; they are not grades.
export const PARTS = [
  { key: 'ready', label: 'Has a stated claim route', cls: 't-confirmed', meaning: 'Your file shows an amount you can ask Amazon about. Amazon decides.' },
  { key: 'held', label: 'Held', cls: 't-blockedc', meaning: 'We can route it, but the claim needs something your file does not carry. Fetch that first. Each finding says what.' },
  { key: 'noRoute', label: 'No route found', cls: 't-needs_review', meaning: 'The money looks wrong but we could not find a documented claim route for this rule and store. You can still ask Amazon. We cannot tell you the route.' },
  { key: 'pastWindow', label: 'Past your window', cls: 't-held', meaning: 'An amount in your file, but the claim window you entered has passed.' },
];
export const STATE_LABEL = { ready: 'Has a stated claim route', held: 'Held', no_route_stated: 'No route found', past_window: 'Past your window' };
const FIELD = { block: 'filing', deadlineCount: 'readyDeadlineUnconfirmed' };
const isCell = (c) => Number.isSafeInteger(c?.minor);

/** { CUR: filing } for each currency whose block is present, or null when none can be derived. */
export function filingOf(report) {
  const by = report?.totals?.byCurrency; if (!by || typeof by !== 'object') return null;
  const out = {}; for (const [cur, b] of Object.entries(by)) if (b && typeof b[FIELD.block] === 'object' && b[FIELD.block] !== null) out[cur] = b[FIELD.block];
  return Object.keys(out).length ? out : null;
}
const cellText = (c, cur) => (isCell(c) ? moneyText(c.minor, cur) : null);

/** Money per currency stays apart, joined with a middle dot. Counts are findings, so they may be added. */
export function partFigure(fil, key) {
  const money = [], counts = []; let missing = false;
  for (const [cur, f] of Object.entries(fil)) { const c = f?.[key]; if (!isCell(c)) { missing = true; continue; } money.push(moneyText(c.minor, cur)); if (Number.isSafeInteger(c.count)) counts.push(c.count); }
  return { money: money.length ? money.join(' · ') : null, count: counts.length ? counts.reduce((a, b) => a + b, 0) : null, missing };
}

export function summaryEl(report) {
  const fil = filingOf(report); if (!fil) return null;
  const tiles = PARTS.map((p) => { const g = partFigure(fil, p.key); const big = g.count === 0 ? 'None' : g.money ? (p.key === 'ready' ? g.money + ' you can ask Amazon about' : g.money) : 'not stated';
    return el('div', { class: 'tile ' + p.cls, role: 'group', 'aria-label': p.label }, el('div', { class: 'n' }, p.label), el('div', { class: 'big' }, big + (g.money && g.missing ? ' (some currencies not stated)' : '')),
      el('p', {}, (g.count === null ? '' : g.count === 0 ? 'No findings. ' : plural(g.count, 'finding') + '. ') + p.meaning)); });
  const unconf = Object.values(fil).reduce((n, f) => n + (Number.isSafeInteger(f?.[FIELD.deadlineCount]) ? f[FIELD.deadlineCount] : 0), 0);
  const lines = [];
  if (unconf > 0 && typeof R.READY_NO_DEADLINE === 'string') lines.push(R.READY_NO_DEADLINE); // D's sentence, verbatim
  return el('div', { class: 'card', id: 'summary' }, el('h3', {}, 'In short'), el('div', { class: 'tiles', id: 'filing-tiles' }, tiles),
    lines.length ? el('ul', { class: 'small', id: 'deadline-lines' }, lines.map((x) => el('li', {}, x))) : null,
    el('p', { class: 'small mut' }, 'These four are the same money, grouped by what you can do about it. Nothing is counted twice. None of it means Amazon owes you money.'));
}

/** Per-finding state badge, or null when the engine did not give filingState (then the page falls back to the older badge). */
export function filingBadge(f, routeLoaded) {
  const s = f?.filingState; if (typeof s !== 'string') return null;
  // One field (filingState) decides the label, and the route paragraph under it must agree. When they cannot, say so instead of printing a route label.
  if ((s === 'ready' || s === 'held') && routeLoaded === false) return el('span', { class: 'badge b-warn', 'data-filing': s }, 'Route not confirmed on this page');
  if (s === 'no_route_stated' && routeLoaded === true) return el('span', { class: 'badge b-warn', 'data-filing': s }, 'Route status unclear on this page');
  if (STATE_LABEL[s]) return el('span', { class: 'badge ' + (s === 'ready' ? 'b-ok' : s === 'past_window' ? 'b-bad' : 'b-rev'), 'data-filing': s }, STATE_LABEL[s]);
  return null; // not_claimable and unknown values keep the existing claim-state badge
}
export function filingBlockersEl(f) {
  if (f?.filingState !== 'held' || !Array.isArray(f.filingBlockers) || !f.filingBlockers.length) return null;
  return el('div', { class: 'blockers', role: 'group', 'aria-label': 'Why this is held' }, el('p', {}, el('b', {}, 'Held until you do this:')),
    el('ul', {}, f.filingBlockers.map((b) => el('li', {}, typeof b === 'string' ? clean(b, 300) : blockerSentence(b ?? {})))));
}
export const filingActive = (report) => filingOf(report) !== null;
