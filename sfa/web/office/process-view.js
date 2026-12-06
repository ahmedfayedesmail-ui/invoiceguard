// Renders the process lens: where the time went, what came back, what could not be computed.
// Plain accounting words, no mining jargon. A number is only shown when the lens says the data supports it;
// below the minimum the page says so in words instead of showing a figure.
import { el } from '../ui/dom.js';

const days = (d) => (d === 1 ? '1 day' : `${d} days`);
// Plain local time for people; ISO stays in files (the product's timestamp rule).
const fmtLocal = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? String(iso ?? '') : d.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) + ' local'; };

export function renderProcess(host, lens) {
  host.replaceChildren();
  const add = (...n) => host.append(...n.flat());
  add(el('h2', { id: 'p-h' }, 'What happened to each case'));
  add(el('p', { class: 'mut' }, `Built from ${lens.rows} ${lens.rows === 1 ? 'case' : 'cases'} in this session, from the events you recorded here. Nothing is inferred that was not recorded.`));

  const stages = el('ol', { class: 'p-stages', 'aria-label': 'Stages' });
  for (const s of lens.stages) stages.append(el('li', {}, el('strong', {}, s.label), ' ', el('span', { class: 'p-count' }, `${s.cases} ${s.cases === 1 ? 'case' : 'cases'}`)));
  add(stages);

  const w = lens.waits.onClient;
  add(el('h3', {}, 'Waiting on the client'));
  if (w.minMet) add(el('p', {}, `The middle case waited ${days(w.medianDays)} on the client, across ${w.n} finished ${w.n === 1 ? 'case' : 'cases'}.`));
  else if (w.n === 0) add(el('p', { class: 'p-none' }, 'No case has finished a wait yet, so there is no figure to show.'));
  else add(el('p', { class: 'p-none' }, `${w.n} finished ${w.n === 1 ? 'wait' : 'waits'} so far. That is below the ${lens.minCases} needed before a middle value means anything, so none is shown.`));

  add(el('h3', {}, 'What came back'));
  if (!lens.reopened.length) add(el('p', { class: 'p-none' }, 'No case has come back yet.'));
  else {
    const ul = el('ul', { class: 'p-back' });
    for (const r of lens.reopened) ul.append(el('li', {}, `${r.itemId} in ${r.periodId}`, r.reason ? ` — ${r.reason}` : ' — no reason was recorded'));
    add(ul);
  }

  add(el('h3', {}, 'What could not be computed'));
  if (!lens.couldNotCompute.length) add(el('p', { class: 'p-none' }, 'Everything recorded here could be read.'));
  else { const ul = el('ul', { class: 'p-gaps' }); for (const c of lens.couldNotCompute) ul.append(el('li', {}, c)); add(ul); }
  for (const l of lens.limits) add(el('p', { class: 'p-limit' }, l));
  add(el('p', { class: 'mut p-source' }, `As of ${fmtLocal(lens.generatedAt)}. This page stores nothing and sends nothing.`));
}
