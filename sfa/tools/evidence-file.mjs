// Produce the evidence file from a run, then check the file against that same run. Prints what it examined and exits
// non-zero when the document and the run disagree or when nothing was examined, so a file that produced nothing cannot
// read as a pass.
//
// Usage: node tools/evidence-file.mjs [--out /downloads/evidence.html]
import { readFileSync, writeFileSync } from 'node:fs';
import { csvGeneric } from '../src/connectors/csv-generic.js';
import { buildMoneyEvidenceFile } from '../src/report/evidence-file.js';
import { formatMinor } from '../src/report/money.js';

const argv = process.argv.slice(2);
const out = (() => { const i = argv.indexOf('--out'); return i >= 0 && argv[i + 1] ? argv[i + 1] : '/downloads/evidence-vendor-invoices-2026-11.html'; })();
const FILE = 'fixtures/generic/vendor-invoices-2026-11.csv';
const bytes = new Uint8Array(readFileSync(FILE));
const result = csvGeneric.read(bytes, { date: 'Invoice date', amount: 'Amount', currency: 'Currency', reference: 'Invoice no', counterparty: 'Vendor' }, { name: FILE.split('/').pop(), locale: 'eu', dateFormat: 'YYYY-MM-DD' });
if (!result.ok) { console.error('the run refused the file:', result.reason); process.exit(1); }

const html = buildMoneyEvidenceFile({
  file: result.file, sha256: result.sha256, records: result.records, refusals: result.refusals,
  limits: result.limits, synthetic: true, period: 'November 2026', generatedAt: new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC',
});
writeFileSync(out, html);

// The engine's own figures, computed here from the same rows.
const totals = new Map();
for (const r of result.records) { if (r.values.amountMinor == null) continue; const c = r.values.currency ?? 'unknown'; totals.set(c, (totals.get(c) ?? 0) + r.values.amountMinor); }
const grouped = (minor, cur) => { const e = formatMinor(minor, cur); const [w, f] = e.split('.'); return `${w.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${f === undefined ? '' : '.' + f}${cur ? ' ' + cur : ''}`; };

let checks = 0; let bad = 0;
const mustContain = (needle, what) => { checks++; if (!html.includes(needle)) { bad++; console.error(`MISSING in the document: ${what} -> ${needle}`); } };
for (const [c, minor] of totals) mustContain(grouped(minor, c === 'unknown' ? null : c), `total for ${c}`);
mustContain(`<code>${result.sha256}</code>`, 'the file fingerprint');
mustContain(`${result.records.length + result.refusals.length}</td>`, 'rows in the file');
for (const r of result.refusals) mustContain(r.reason, `the reason for refused row ${r.row}`);
for (const l of result.limits) mustContain(l.slice(0, 40), 'a stated limit');
checks++; if (/<script/i.test(html) || /https?:\/\//i.test(html)) { bad++; console.error('the document reaches outside itself: a script or an absolute URL is present'); }

console.log(`rows in the file ${result.records.length + result.refusals.length}, read ${result.records.length}, refused ${result.refusals.length}`);
for (const [c, minor] of totals) console.log(`engine total ${c}: ${minor} minor units = ${grouped(minor, c)}`);
console.log(`document written: ${out} (${html.length} bytes)`);
console.log(`checked ${checks} facts, ${bad} disagreements`);
if (checks === 0) { console.error('examined nothing'); process.exit(1); }
if (bad) process.exit(1);
