// The generic delimited-text connector. It knows nothing about fees, marketplaces or any industry: it knows a header row,
// a delimiter, and the columns the caller declares. It is the proof that the Core can take a source it has never seen.
import { readTable } from './tabular.js';

export const csvGeneric = {
  id: 'csv-generic',
  version: '1.0.0',
  label: 'Delimited text (CSV, TSV)',

  /** A file claims to be delimited text when it is text with at least one separator on its first non-empty line. */
  detect(bytes) {
    const text = typeof bytes === 'string' ? bytes : new TextDecoder().decode(bytes ?? new Uint8Array());
    const first = text.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/).find((l) => l.trim() !== '');
    if (!first) return { matched: false, confidence: 0, why: 'the file has no non-empty line' };
    const seps = [',', ';', '\t', '|'].map((d) => (first.split(d).length - 1));
    const best = Math.max(...seps);
    if (best < 1) return { matched: false, confidence: 0, why: 'the first line has no separator, so it is not delimited text' };
    return { matched: true, confidence: 0.5 + Math.min(best, 5) / 20, why: `${best} ${best === 1 ? 'separator' : 'separators'} on the first line` };
  },

  /** What the connector needs from a file. A caller supplies a mapping from these keys to a header name. */
  columns() {
    return [
      { key: 'date', required: true, type: 'date', example: '2026-11-03' },
      { key: 'amount', required: true, type: 'money', example: '1.234,56' },
      { key: 'currency', required: false, type: 'text', example: 'EUR' },
      { key: 'reference', required: false, type: 'text', example: 'INV-2026-0042' },
      { key: 'counterparty', required: false, type: 'text', example: 'Northwind Supplies' },
      { key: 'description', required: false, type: 'text', example: 'Monthly service' },
    ];
  },

  read(bytes, mapping, opts = {}) {
    const text = typeof bytes === 'string' ? bytes : new TextDecoder().decode(bytes ?? new Uint8Array());
    return readTable({ name: opts.name ?? 'unnamed', text, mapping, locale: opts.locale ?? 'eu', dateFormat: opts.dateFormat ?? 'YYYY-MM-DD', currency: opts.currency ?? null, delimiter: opts.delimiter ?? null });
  },

  /** Records become process events when the caller has a case, an activity and a time. Delimited text has no activity. */
  events() { return []; },

  /** No rules: a generic source declares none. Rules belong to the connector that understands the domain. */
  rules() { return []; },

  /** The only place a name from one source may appear. This connector names nothing. */
  vocabulary() { return { labels: {}, categories: {} }; },
};

export default csvGeneric;
