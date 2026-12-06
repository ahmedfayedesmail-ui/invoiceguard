// The e-invoice tracking ledger as office state: written through the store's single door, covered by the chain, and read back in a
// process that shares nothing with the one that wrote it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createOrg, addUser, addClient, grantRole } from '../../src/office/permissions.js';
import { createStore, recordInvoice, toEntries, fromEntries, StoreIntegrityError } from '../../src/office/store.js';
import { verifyChain } from '../../src/office/log.js';

const AT = '2026-12-05T10:00:00.000Z';
const READER = fileURLToPath(new URL('./fixtures/read-store.mjs', import.meta.url));

const setup = () => {
  const org = createOrg({ id: 'org1', name: 'Haddad Trading' });
  addUser(org, { id: 'u-owner', name: 'owner' });
  addClient(org, { id: 'c1', name: 'Alpha' });
  grantRole(org, 'u-owner', 'org_admin', { level: 'org' });
  return { org, auth: { org, userId: 'u-owner' } };
};

test('INV-LEDGER-1 a state change is a write: it needs a session, it names the signed-in person, and the chain covers it', () => {
  const { org, auth } = setup();
  let store = createStore();
  // A write with no session is a refusal the store records, not a throw and not a bypass: the ledger is untouched and the refusal is in the log.
  const denied = recordInvoice(store, { clientId: 'c1', invoiceId: 'inv-1', to: 'received', at: AT });
  assert.ok(typeof denied.invoices === 'object' && denied.invoices !== null, 'shape: denied.invoices is a real object, so a missing key is a missing key'); assert.equal(denied.invoices.c1, undefined, 'a write with no session changed the ledger');
  assert.equal(denied.log.at(-1).event, 'permission_denied', 'the refusal was not recorded');
  assert.equal(denied.log.at(-1).detail.rule, 'no-session');
  store = recordInvoice(store, { clientId: 'c1', invoiceId: 'inv-1', to: 'received', at: AT, auth });
  store = recordInvoice(store, { clientId: 'c1', invoiceId: 'inv-1', to: 'validated', at: AT, auth });
  store = recordInvoice(store, { clientId: 'c1', invoiceId: 'inv-1', to: 'tracked', at: AT, auth });
  assert.equal(store.invoices.c1.length, 3);
  assert.deepEqual(store.invoices.c1.map((e) => e.to), ['received', 'validated', 'tracked']);
  assert.deepEqual(store.invoices.c1[0].by, { accountId: 'u-owner', displayName: 'owner' });
  assert.equal(verifyChain(store.log).ok, true, 'the chain does not verify after an invoice entry');
  assert.deepEqual(store.log.map((e) => e.event), ['invoice', 'invoice', 'invoice']);
  assert.equal(store.log[1].detail.from, 'received');
  assert.equal(store.log[1].detail.to, 'validated');
  // A transition the ledger does not have is refused, and the store is left as it was.
  assert.throws(() => recordInvoice(store, { clientId: 'c1', invoiceId: 'inv-1', to: 'validated', at: AT, auth }), /cannot become/);
  assert.equal(store.invoices.c1.length, 3);
  // A refusal needs its reason, and the identity comes from the session, not from the payload.
  const fresh = createStore();
  const refused = recordInvoice(fresh, { clientId: 'c1', invoiceId: 'inv-3', to: 'received', at: AT, auth });
  assert.throws(() => recordInvoice(refused, { clientId: 'c1', invoiceId: 'inv-3', to: 'refused', at: AT, auth }), /reason/);
  const withReason = recordInvoice(refused, { clientId: 'c1', invoiceId: 'inv-3', to: 'refused', at: AT, auth, reason: 'MISSING_TAX_ID', code: 'MISSING_TAX_ID' });
  assert.equal(withReason.invoices.c1.at(-1).code, 'MISSING_TAX_ID');
  assert.equal(withReason.log.at(-1).detail.code, 'MISSING_TAX_ID');
});

test('INV-LEDGER-2 the ledger survives a restart: a fresh process reads the entries back and the chain verifies there too', () => {
  const { auth } = setup();
  let store = createStore();
  store = recordInvoice(store, { clientId: 'c1', invoiceId: 'inv-1', to: 'received', at: AT, auth });
  store = recordInvoice(store, { clientId: 'c1', invoiceId: 'inv-1', to: 'validated', at: AT, auth });
  store = recordInvoice(store, { clientId: 'c1', invoiceId: 'inv-1', to: 'tracked', at: AT, auth });
  const entries = toEntries(store);
  assert.ok(entries['clients/c1/invoices.jsonl'], 'the ledger was not written to the workspace entries');
  const dir = mkdtempSync(join(tmpdir(), 'sfa-ledger-'));
  const path = join(dir, 'store.json');
  writeFileSync(path, JSON.stringify(entries));
  // A different process, a different module graph, nothing shared but the file.
  const out = JSON.parse(execFileSync(process.execPath, [READER, path], { encoding: 'utf8' }));
  assert.equal(out.log, 3, 'the fresh process did not see every log entry');
  assert.deepEqual(out.invoices.c1.map((e) => e.to), ['received', 'validated', 'tracked']);
  assert.deepEqual(out.invoices.c1[0].by, { accountId: 'u-owner', displayName: 'owner' });
  // And the same process that wrote it loads it back to the same value.
  const back = fromEntries(entries, { mode: 'session' });
  assert.deepEqual(back.invoices, store.invoices);
  assert.equal(verifyChain(back.log).ok, true);
});

test('INV-LEDGER-3 a tampered ledger line fails the load instead of loading quietly', () => {
  const { auth } = setup();
  let store = createStore();
  store = recordInvoice(store, { clientId: 'c1', invoiceId: 'inv-1', to: 'received', at: AT, auth });
  store = recordInvoice(store, { clientId: 'c1', invoiceId: 'inv-1', to: 'validated', at: AT, auth });
  const entries = toEntries(store);
  const lines = entries['clients/c1/invoices.jsonl'].trim().split('\n');
  const tampered = { ...entries, 'clients/c1/invoices.jsonl': lines[0].replace('"received"', '"tracked"') + '\n' + lines[1] + '\n' };
  assert.throws(() => fromEntries(tampered, { mode: 'session' }), StoreIntegrityError, 'a changed state loaded as if nothing happened');
  const dropped = { ...entries, 'clients/c1/invoices.jsonl': lines[1] + '\n' };
  assert.throws(() => fromEntries(dropped, { mode: 'session' }), StoreIntegrityError, 'a dropped line loaded as if nothing happened');
  const noLog = { ...entries, 'log.jsonl': entries['log.jsonl'].trim().split('\n')[0] + '\n' };
  assert.throws(() => fromEntries(noLog, { mode: 'session' }), StoreIntegrityError);
});
