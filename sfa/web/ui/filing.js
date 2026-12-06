// The one place that reads D's filing block (TOTALS-CONTRACT.md) and turns it into the summary and the per-finding state.
// byCurrency[cur].filing = { ready, held, noRoute, pastWindow, heldBy, readyDeadlineUnconfirmed }, each part {money, minor, count}.
// Rule: an absent block renders nothing at all. A part with count 0 inside a present block is a real zero and prints. This file adds no money.
// A rename on D's side is an edit to PARTS or FIELD below, not a rewrite of the page.
import { TIERS } from './model.js';
import { el } from './dom.js';
import { clean } from '../../src/report/text.js';
import { moneyText, UNSAFE_TOTAL_TEXT } from '../../src/report/money.js';
import { blockerSentence } from './claim.js';
import { plural } from './plural.js';

// The four words a seller sees. The word "ready" is not one of them. They describe what happened to the money; they are not grades.
export const PARTS = [
  { key: 'ready', label: 'Has a stated claim route', cls: 't-confirmed', meaning: 'Your file shows an amount you can ask Amazon about. Amazon decides.' },
  { key: 'held', label: 'Needs review: add a report', cls: 't-blockedc', meaning: 'We can route it, but the claim needs something your file does not carry. Fetch that first. Each finding says what.' },
  { key: 'noRoute', label: 'No claim route stated', cls: 't-needs_review', meaning: 'The amount is in your file but no claim route is stated for this rule and store here. You can still ask Amazon. We cannot tell you the route.' },
  { key: 'pastWindow', label: 'Past your window', cls: 't-held', meaning: 'An amount in your file, but the claim window you entered has passed.' },
];
export const STATE_LABEL = { ready: 'Has a stated claim route', held: 'Needs review', past_window: 'Past your window' };
const isCell = (c) => Number.isSafeInteger(c?.minor);

/** summaryOf(report).byCurrency -> { CUR: { ready, held, noRoute, pastWindow } } as cells. summaryOf lists non-empty parts only, so a key it does not list is a part with no findings. */
export function filingOf(sum) {
  const by = sum?.byCurrency; if (!by || typeof by !== 'object') return null;
  const out = {};
  for (const [cur, b] of Object.entries(by)) {
    if (!b || !Array.isArray(b.parts)) continue;
    const f = { ready: { minor: 0, count: 0 }, held: { minor: 0, count: 0 }, noRoute: { minor: 0, count: 0 }, pastWindow: { minor: 0, count: 0 } };
    for (const p of b.parts) if (p && p.key in f) { if (p.unsafe) f[p.key] = { minor: null, count: Number.isSafeInteger(p.count) ? p.count : 0, unsafe: true }; else if (Number.isSafeInteger(p.minor) && Number.isSafeInteger(p.count)) f[p.key] = { minor: p.minor, count: p.count }; }
    out[cur] = f;
  }
  return Object.keys(out).length ? out : null;
}
const cellText = (c, cur) => (isCell(c) ? moneyText(c.minor, cur) : c?.unsafe ? UNSAFE_TOTAL_TEXT : null);

/** Money per currency stays apart, joined with a middle dot. Counts are findings, so they may be added. */
export function partFigure(fil, key) {
  const money = [], counts = []; let missing = false;
  for (const [cur, f] of Object.entries(fil)) { const c = f?.[key]; if (c?.unsafe) { money.push(UNSAFE_TOTAL_TEXT + ' ' + cur); if (Number.isSafeInteger(c.count)) counts.push(c.count); continue; } if (!isCell(c)) { missing = true; continue; } money.push(moneyText(c.minor, cur)); if (Number.isSafeInteger(c.count)) counts.push(c.count); }
  return { money: money.length ? money.join(' · ') : null, count: counts.length ? counts.reduce((a, b) => a + b, 0) : null, missing };
}

