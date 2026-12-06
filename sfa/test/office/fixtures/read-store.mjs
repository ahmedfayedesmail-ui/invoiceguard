// Read a store's workspace entries in a fresh process and print what it holds. Used by the ledger test to prove the record survives a
// restart: a ledger that lives only in memory is a list, not tracking.
import { readFileSync } from 'node:fs';
import { fromEntries } from '../../../src/office/store.js';
const entries = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const s = fromEntries(entries, { mode: 'session' });
console.log(JSON.stringify({ invoices: s.invoices, confirmations: s.confirmations, log: s.log.length, decisions: Object.keys(s.decisions).length, signoffs: Object.keys(s.signoffs).length }));
