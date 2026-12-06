// The Process page: how orders move, where they wait, what repeats. Every figure opens the orders and rows behind it,
// as visible steps beside the table. The page only draws the model; it never recomputes a figure and never parses display text.
import { el, card, badge, empty, clear } from '../components/dom.js';
import { makePlantedLog } from '../../../src/process/planted.js';
import { processEvidenceHtml } from '../../../src/process/evidence-file.js';
import { processScreenModel } from '../../../src/process/screen-model.js';
import { formatDuration } from '../model/duration.js';

const SEED = 5, CASES = 300;
const dur = (ms) => formatDuration(ms); // the one formatter, imported: this page prints no duration of its own
const names = (a) => a.join(' + ');
// an activity with its repeat count as a separate element beside the name
const act = (x) => el('span', { class: 'act' }, el('span', { text: x.name }), x.times > 1 ? el('span', { class: 'badge badge-warn', title: 'happened more than once at the same moment', text: `×${x.times}` }) : null);
const step = (st) => el('span', { class: 'step' }, ...st.flatMap((x, i) => [i ? el('span', { class: 'muted', text: ' + ' }) : null, act(x)]));
const path = (steps) => el('span', {}, ...steps.flatMap((st, i) => [i ? el('span', { class: 'muted', text: '  >  ' }) : null, step(st)]));

