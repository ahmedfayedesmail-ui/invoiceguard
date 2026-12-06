// The home surface, ported from the design foundation (v1.4, section 12): one screen built once and shown in two states.
// The empty state is not a second screen; it is the same components, labels and slots saying what will appear and what
// makes it appear.
//
// Every figure here derives from one thing: the import record. The head count, the table footer and the figures are the
// same objects, so two numbers on this screen that describe the same population reconcile on the screen. A figure the
// product cannot derive yet says what it is waiting for; it never shows a plausible number and never shows 0% for a rate
// nobody has measured.
import { el } from '../components/dom.js';
import { iconNode } from '../components/ui.js';
import { imports, importTotals, setPendingFile } from '../model/imports.js';
import { setNavCount } from '../components/shell.js';

const asOf = () => new Date().toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const SCOPE = 'this session';
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

const figure = (label, value, sub, kind) => el('div', { class: `hm${kind ? ' ' + kind : ''}`, 'data-lead': kind === 'hm-lead' ? '1' : null },
  el('span', { class: 'hm-l', text: label }), el('span', { class: `hm-v${kind === 'hm-danger' ? ' danger' : ''}`, text: value }), el('span', { class: 'hm-s', text: sub }));

const stepRow = (n, title, value, state) => el('div', { class: 'step', 'data-state': state },
  el('span', { class: 'step-n', text: String(n) }), el('span', { class: 'step-t', text: title }), el('span', { class: 'step-v', text: value }));

const requirement = (n, text, state, tone) => el('div', { class: 'req' },
  el('span', { text: String(n) }), el('span', { text }), el('span', { class: `req-s${tone === 'missing' ? ' miss' : ''}`, text: state }));

