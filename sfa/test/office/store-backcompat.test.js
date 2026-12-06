// Old data keeps loading. The fixture beside this test was written by the store as it was before the invoice ledger existed: no
// `invoices` key on the value, two decision lines and two sign-off lines for client c1, and a verified chain. Whatever the store grows
// next, this file must still load clean, and its decision and sign-off lines must still match the log.
//
// It is a regression guard, not proof of anything new: it passes before the change and must pass after. If it ever fails, the change
// that broke it made an office's existing record unreadable, which is worse than any feature it added.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fromEntries, toEntries } from '../../src/office/store.js';
import { verifyChain } from '../../src/office/log.js';
import { standingOf } from '../../src/einvoice/ledger.js';

const entries = JSON.parse(readFileSync(new URL('./fixtures/store-pre-invoices.json', import.meta.url), 'utf8'));

test('BACKCOMPAT-1 a store written before the invoice ledger loads clean, and its decisions and sign-offs still verify', () => {
  assert.deepEqual(Object.keys(entries).sort(), ['clients/c1/decisions.jsonl', 'clients/c1/signoffs.jsonl', 'log.jsonl']);
  const store = fromEntries(entries, { mode: 'local' });
  assert.equal(verifyChain(store.log).ok, true, 'the old chain does not verify under the new code');
  assert.equal(store.decisions.c1.length, 2, 'the old decision lines did not load');
  assert.equal(store.signoffs.c1.length, 2, 'the old sign-off lines did not load');
  assert.equal(store.signoffs.c1.at(-1).state, 'signed_off');
  assert.deepEqual(store.decisions.c1.map((d) => d.action), ['accept', 'accept']);
  // Writing it back out must not lose or rename anything the old code wrote.
  const again = toEntries(store);
  for (const path of Object.keys(entries)) assert.equal(again[path], entries[path], 'the store did not write back ' + path + ' as it was read');
});

// The same rule for the build that wrote invoice lines before an attempt was named apart from the invoice number. Its lines carry no
// `attemptId`, and their hashes are what the log holds: the loader reads them by the number they name, keeps the exact shape they were
// written in so the hashes still match, and writes them back unchanged. An office that recorded invoices yesterday can open its record
// today.
const preAttempts = JSON.parse(readFileSync(new URL('./fixtures/store-pre-attempts.json', import.meta.url), 'utf8'));

test('BACKCOMPAT-2 a store written before an attempt was named apart from the invoice number loads clean and writes back as it was read', () => {
  assert.deepEqual(Object.keys(preAttempts).sort(), ['clients/c1/invoices.jsonl', 'log.jsonl']);
  const store = fromEntries(preAttempts, { mode: 'session' });
  assert.equal(verifyChain(store.log).ok, true, 'the old chain does not verify under the new code');
  assert.equal(store.invoices.c1.length, 3, 'the old invoice lines did not load');
  assert.deepEqual(store.invoices.c1.map((e) => e.to), ['received', 'validated', 'tracked']);
  assert.equal(standingOf(store.invoices.c1, 'A-2026-0001'), 'tracked', 'the old lines do not read as a tracked invoice');
  const again = toEntries(store);
  for (const path of Object.keys(preAttempts)) assert.equal(again[path], preAttempts[path], 'the store did not write back ' + path + ' as it was read');
});