export async function render() {
  const { log, truth } = makePlantedLog({ seed: SEED, cases: CASES });
  const m = processScreenModel(log);
  const bytes = new TextEncoder().encode(log.events.map((e) => [e.caseId, e.activity, new Date(e.timestamp).toISOString(), e.source.line].join('\t')).join('\n'));
  const fingerprint = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((x) => x.toString(16).padStart(2, '0')).join('');
  if (!m.ok) return el('div', {}, empty('The process data could not be read.'));
  const sideHost = el('div');
  const PAGE = 25;
  const rowText = (it) => `${it.caseId}   rows ${it.rows.map((r) => r.line).join(', ')}${it.waitMs != null ? `   waited ${dur(it.waitMs)}` : ''}`;
  const show = (title, lines, drill, fileName) => {
    let page = 0, q = '';
    const draw = () => {
      const hit = drill.items.filter((it) => !q || it.caseId.toLowerCase().includes(q.toLowerCase()));
      const pages = Math.max(1, Math.ceil(hit.length / PAGE)); page = Math.min(page, pages - 1);
      const slice = hit.slice(page * PAGE, page * PAGE + PAGE);
      const counter = `Showing ${slice.length ? page * PAGE + 1 : 0} to ${page * PAGE + slice.length} of ${hit.length}${q ? ` matching "${q}"` : ''}. The figure covers ${drill.total} orders.`;
      clear(sideHost).append(card('Where this figure comes from',
        el('ol', { class: 'trace' },
          el('li', {}, el('strong', { text: 'Figure. ' }), title),
          el('li', {}, el('strong', { text: 'Orders behind it. ' }), `${drill.total} orders. ${lines}`),
          el('li', {}, el('strong', { text: 'Rows in the file. ' }), el('div', { id: 'drill-count', class: 'small muted', text: counter }),
            el('div', { style: 'margin:8px 0' }, el('input', { class: 'input', id: 'drill-filter', placeholder: 'Find an order, for example SYN-00012', value: q, oninput: (e) => { q = e.target.value; page = 0; draw(); document.getElementById('drill-filter').focus(); } })),
            el('div', { class: 'table-wrap' }, el('table', { class: 'table', id: 'drill-table' }, el('thead', {}, el('tr', {}, el('th', { text: 'Order' }), el('th', { text: 'Rows' }), el('th', { class: 'num', text: 'Wait' }))),
              el('tbody', {}, ...slice.map((it) => el('tr', {}, el('td', { text: it.caseId }), el('td', { text: it.rows.map((r) => r.line).join(', ') }), el('td', { class: 'num', text: it.waitMs != null ? dur(it.waitMs) : '' })))))),
            el('div', { class: 'card-head' },
              el('button', { class: 'btn', id: 'drill-prev', disabled: page === 0, onclick: () => { page--; draw(); } }, 'Previous'),
              el('span', { class: 'small muted', text: `Page ${page + 1} of ${pages}` }),
              el('button', { class: 'btn', id: 'drill-next', disabled: page >= pages - 1, onclick: () => { page++; draw(); } }, 'Next')))),
        el('button', { class: 'btn', id: 'drill-export', onclick: async () => {
          const html = processEvidenceHtml({ log, fileName: 'process-demo-seed-5', fingerprint, fingerprintNote: 'No file was uploaded. This is the SHA-256 of the generated rows as written one per line in this page (case, step, time, row).', rowsInFile: log.events.length, rowsRead: log.events.length, rowsRefused: 0,
            figure: { title, statement: lines, items: drill.items, total: drill.total }, producedAt: new Date().toISOString(), note: m.conformanceNote });
          el('a', { href: URL.createObjectURL(new Blob([html], { type: 'text/html' })), download: fileName.replace(/\.txt$/, '.html') }).click();
        } }, `Download all ${drill.total} orders`)));
    };
    draw();
  };
  clear(sideHost).append(card('Where this figure comes from', el('p', { class: 'muted', text: 'Pick a row in any table to see the orders and rows behind that figure.' })));
  const clickable = (tr, fn) => { tr.setAttribute('tabindex', '0'); tr.addEventListener('click', fn); tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') fn(); }); return tr; };

  const o = m.overview;
  const overview = card('Overview', el('dl', { class: 'kv' },
    el('dt', { text: 'Orders' }), el('dd', { class: 'num', text: String(o.orders) }),
    el('dt', { text: 'Events' }), el('dd', { class: 'num', text: String(o.events) }),
    el('dt', { text: 'Different paths' }), el('dd', { class: 'num', text: String(o.variants) }),
    el('dt', { text: 'Orders with a repeat at the same moment' }), el('dd', { class: 'num', text: String(o.casesWithSameMomentRepeat) }),
    el('dt', { text: 'Orders mixing day-only and time-of-day dates' }), el('dd', { class: 'num', text: String(o.mixedPrecisionCases) })),
    el('p', { class: 'small muted', text: 'Events at the very same moment form one step. The file does not say which came first, so the order inside a step is unknown. We list them alphabetically.' }));

  const paths = card('Paths orders take', el('div', { class: 'table-wrap' }, el('table', { class: 'table' },
    el('thead', {}, el('tr', {}, el('th', { text: 'Path' }), el('th', { class: 'num', text: 'Orders' }), el('th', { class: 'num', text: 'Share' }))),
    el('tbody', {}, ...m.paths.map((p) => clickable(el('tr', {}, el('td', {}, path(p.steps)), el('td', { class: 'num', text: String(p.cases) }), el('td', { class: 'num', text: `${(p.share * 100).toFixed(1)}%` })),
      () => show(`${p.cases} orders (${(p.share * 100).toFixed(1)}%) took this path.`, 'Each order lists all of its rows.', p.drill, 'paths-all-orders.txt')))))));

  const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);
  const lenDays = (h) => (h.lastMs - h.firstMs) / 86400000;
  const hv = m.halves, le = lenDays(hv.earlier), ll = lenDays(hv.later);
  const thin = Math.min(le, ll) < 2 || Math.max(le, ll) > 3 * Math.min(le, ll) || hv.earlier.orders < 2 * m.params.minCases;
  const halfNote = el('p', { class: 'small muted', id: 'halves-note', text: `Earlier half of the orders in this file: ${hv.earlier.orders} orders starting ${dayOf(hv.earlier.firstMs)} to ${dayOf(hv.earlier.lastMs)} (${le.toFixed(1)} days). Later half: ${hv.later.orders} orders starting ${dayOf(hv.later.firstMs)} to ${dayOf(hv.later.lastMs)} (${ll.toFixed(1)} days). This compares orders inside this one file only, not another period or another upload.${thin ? ' The two halves cover very different or very short stretches of time, so the comparison is true but not very informative.' : ''}` });
  const waits = card('Where orders wait', el('p', { class: 'small muted', id: 'wait-definitions', text: 'Median wait: the middle value of the waits between these two steps, one wait per order. 90th percentile: 9 in 10 orders waited this long or less (nearest rank). Steps are listed longest first for information only. Different steps are not compared with each other, so nothing is flagged. A step is compared only with itself: its median in the earlier half of the orders and in the later half (split at the median order start time), shown when each half has at least ' + m.params.minCases + ' orders.' }),
    halfNote,
    el('div', { class: 'table-wrap' }, el('table', { class: 'table' },
    el('thead', {}, el('tr', {}, el('th', { text: 'From' }), el('th', { text: 'To' }), el('th', { class: 'num', text: 'Orders' }), el('th', { class: 'num', text: 'Median wait' }), el('th', { class: 'num', text: '90th percentile' }), el('th', { class: 'num', text: 'Median, earlier half of orders' }), el('th', { class: 'num', text: 'Median, later half of orders' }))),
    el('tbody', {}, ...m.waits.map((w) => {       return clickable(el('tr', {}, el('td', {}, step(w.fromSteps)), el('td', {}, step(w.toSteps)), el('td', { class: 'num', text: String(w.orders) }), el('td', { class: 'num', text: dur(w.medianMs) }), el('td', { class: 'num', text: dur(w.p90Ms) }), el('td', { class: 'num', text: w.ownHistory.earlier ? dur(w.ownHistory.earlier.medianMs) : 'too few orders' }), el('td', { class: 'num', text: w.ownHistory.later ? dur(w.ownHistory.later.medianMs) : 'too few orders' })),
        () => show(`Between "${names(w.from)}" and "${names(w.to)}" the median wait is ${dur(w.medianMs)} over ${w.orders} orders. The file cannot say why.`, 'Each wait is measured between two moments of the same kind. The row shown is the later one.', w.drill, 'wait-all-orders.txt')); })))));

  const repeats = card('Steps that happened more than once', m.repeats.length ? el('div', { class: 'table-wrap' }, el('table', { class: 'table' },
    el('thead', {}, el('tr', {}, el('th', { text: 'Step' }), el('th', { class: 'num', text: 'Orders' }), el('th', { class: 'num', text: 'Repeats' }), el('th', { class: 'num', text: 'At the same moment' }))),
    el('tbody', {}, ...m.repeats.map((r) => clickable(el('tr', {}, el('td', { text: r.activity }), el('td', { class: 'num', text: String(r.orders) }), el('td', { class: 'num', text: String(r.repeats) }), el('td', { class: 'num', text: String(r.sameMomentRepeats) })),
      () => show(`"${r.activity}" happened more than once in ${r.orders} orders (${r.repeats} repeats, ${r.sameMomentRepeats} at the same moment as the line before).`, 'Rows shown are the repeated lines.', r.drill, 'repeat-all-orders.txt')))))) : empty('Nothing repeated.'));

  return el('div', { class: 'wide' },
    el('div', { class: 'page-head' }, el('div', {}, el('h1', { text: 'Process' }),
      el('p', { text: 'How orders move from start to finish, where they wait, and what happens twice. Pick any figure to see the orders and rows behind it.' })),
      badge('Synthetic demo data', 'warn')),
    el('p', { class: 'small', id: 'synthetic-note', text: `${m.label} Generated in this page, seed ${SEED}, ${CASES} orders. Not real orders.` }),
    el('p', { class: 'small muted', id: 'notation-note', text: 'How to read a path: "Approved ×2" means two Approved lines at the very same moment. Two separate Approved steps mean it happened again at a later moment.' }),
    el('p', { class: 'small muted', id: 'conformance-note', text: m.conformanceNote }),
    el('div', { class: 'split' }, el('div', {}, overview, paths, waits, repeats), sideHost));
}
