// The data stage: a file in, records with provenance out. Built as a component so the first vertical slice can mount it
// as its input step rather than rebuilding it.
//
// The refusals are the headline, not a footnote. A person who sees "2 of 5 rows refused" must understand in one sentence
// that refusing is what stops a wrong number reaching their accounts, and each refusal carries its row, its column, its
// value and its reason in plain words.
import { el, card, badge, empty, spinner, clear } from './dom.js';
import { csvGeneric } from '../../../src/connectors/csv-generic.js';
import { formatMinor } from '../../../src/report/money.js';
import { createGrid } from './grid.js';
import { figureState } from '../../../src/report/figure-state.js';
import { SAMPLE_NAME, SAMPLE_PATH, SAMPLE_TEXT } from '../fixtures/vendor-invoices-2026-11.csv.js';

// One formatter for money: the exact minor-unit string from src/report/money.js, grouped for reading. The page never
// divides by 100 itself and never rounds, so a currency with 0 or 3 decimal places reads correctly and nothing here can
// invent a decimal the engine did not produce. An unknown currency shows minor units rather than a decimal point.
const money = (minor, cur) => {
  if (minor == null) return 'not stated';
  const exact = formatMinor(minor, cur); // e.g. "-1234.56" or "1234" for a zero-decimal currency
  const [whole, frac] = exact.split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return frac === undefined ? `${grouped} ${cur ?? 'minor units'}`.trim() : `${grouped}.${frac} ${cur ?? ''}`.trim();
};

const HEADLINE = 'Refusing a row is the protection: a value this tool cannot read exactly is left out and shown to you with its reason, never guessed, never turned into a zero.';

