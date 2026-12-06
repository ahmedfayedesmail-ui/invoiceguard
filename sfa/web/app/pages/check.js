// The check page: a settlement file in, the findings out with the money beside each one, and the evidence behind
// any finding one click away. Synthetic data is generated in the page so the capability can be walked end to end
// with nothing set up by hand.
import { el, card, badge, empty, spinner, clear } from '../components/dom.js';
import { createRunner } from '../../../src/runtime/client.js';
import { generate } from '../../../gen/generate.js';
import { evidencePack } from '../../../src/export.js';
import { RULE_LABELS } from '../../../src/engine/derive/coverage.js';

const runner = createRunner({ workerUrl: new URL('../../worker/audit.worker.js', import.meta.url).href });

const money = (v, cur) => (v == null || !cur ? '-' : new Intl.NumberFormat('en-GB', { style: 'currency', currency: cur }).format(v));

const STATE_KIND = { claimable: 'good', needs_review: 'warn', held: 'warn', not_claimable: 'bad' };

export async function render() {
  let report = null;
  let texts = [];
  let selected = null;

  const head = el('div', { class: 'page-head' },
    el('div', null, el('h1', { text: 'Check a settlement file' }),
      el('p', { text: 'Load a file, run the check, and read each finding with its money beside it. Every finding opens its own evidence. The demo file is generated in this page: no real seller data is used anywhere.' })),
    el('div', { class: 'small muted', text: 'Runs in this browser only' }));

  const tableHost = el('div');
  const sideHost = el('div');
  const statusLine = el('div', { class: 'small muted' });

  const showEmpty = () => {
    clear(tableHost).append(empty('No check has run yet. Load the demo file or choose your own settlement file.'));
    clear(sideHost).append(card('Evidence', el('p', { class: 'muted', text: 'Choose a finding to see the rows behind it.' })));
  };

  const pickRow = (f, row) => {
    selected = f;
    for (const tr of tableHost.querySelectorAll('tbody tr')) tr.setAttribute('aria-selected', String(tr === row));
    const pack = evidencePack(report, f, texts);
    clear(sideHost).append(card('Evidence',
      el('dl', { class: 'kv' },
        el('dt', { text: 'Rule' }), el('dd', { text: RULE_LABELS[f.rule] ?? 'Finding' }),
        el('dt', { text: 'State' }), el('dd', { text: String(f.claimState ?? '').replace(/_/g, ' ') }),
        el('dt', { text: 'Amount' }), el('dd', { text: money(f.money ?? f.extraMoney, f.currency) })),
      el('p', { class: 'small muted', text: f.title ?? '' }),
      el('pre', { class: 'evidence', text: pack.text || '(no rows stored for this finding)' })));
  };

  const renderTable = () => {
    const findings = report.findings ?? [];
    clear(tableHost);
    if (!findings.length) { tableHost.append(empty('The check found nothing to report in this file.')); return; }
    const rows = findings.map((f) => {
      const tr = el('tr', { tabindex: '0', 'aria-selected': 'false' },
        el('td', null, el('div', { text: RULE_LABELS[f.rule] ?? 'Finding' }), el('div', { class: 'small muted', text: f.title ?? '' })),
        el('td', null, badge(String(f.claimState ?? '').replace(/_/g, ' '), STATE_KIND[f.claimState])),
        el('td', { class: 'num', text: money(f.money ?? f.extraMoney, f.currency) }));
      const pick = () => pickRow(f, tr);
      tr.addEventListener('click', pick);
      tr.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
      return tr;
    });
    tableHost.append(el('table', { class: 'table' },
      el('thead', null, el('tr', null, el('th', { text: 'Finding' }), el('th', { text: 'State' }), el('th', { class: 'num', text: 'Amount' }))),
      el('tbody', null, ...rows)));
  };

  const run = async (input, label) => {
    clear(tableHost).append(spinner(`Checking ${label}...`));
    clear(sideHost);
    statusLine.textContent = '';
    const { promise } = runner.start(input, {});
    const res = await promise;
    if (!res.ok) {
      clear(tableHost).append(empty(res.message ?? 'The check did not run.'));
      return;
    }
    report = res.report;
    texts = input.settlements.map((s) => new TextDecoder().decode(s.bytes));
    renderTable();
    const n = (report.findings ?? []).length;
    statusLine.textContent = `${n} finding${n === 1 ? '' : 's'} in ${input.settlements.length} file${input.settlements.length === 1 ? '' : 's'}, checked in this browser.`;
  };

  const demo = el('button', { class: 'btn btn-primary', onclick: async () => {
    const g = generate({ seed: 7, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 1100 }, { kind: 'dim_inflate', sku: 'SYN-SKU-005', factor: 2 }] });
    const settlements = g.files.map((text, i) => ({ name: `synthetic-settlement-${i + 1}.txt`, bytes: new TextEncoder().encode(text).buffer }));
    await run({ settlements }, 'the demo file');
  } }, 'Load the demo file and check it');

  const picker = el('input', { type: 'file', multiple: true, accept: '.txt,.csv,.tsv', onchange: async (e) => {
    const files = [...(e.target.files ?? [])];
    if (!files.length) return;
    const settlements = await Promise.all(files.map(async (f) => ({ name: f.name, bytes: await f.arrayBuffer() })));
    await run({ settlements }, files.map((f) => f.name).join(', '));
  } });

  showEmpty();

  return el('div', null, head,
    el('div', { class: 'split' },
      el('div', null,
        card('Input', el('div', { class: 'card-head' }, demo, picker), statusLine, tableHost),
      ),
      sideHost));
}
