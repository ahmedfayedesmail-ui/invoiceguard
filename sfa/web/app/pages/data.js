// The Data Intelligence page: a file in, records with provenance out, refusals in the open. The stage itself is a
// component, so the first vertical slice can mount it as its input step.
import { el, card } from '../components/dom.js';
import { createDataStage } from '../components/data-stage.js';
import { setNavCount } from '../components/shell.js';
import { recordImport, importTotals, takePendingFile } from '../model/imports.js';

export function render() {
  const stage = createDataStage({
    onCounts: ({ refused }) => setNavCount('sources', refused),
    onRead: (r) => { recordImport(r); setNavCount('sources', importTotals().files); },
  });
  const pending = takePendingFile();
  const node = el('div', { class: 'wide' },
    el('div', { class: 'page-head' },
      el('div', null,
        el('h1', { text: 'Load data' }),
        el('p', { text: 'Bring a delimited file from any system and choose which column is the date, which is the amount and which is the currency. Nothing is assumed from a header name, and nothing unreadable becomes a number.' }))),
    card('Choose a file', stage.controls),
    stage.node);
  if (pending) queueMicrotask(() => stage.load(pending));
  return node;
}
