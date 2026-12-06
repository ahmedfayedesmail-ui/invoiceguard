// Proves the boundary on a file that is not Amazon-shaped and has nothing to do with fees: a vendor invoice list.
// Prints how many rows it read, how many it refused and why, and the provenance of the first record.
import { readFileSync } from 'node:fs';
import { csvGeneric } from '../src/connectors/csv-generic.js';
import { createRegistry } from '../src/connectors/contract.js';

const path = process.argv[2] ?? new URL('../fixtures/generic/vendor-invoices-2026-11.csv', import.meta.url).pathname;
const bytes = readFileSync(path);
const registry = createRegistry([csvGeneric]);
const claim = registry.forFile(bytes);
if (!claim.connector) { console.error('no connector claimed the file:', claim.why); process.exit(1); }
const out = claim.connector.read(bytes, { date: 'Invoice date', amount: 'Amount', currency: 'Currency', reference: 'Invoice no', counterparty: 'Vendor', description: 'Description' }, { name: path.split('/').pop(), locale: 'eu', dateFormat: 'YYYY-MM-DD' });
if (!out.ok) { console.error('refused:', out.reason); process.exit(1); }
console.log(`connector: ${claim.connector.id} ${claim.connector.version} (${claim.why})`);
console.log(`file: ${out.file} sha256 ${out.sha256.slice(0, 16)}... delimiter ${JSON.stringify(out.delimiter)}`);
console.log(`rows read: ${out.records.length}, rows refused: ${out.refusals.length}`);
for (const r of out.refusals) console.log(`  refused row ${r.row} column ${r.key}: ${JSON.stringify(r.value)} - ${r.reason}`);
for (const l of out.limits) console.log(`  limit: ${l}`);
const first = out.records[0];
if (first) console.log(`first record: ${JSON.stringify({ day: first.values.day, amountMinor: first.values.amountMinor, currency: first.values.currency, reference: first.values.reference, source: first.source })}`);
const total = out.records.reduce((a, r) => a + (r.values.amountMinor ?? 0), 0);
console.log(`sum of the rows that were read, in minor units: ${total} (rows with an unknown amount contribute nothing and are counted separately)`);