/** The claim-route part of the one In short card. Groups with no findings are collapsed into one line, never drawn as empty alarm tiles. Findings held for a bad FILE are counted in the group list above, not here. */
export function summaryEl(sum, heldNoCurrency) {
  const fil = filingOf(sum); if (!fil) return null;
  const all = PARTS.map((p) => ({ p, g: partFigure(fil, p.key) }));
  const shown = all.filter((x) => x.g.count !== 0), empty = all.filter((x) => x.g.count === 0);
  const tiles = shown.map(({ p, g }) => { const big = g.money ? (p.key === 'ready' ? g.money + ' you can ask Amazon about' : g.money) : 'not stated';
    return el('div', { class: 'tile ' + p.cls, role: 'group', 'aria-label': p.label }, el('div', { class: 'n' }, p.label), el('div', { class: 'big' }, big + (g.money && g.missing ? ' (some currencies not stated)' : '')),
      el('p', {}, (g.count === null ? '' : plural(g.count, 'finding') + '. ') + p.meaning)); });
  // The report layer's own sentences, verbatim: the headline per currency and the no-deadline line.
  const heads = Object.entries(sum?.byCurrency ?? {}).filter(([, b]) => typeof b?.headline === 'string' && b.headline).map(([cur, b]) => `${cur}: ${b.headline}`);
  const lines = [...new Set(Object.values(sum?.byCurrency ?? {}).map((b) => b?.deadline?.text).filter((x) => typeof x === 'string' && x))];
  const held = typeof heldNoCurrency?.text === 'string' && heldNoCurrency.text ? heldNoCurrency.text : null;
  return el('div', { id: 'summary' }, el('h4', {}, 'By claim route'),
    tiles.length ? el('div', { class: 'tiles', id: 'filing-tiles' }, tiles) : el('div', { id: 'filing-tiles' }),
    empty.length ? el('p', { class: 'small mut', id: 'filing-empty' }, 'No findings in: ' + empty.map((x) => x.p.label).join(', ') + '.') : null,
    heads.length ? el('ul', { class: 'small', id: 'summary-headline' }, heads.map((x) => el('li', {}, x))) : null,
    held ? el('p', { class: 'small', id: 'held-no-currency' }, held) : null,
    lines.length ? el('ul', { class: 'small', id: 'deadline-lines' }, lines.map((x) => el('li', {}, x))) : null,
    el('p', { class: 'small mut' }, 'These groups regroup the same money by what you can do about it. Nothing is counted twice. None of it means Amazon owes you money.'));
}

/** Per-finding state badge, or null when the engine did not give filingState (then the page falls back to the older badge). */
export function filingBadge(f) {
  const s = f?.filingState; if (typeof s !== 'string') return null;
  if (STATE_LABEL[s]) return el('span', { class: 'badge ' + (s === 'ready' ? 'b-ok' : s === 'past_window' ? 'b-bad' : 'b-rev'), 'data-filing': s }, STATE_LABEL[s]);
  return null; // not_claimable and unknown values keep the existing claim-state badge
}
/** The report's own route sentence for a finding (routeLabel), verbatim. Absent routeLabel prints nothing: no wording of ours. */
export function routeLabelEl(f) {
  return typeof f?.routeLabel === 'string' && f.routeLabel ? el('p', { class: 'small mut route-label', 'data-route': typeof f.routeStatus === 'string' ? f.routeStatus : '' }, f.routeLabel) : null;
}
export function filingBlockersEl(f) {
  if (f?.filingState !== 'held' || !Array.isArray(f.filingBlockers) || !f.filingBlockers.length) return null;
  return el('div', { class: 'blockers', role: 'group', 'aria-label': 'Why this is in needs review' }, el('p', {}, el('b', {}, 'Stays in needs review until you do this:')),
    el('ul', {}, f.filingBlockers.map((b) => el('li', {}, typeof b === 'string' ? clean(b, 300) : blockerSentence(b ?? {})))));
}
export const filingActive = (sum) => filingOf(sum) !== null;