export function createDataStage({ onRecords = () => {}, onCounts = () => {}, onRead = () => {} } = {}) {
  const host = el('div');
  let state = { mapping: {}, locale: 'eu', dateFormat: 'YYYY-MM-DD', file: null, result: null };

  const renderEmpty = () => clear(host).append(card('Nothing loaded yet',
    el('p', { class: 'muted', text: 'Choose a file above. You will say which column is the date, which is the amount and which is the currency, so nothing is assumed from a header name.' }),
    el('p', { class: 'small muted', text: 'You will then see every row that was read, every row that was refused with its reason, and what the reading could not check.' }),
    el('p', { class: 'small muted', text: HEADLINE })));

  const renderMapping = (header) => {
    const pick = (key, label, required) => {
      const sel = el('select', { class: 'select', 'aria-label': label, onchange: (e) => { state.mapping[key] = e.target.value || null; } },
        el('option', { value: '', text: required ? 'choose a column' : 'not in this file' }),
        ...header.map((h) => el('option', { value: h, text: h, selected: state.mapping[key] === h })));
      return el('label', { class: 'field' }, el('span', { text: label + (required ? '' : ' (optional)') }), sel);
    };
    const go = el('button', { class: 'btn btn-primary', text: 'Read this file', onclick: () => runRead() });
    clear(host).append(card('Which column is which?',
      el('div', { class: 'grid grid-3' },
        pick('date', 'Date', true), pick('amount', 'Amount', true), pick('currency', 'Currency', false),
        pick('reference', 'Reference', false), pick('counterparty', 'Counterparty', false)),
      el('div', { class: 'row-gap' }, go,
        el('span', { class: 'small muted', text: HEADLINE }))));
  };

  const runRead = () => {
    const needed = ['date', 'amount'];
    const missing = needed.filter((k) => !state.mapping[k]);
    if (missing.length) { clear(host).append(card('Pick the required columns', el('p', { class: 'muted', text: `A record needs a date and an amount. Still to choose: ${missing.join(', ')}.` }))); return; }
    clear(host).append(spinner('Reading the file...'));
    const out = csvGeneric.read(state.file.bytes, Object.fromEntries(Object.entries(state.mapping).filter(([, v]) => v)), { name: state.file.name, locale: state.locale, dateFormat: state.dateFormat });
    state.result = out;
    if (!out.ok) {
      clear(host).append(card('This file was not read', el('p', { class: 'muted', text: out.reason }), el('p', { class: 'small muted', text: 'Nothing was read from it, so nothing is shown and nothing was added to any total.' })));
      onRecords([]);
      return;
    }
    renderResult();
    onRecords(out.records);
  };

  const renderResult = () => {
    const out = state.result;
    const read = out.records.length; const refused = out.refusals.length; const total = read + refused;
    onCounts({ read, refused, total });
    // The import is recorded only now, after the read finished, and it carries the numbers the read produced: the row the
    // home surface shows is the record of an action that happened, not of a file that was chosen.
    onRead({ name: state.file?.name ?? 'unnamed file', rows: total, cases: read, refused, hasReference: !!state.mapping.reference, market: null });
    // A total carries the count of rows that actually contributed to it. A row that was read and had no amount is named in
    // the same breath, so no figure ever shows a provenance wider than its own composition.
    const byCurrency = new Map();
    for (const r of out.records) {
      const c = r.values.currency ?? 'unknown';
      let g = byCurrency.get(c); if (!g) byCurrency.set(c, g = { minor: 0, contributed: 0, noAmount: [] });
      if (r.values.amountMinor == null) g.noAmount.push(r.source.row);
      else { g.minor += r.values.amountMinor; g.contributed += 1; }
    }
    const rowsText = (rows) => (rows.length === 1 ? `row ${rows[0]}` : `rows ${rows.slice(0, -1).join(', ')} and ${rows[rows.length - 1]}`);
    const contributionText = () => {
      const contributed = [...byCurrency.values()].reduce((a, g) => a + g.contributed, 0);
      const silent = [...byCurrency.values()].flatMap((g) => g.noAmount);
      const head = contributed === 1 ? `Computed from 1 row with an amount in ${out.file}.` : `Computed from ${contributed} rows with an amount in ${out.file}.`;
      if (!silent.length) return head;
      const tail = silent.length === 1 ? `1 row was read with no amount and contributes nothing to any total: ${rowsText(silent)}.` : `${silent.length} rows were read with no amount and contribute nothing to any total: ${rowsText(silent)}.`;
      return `${head} ${tail}`;
    };

    // The grid sorts and groups; the subtotal is ours, from integer minor units, printed by the one formatter.
    const subtotalOf = (inGroup, key) => {
      let minor = 0; let contributed = 0;
      for (const r of inGroup) { const m = r.values.amountMinor; if (m == null) continue; if (!Number.isSafeInteger(minor + m)) return { label: `${inGroup.length} rows, total not representable`, value: '' }; minor += m; contributed += 1; }
      if (!contributed) return { label: `${inGroup.length} rows, none with an amount`, value: 'no amount read' };
      const label = `${inGroup.length} rows in ${key === 'no currency stated' ? 'no stated currency' : key}${contributed === inGroup.length ? '' : `, ${contributed} with an amount`}`;
      return { label, value: money(minor, key === 'no currency stated' ? null : key) };
    };
    // Drill-through: a row opens the line it came from, as the file wrote it. Nothing is recomputed here; these are the
    // raw cells the reader saw, the row number and the fingerprint of the file they came from.
    const evidenceHost = el('div', { class: 'small muted', text: 'Pick a row to see the line it came from.' });
    const showRow = (r) => {
      const cells = Object.entries(r.raw ?? {}).filter(([, v]) => v !== '' && v != null);
      clear(evidenceHost).append(
        el('div', { class: 'kv-line' }, el('strong', { text: `${r.source.file}, row ${r.source.row}` }), el('span', { class: 'small muted', text: `fingerprint ${String(r.source.sha256 ?? '').slice(0, 12)}... · line id ${String(r.id ?? '').slice(0, 12)}` })),
        el('table', { class: 'table' },
          el('thead', null, el('tr', null, el('th', { text: 'Column' }), el('th', { text: 'Value as written in the file' }))),
          el('tbody', null, ...cells.map(([k, v]) => el('tr', null, el('td', { text: k }), el('td', null, el('code', { text: String(v) })))))),
        el('p', { class: 'small muted', text: 'These are the cells the file contained, unchanged. The figure on this page was computed from them by the rules stated above, and this is the whole of what the row says.' }));
      evidenceHost.scrollIntoView({ block: 'nearest' });
    };
    const grid = createGrid({
      columns: [
        { key: 'day', header: 'Date', accessor: (r) => r.values.day ?? '', cell: (r) => r.values.day ?? '-' },
        { key: 'reference', header: 'Reference', accessor: (r) => r.values.reference ?? '', cell: (r) => el('div', null, el('div', { text: r.values.reference ?? '(no reference)' }), el('div', { class: 'small muted', text: r.values.counterparty ?? '' })) },
        { key: 'amount', header: 'Amount', align: 'right', accessor: (r) => r.values.amountMinor ?? -1, cell: (r) => money(r.values.amountMinor, r.values.currency) },
        { key: 'source', header: 'Where it came from', accessor: (r) => `${r.source.file} ${r.source.row}`, cell: (r) => el('span', { class: 'small muted', text: `${r.source.file} row ${r.source.row}` }) },
      ],
      rows: out.records,
      groupBy: (r) => r.values.currency ?? 'no currency stated',
      subtotal: subtotalOf,
      onRow: showRow,
    });

    // A refusal that says the value could be a decimal point or a thousands separator is the one case a convention switch can
    // resolve, so it is collected here and the switch is offered only when such a row exists.
    const ambiguousRows = out.refusals.filter((f) => /could be a decimal point or a thousands separator/.test(String(f.reason ?? '')));
    const refusalRows = out.refusals.map((f) => el('tr', null,
      el('td', { text: `row ${f.row}` }),
      el('td', { text: f.key ?? 'line' }),
      el('td', null, el('code', { text: String(f.value ?? '') })),
      el('td', { text: f.reason })));

    clear(host).append(
      card('What was read',
        el('div', { class: 'stats' },
          el('div', { class: 'stat' }, el('div', { class: 'stat-n', text: String(read) }), el('div', { class: 'small muted', text: 'rows read' })),
          el('div', { class: 'stat' }, el('div', { class: 'stat-n', text: String(refused) }), el('div', { class: 'small muted', text: 'rows refused' })),
          el('div', { class: 'stat' }, el('div', { class: 'stat-n', text: String(total) }), el('div', { class: 'small muted', text: 'rows in the file' }))),
        el('p', { class: 'muted', text: refused ? `${refused} of ${total} rows could not be read exactly. ${HEADLINE}` : HEADLINE })),
      card('Total by currency, from the rows with an amount',
        ...(byCurrency.size ? [...byCurrency.entries()].map(([c, g]) => {
          // Every figure carries one check state and, when it is not verified, the reason in the same breath.
          const st = figureState({ contributed: g.contributed, silent: g.noAmount, refused: out.refusals.map((f) => f.row), currencyAssigned: c !== 'unknown', currency: c === 'unknown' ? null : c });
          return el('div', null,
            el('div', { class: 'kv-line' },
              el('strong', { text: g.contributed ? money(g.minor, c === 'unknown' ? null : c) : 'no amount read' }),
              el('span', { class: 'row-gap-inline' }, badge(st.state, st.state === 'verified' ? 'good' : st.state === 'unverified' ? 'warn' : 'bad'),
                el('span', { class: 'small muted', text: g.contributed === 1 ? '1 row with an amount' : `${g.contributed} rows with an amount` }))),
            el('p', { class: 'small muted', text: st.reason }));
        })
          : [empty('No amount could be read, so no total is given.')]),
        el('p', { class: 'small muted', text: contributionText() }),
        el('p', { class: 'small muted', text: `Rows refused are listed below and are in no total. File hash ${out.sha256.slice(0, 12)}...` })),
      // One-click switch (parent ruling, 22:38 and 01:07): when a value could be read either way, do not refuse the file and do
      // not guess. Say what the file writes and what this page reads, and put the other reading one click away, so the seller can
      // see both and choose. The page's convention is stated in the button itself, so nobody has to know what "locale" means.
      ambiguousRows.length ? card('Some amounts could be read two ways',
        el('p', { class: 'muted', text: `${heldRowsPhrase(ambiguousRows)} this page cannot read one way only, such as ${String(ambiguousRows[0].value ?? '').trim()}. This page reads ${state.locale === 'eu' ? 'comma decimals (10,00 means ten)' : 'dot decimals (10.00 means ten)'}. Nothing was guessed: those rows are held and are in no total.` }),
        el('div', { class: 'row-gap' },
          el('button', { class: 'btn', type: 'button', text: `Read this file with ${state.locale === 'eu' ? 'dot decimals (1.234 becomes 1.23)' : 'comma decimals (1,234 becomes 1234)'}`, onclick: () => { state.locale = state.locale === 'eu' ? 'us' : 'eu'; runRead(); } }),
          el('span', { class: 'small muted', text: 'The file is read again from the start with that reading, and nothing is kept from this one.' }))) : null,
      refused ? card('Rows this file refused, and why',
        el('table', { class: 'table' },
          el('thead', null, el('tr', null, el('th', { text: 'Where' }), el('th', { text: 'Column' }), el('th', { text: 'Value' }), el('th', { text: 'Why it was refused' }))),
          el('tbody', null, ...refusalRows))) : null,
      card('Records read', grid.node),
      card('The line behind a row', evidenceHost),
      out.limits.length ? card('What this reading could not check', ...out.limits.map((l) => el('p', { class: 'small muted', text: l }))) : null);
  };

  const onFile = async (file) => {
    const bytes = new Uint8Array(await file.arrayBuffer());
    state.file = { name: file.name, bytes };
    const text = new TextDecoder().decode(bytes);
    const first = text.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/).find((l) => l.trim() !== '') ?? '';
    const delim = [';', '\t', ',', '|'].map((d) => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
    const header = first.split(delim).map((h) => h.replace(/^"|"$/g, '').trim());
    state.mapping = {};
    renderMapping(header);
  };

  // Our own file control: the browser's default button and "No file chosen" belong to the browser, not to this page.
  const chosen = el('span', { class: 'file-name', text: 'No file chosen yet' });
  const input = el('input', { type: 'file', class: 'file-input', accept: '.csv,.tsv,.txt', onchange: (e) => { const f = e.target.files?.[0]; if (!f) return; chosen.textContent = f.name; sampleLoaded(); onFile(f); } });
  const picker = el('label', { class: 'file-pick' }, el('span', { class: 'file-pick-btn', text: 'Choose a file from this computer' }), chosen, input);
  const sampleNote = el('p', { class: 'small muted', text: 'A sample is a made-up invoice list, so the page can be walked with nothing prepared. It is not your data and says nothing about your money.' });
  // One state at a time: once a sample is loaded the offer becomes a reload, so nobody has to work out what is loaded.
  const sampleLoaded = () => { demo.textContent = 'Reload the sample file'; sampleNote.remove(); };
  const demo = el('button', { class: 'btn btn-quiet small', text: 'Or load a sample file', onclick: () => {
    state.file = { name: SAMPLE_NAME, bytes: new TextEncoder().encode(SAMPLE_TEXT), fromFixture: SAMPLE_PATH };
    chosen.textContent = state.file.name;
    sampleLoaded();
    renderMapping(DEMO_HEADER);
  } });

  renderEmpty();
  return { node: host, controls: el('div', null,
    el('div', { class: 'pick-row' }, picker),
    sampleNote,
    el('div', { class: 'pick-row' }, demo)),
    reset: renderEmpty,
    // A file chosen on another surface arrives here already chosen, so nobody picks the same file twice.
    load: (file) => { chosen.textContent = file.name; sampleLoaded(); onFile(file); } };
}

// The sample is the fixture, byte for byte (web/app/fixtures/vendor-invoices-2026-11.csv.js is generated from it and a test
// keeps them identical). A person who loads the sample and receives an evidence file must see the same file name and the
// same fingerprint in both, so there is no second copy to drift.
export const DEMO_HEADER = ['Invoice date', 'Invoice no', 'Vendor', 'Amount', 'Currency', 'Description'];

// Which rows are held, named by row number: a count alone leaves the seller hunting a 300k-row file by hand. The first five
// are listed and the rest are counted, so a file with thousands of ambiguous rows cannot flood the page.
function heldRowsPhrase(rows) {
  const nums = rows.map((f) => f?.row).filter((n) => Number.isInteger(n));
  if (!nums.length) return `${rows.length} ${rows.length === 1 ? 'row writes a number' : 'rows write numbers'}`;
  const shown = nums.slice(0, 5), rest = nums.length - shown.length;
  const one = nums.length === 1;
  const list = shown.length === 1 ? shown[0] : `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}`;
  return `${one ? 'Row' : 'Rows'} ${list}${rest > 0 ? ` (and ${rest} more)` : ''} ${one ? 'writes a number' : 'write numbers'}`;
}
