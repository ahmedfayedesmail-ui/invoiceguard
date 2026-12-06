// A settlement confirmation as office state: written through the store's single door, covered by the chain, read back in a process
// that shares nothing with the one that wrote it, and refused when the line no longer matches the log.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createOrg, addUser, addClient, grantRole } from '../../src/office/permissions.js';
import { createStore, recordConfirmation, toEntries, fromEntries, StoreIntegrityError } from '../../src/office/store.js';
import { verifyChain } from '../../src/office/log.js';
import { stateOf } from '../../src/office/confirmations.js';

const AT = '2026-12-05T11:00:00.000Z';
const READER = fileURLToPath(new URL('./fixtures/read-store.mjs', import.meta.url));
const FILES = [{ index: 0, sha256: 'aa'.repeat(32) }, { index: 1, sha256: 'bb'.repeat(32) }];

const setup = () => {
  const org = createOrg({ id: 'org1', name: 'Haddad Trading' });
  addUser(org, { id: 'u-owner', name: 'owner' });
  addClient(org, { id: 'c1', name: 'Alpha' });
  grantRole(org, 'u-owner', 'org_admin', { level: 'org' });
  return { org, auth: { org, userId: 'u-owner' } };
};

// Weak point (b) from red team pass 2: src/server/admin-ui.js replays stored lines to the engine with mayConfirm: true, which is only honest
// because this store refuses every line whose author lacks the approve right. So the flag is not a second rights check and is not described
// as one; the property that makes it truthful is pinned here - a session without the right writes nothing, so there is no line to replay.
test('CONFIRM-STORE-2 a session without the approve right records no confirmation, so no line exists for a replay to unlock', () => {
  const { org } = setup();
  addUser(org, { id: 'u-prep', name: 'preparer' });
  grantRole(org, 'u-prep', 'accountant', { level: 'client', id: 'c1' });
  const store = createStore();
  assert.throws(() => recordConfirmation(store, { clientId: 'c1', settlementId: 's-1', action: 'confirm', files: FILES, reason: 'these are the whole settlement', at: AT, auth: { org, userId: 'u-prep' } }),
    /No role of this user grants that action/, 'a session without the approve right recorded a confirmation');
  assert.ok(typeof store.confirmations === 'object' && store.confirmations !== null, 'shape: store.confirmations is a real object, so a missing key is a missing key'); assert.equal(store.confirmations.c1, undefined, 'a refused confirmation left a line for a replay to unlock');
});

test('CONFIRM-STORE-1 a confirmation is a write: it needs a session, it names the signed-in person, and the chain covers it', () => {
  const { auth } = setup();
  let store = createStore();
  const denied = recordConfirmation(store, { clientId: 'c1', settlementId: 's-1', action: 'confirm', files: FILES, reason: 'these are the whole settlement', at: AT });
  assert.ok(typeof denied.confirmations === 'object' && denied.confirmations !== null, 'shape: denied.confirmations is a real object, so a missing key is a missing key'); assert.equal(denied.confirmations.c1, undefined, 'a write with no session changed the confirmation record');
  assert.equal(denied.log.at(-1).event, 'permission_denied');
  store = recordConfirmation(denied, { clientId: 'c1', settlementId: 's-1', action: 'confirm', files: FILES, reason: 'these are the whole settlement', at: AT, auth });
  assert.equal(store.confirmations.c1.length, 1);
  assert.deepEqual(store.confirmations.c1[0].by, { accountId: 'u-owner', displayName: 'owner' });
  assert.deepEqual(store.confirmations.c1[0].files.map((f) => f.sha256), ['aa'.repeat(32), 'bb'.repeat(32)]);
  assert.equal(store.log.at(-1).event, 'confirmation');
  assert.equal(store.log.at(-1).detail.settlementId, 's-1');
  assert.equal(verifyChain(store.log).ok, true, 'the chain does not verify after a confirmation');
  assert.throws(() => recordConfirmation(store, { clientId: 'c1', settlementId: 's-1', action: 'confirm', files: FILES, reason: 'again', at: AT, auth }), /already confirmed/);
  const withdrawn = recordConfirmation(store, { clientId: 'c1', settlementId: 's-1', action: 'withdraw', reason: 'wrong file set', at: AT, auth });
  assert.equal(withdrawn.confirmations.c1.length, 2);
  assert.equal(stateOf(withdrawn.confirmations.c1, 's-1'), null, 'a withdrawal did not take the confirmation out of force');
  assert.equal(withdrawn.confirmations.c1[0].action, 'confirm', 'the confirmation was erased instead of withdrawn');
  assert.throws(() => recordConfirmation(withdrawn, { clientId: 'c1', settlementId: 's-1', action: 'withdraw', reason: 'again', at: AT, auth }), /no confirmation/);
});

test('CONFIRM-STORE-2 the record survives a restart: a fresh process reads it back and the chain verifies there too', () => {
  const { auth } = setup();
  let store = createStore();
  store = recordConfirmation(store, { clientId: 'c1', settlementId: 's-1', action: 'confirm', files: FILES, reason: 'these are the whole settlement', at: AT, auth });
  const entries = toEntries(store);
  assert.ok(entries['clients/c1/confirmations.jsonl'], 'the confirmation was not written to the workspace entries');
  const dir = mkdtempSync(join(tmpdir(), 'sfa-conf-'));
  const path = join(dir, 'store.json');
  writeFileSync(path, JSON.stringify(entries));
  const out = JSON.parse(execFileSync(process.execPath, [READER, path], { encoding: 'utf8' }));
  assert.equal(out.log, 1, 'the fresh process did not see the confirmation log entry');
  assert.equal(out.confirmations.c1.length, 1);
  assert.equal(out.confirmations.c1[0].by.displayName, 'owner');
  const back = fromEntries(entries, { mode: 'session' });
  assert.deepEqual(back.confirmations, store.confirmations);
  assert.equal(verifyChain(back.log).ok, true);
});

test('CONFIRM-STORE-3 a tampered confirmation fails the load instead of loading quietly', () => {
  const { auth } = setup();
  let store = createStore();
  store = recordConfirmation(store, { clientId: 'c1', settlementId: 's-1', action: 'confirm', files: FILES, reason: 'these are the whole settlement', at: AT, auth });
  const entries = toEntries(store);
  const line = entries['clients/c1/confirmations.jsonl'];
  const changed = { ...entries, 'clients/c1/confirmations.jsonl': line.replace('these are the whole settlement', 'a different reason') };
  assert.throws(() => fromEntries(changed, { mode: 'session' }), StoreIntegrityError, 'a changed confirmation loaded as if nothing happened');
  const dropped = { ...entries, 'clients/c1/confirmations.jsonl': '' };
  assert.throws(() => fromEntries(dropped, { mode: 'session' }), StoreIntegrityError, 'a dropped confirmation line loaded as if nothing happened');
});