export function render({ navigate }) {
  const list = imports();
  const totals = importTotals();
  // The one case set on this screen: every figure below reads these numbers, never a second copy of them.
  const files = totals.files;
  const rows = totals.rows;
  const cases = totals.cases;
  const refused = list.reduce((s, r) => s + (r.refused ?? 0), 0);
  const live = files > 0;
  setNavCount('sources', files);

  // At a narrow width the imports are the same rows in a stacked list: a table that pans clips its own sentences.
  const narrow = typeof window !== 'undefined' && window.matchMedia('(max-width: 720px)').matches;

  // A file chosen here is not read here: the columns are chosen on the Data page, and this surface does not guess which
  // column is the date. The choice is carried over, so the person does not pick the same file twice.
  const input = el('input', { type: 'file', class: 'file-input', accept: '.csv,.tsv,.txt', onchange: (e) => {
    const f = e.target.files?.[0]; if (!f) return;
    setPendingFile(f); navigate('/data');
  } });
  const picker = el('label', { class: 'file-pick' }, el('span', { class: 'file-pick-btn', text: 'Choose files' }), input);
  const drop = el('div', { class: 'drop', tabindex: '0', role: 'button', 'aria-label': 'Choose an order report file',
    onclick: (e) => { if (e.target.closest('label')) return; input.click(); },
    onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } },
    ondragover: (e) => { e.preventDefault(); },
    ondrop: (e) => { e.preventDefault(); const f = e.dataTransfer?.files?.[0]; if (!f) return; setPendingFile(f); navigate('/data'); } },
    el('div', { class: 'drop-main' }, iconNode('download', 18), el('span', { text: 'Drop an order report here, or choose a file' })),
    el('div', { class: 'drop-sub', text: 'CSV or TSV · the file is read in this browser, nothing is sent anywhere' }),
    picker);

  const stateOf = (r) => (r.refused ? `read · ${r.refused} rows refused` : 'read · every row accepted');
  const importRows = list.length
    ? list.map((r) => el('tr', null,
      el('td', { text: r.name }),
      el('td', { text: r.market ?? 'not stated' }),
      el('td', { class: 'r', text: String(r.rows) }),
      el('td', { class: 'r', text: String(r.cases) }),
      el('td', { text: stateOf(r) })))
    : el('tr', { class: 'empty-row' }, el('td', { colspan: '5' },
      el('div', { class: 'empty' }, iconNode('sources'),
        el('div', { text: 'No imports yet' }),
        el('div', { class: 'small', text: 'A file appears here once one is read, with the rows it carried and the cases it produced.' }))));

  // The record of the action, in the two shapes the width allows: a table that fits, or the same rows stacked.
  const importsRegion = narrow
    ? el('div', { class: 'import-list' },
      list.length ? list.map((r) => el('div', { class: 'import-row' },
        el('div', { class: 'ir-name', text: r.name }),
        el('div', { class: 'ir-meta', text: `${r.market ?? 'not stated'} · ${r.rows} rows · ${r.cases} cases` }),
        el('div', { class: 'ir-state', text: stateOf(r) })))
        : el('div', { class: 'empty' }, iconNode('sources'),
          el('div', { text: 'No imports yet' }),
          el('div', { class: 'small', text: 'A file appears here once one is read, with the rows it carried and the cases it produced.' })),
      el('div', { class: 'import-foot', text: `Total ${plural(files, 'file', 'files')} · ${plural(rows, 'row', 'rows')} · ${plural(cases, 'case', 'cases')}` }))
    : el('div', { class: 'table-wrap' },
      el('table', { class: 'dt' },
        el('thead', null, el('tr', null,
          el('th', { style: 'width:220px', text: 'File' }), el('th', { style: 'width:110px', text: 'Market' }),
          el('th', { class: 'r', style: 'width:80px', text: 'Rows' }), el('th', { class: 'r', style: 'width:80px', text: 'Cases' }),
          el('th', { text: 'State' }))),
        el('tbody', null, importRows),
        // The footer is the table's own proof: every numeric column carries its total, under the column that produced it,
        // and those totals are the same objects as the head count and the figures beside the table.
        el('tfoot', null, el('tr', null,
          el('td', { colspan: '2' }, el('span', { text: 'Total' }), el('span', { class: 'muted', text: ` ${plural(files, 'file', 'files')}` })),
          el('td', { class: 'r', text: String(rows) }),
          el('td', { class: 'r', text: String(cases) }),
          el('td')))));

  // Where to look: empty, it is the action that ends the state; populated, it is the finding, and it carries a route to
  // the rows behind it. A number that names a gap always has that route.
  const gapRoute = (text) => el('button', { class: 'btn btn-sm', type: 'button', onclick: () => navigate('/data'), text });
  const entry = live
    ? el('div', { class: 'entry', style: 'margin:0' },
      el('div', { class: 'e-lab' }, iconNode('alert', 11), 'Where to look'),
      el('div', { class: 'e-main', text: refused ? `${refused} of ${plural(rows, 'row', 'rows')} could not be read exactly` : 'Every row in every file was read' }),
      el('div', { class: 'e-meta' }, el('span', { text: refused ? `across ${plural(files, 'file', 'files')} · the refusals are the finding, not a footnote` : `${plural(files, 'file', 'files')} · ${plural(rows, 'row', 'rows')} · ${plural(cases, 'case', 'cases')}` })),
      el('div', { class: 'entry-actions' }, gapRoute(refused ? 'Open the refused rows' : 'Open the files')))
    : el('div', { class: 'entry', style: 'margin:0' },
      el('div', { class: 'e-lab' }, iconNode('alert', 11), 'Where to look'),
      el('div', { class: 'e-main', text: 'Nothing to look at yet' }),
      el('div', { class: 'e-meta' }, el('span', { text: 'Import one order report to build the first case' })),
      el('div', { class: 'entry-actions' }, gapRoute('Choose a file')));

  return el('div', { class: 'screen-inner' },
    el('header', { class: 'screen-head' },
      el('div', { class: 'h-main' },
        el('h1', { class: 'screen-title', text: 'Your workspace' }),
        el('div', { class: 'screen-scope' },
          el('span', { text: 'Synthetic data · EUR' }), el('span', { class: 'dot' }),
          el('span', { class: 'asof', text: 'As of ' + asOf() }))),
      el('div', { class: 'head-actions' },
        el('span', { class: 'head-count', text: `${cases} cases` }),
        el('span', { class: 'synth', title: 'Synthetic workspace', 'aria-label': 'Synthetic workspace', 'data-tip': 'This workspace is generated. Every figure, case and file is synthetic.' },
          iconNode('info', 12), el('b', { text: 'Synthetic workspace' })))),

    el('div', { class: 'home' },
      el('section', { class: 'home-primary' },
        el('div', { class: 'section-head' },
          el('div', { class: 'section-title' }, 'Order reports ',
            el('span', { class: 'count', text: `${plural(files, 'file', 'files')} · ${plural(cases, 'case', 'cases')} built` })),
          el('div', { class: 'section-note', text: 'One file per marketplace, read in the browser' })),
        drop,
        el('div', { class: 'section-head', style: 'margin-top:20px' },
          el('div', { class: 'section-title' }, 'Imports ', el('span', { class: 'count', text: SCOPE })),
          el('div', { class: 'section-note', text: 'One row per file, with what it produced' })),
        importsRegion,
        el('div', { class: 'home-steps' },
          stepRow(1, 'Import a report', live ? 'done' : 'now', live ? 'next' : 'current'),
          stepRow(2, 'Cases built', String(cases), live ? 'current' : 'next'),
          // The third step is a count of decisions, and no decision rule has run: a dash says no measurement was taken,
          // where 0 would claim one.
          stepRow(3, 'Decisions to make', '—', 'next'))),

      el('aside', { class: 'home-side' },
        entry,
        el('div', { class: 'home-metrics', 'data-populated': live ? '1' : '0' },
          figure('Cases', String(cases), `of ${plural(rows, 'row', 'rows')} read`, live ? 'hm-lead' : null),
          figure('Rows refused', String(refused), `of ${plural(rows, 'row', 'rows')} in ${plural(files, 'file', 'files')}`, refused ? 'hm-danger' : null),
          figure('Median cycle', '—', 'needs a case record (capability 2)', 'hm-mini'),
          figure('First pass', '—', 'needs an accepted case (capability 2)', 'hm-mini')),
        el('div', { class: 'insp-block' },
          el('h3', { text: 'What a case needs' }),
          requirement(1, 'An order report row with an order id', live ? (list.some((r) => r.hasReference) ? `${plural(cases, 'case', 'cases')} present` : 'missing: no column mapped as the order id') : 'missing', live && list.some((r) => r.hasReference) ? 'met' : 'missing'),
          requirement(2, 'An invoice document that carries that order id', 'missing: no case record yet (capability 2)', 'missing'),
          requirement(3, 'The buyer VAT identity for the market', 'missing: no market yet', 'missing')))));
}
