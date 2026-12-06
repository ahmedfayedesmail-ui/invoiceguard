// Decision 6, the identity half: the person who confirms is the signed-in account, and the record keeps that name as it was at the time.
import test from 'node:test';
import assert from 'node:assert/strict';
import { identityFromSession, confirmationFor, NO_SESSION_TEXT } from '../../src/server/confirm-identity.js';

const session = { userKey: 'uk-1', orgId: 'o1' };
const org = () => ({ id: 'o1', users: [{ id: 'uk-1', name: 'Nour Haddad' }, { id: 'uk-2', name: 'Sara' }] });
const body = () => ({ settlementId: '9001', files: [{ index: 0, sha256: 'aa' }, { index: 1, sha256: 'bb' }], reason: 'Both files came from the same download.' });

test('CI-1 the identity is the account the session is bound to, with the name it has now', () => {
  const who = identityFromSession({ session, org: org() });
  assert.deepEqual(who, { accountId: 'uk-1', displayName: 'Nour Haddad' });
});

test('CI-2 a name typed into the request never becomes the identity', () => {
  const b = { ...body(), by: 'Nour Haddad', byName: 'Sara', accountId: 'uk-2' };
  const out = confirmationFor({ session, org: org(), body: b });
  assert.equal(out.ok, true);
  assert.deepEqual(out.confirmation.by, { accountId: 'uk-1', displayName: 'Nour Haddad' }, 'the body was allowed to say who confirmed');
  assert.equal('byName' in out.confirmation, false, 'the body smuggled a second name onto the confirmation');
});

test('CI-3 no verified session means no confirmation, not an anonymous one', () => {
  for (const s of [undefined, null, {}, { userKey: '' }, { userKey: '   ' }]) {
    const out = confirmationFor({ session: s, org: org(), body: body() });
    assert.equal(out.ok, false, 'a confirmation was built with no session: ' + JSON.stringify(s));
    assert.equal(out.code, 'no-session');
    assert.match(out.message, /signed-in account/);
    assert.equal(out.message, NO_SESSION_TEXT);
  }
});

test('CI-4 the name is a snapshot: a later rename leaves the recorded identity as it was', () => {
  const o = org();
  const out = confirmationFor({ session, org: o, body: body(), at: '2026-12-05T10:00:00Z' });
  const recorded = JSON.parse(JSON.stringify(out.confirmation.by));
  o.users[0].name = 'N. Haddad';
  o.users = o.users.filter((u) => u.id !== 'uk-1');
  assert.deepEqual(recorded, { accountId: 'uk-1', displayName: 'Nour Haddad' }, 'the record moved with the rename');
  assert.equal(recorded.accountId, 'uk-1', 'the account id is what makes the record readable after a rename');
});

test('CI-5 a session whose person is not in the organization still records the account, with no name invented', () => {
  const out = confirmationFor({ session: { userKey: 'uk-9', orgId: 'o1' }, org: org(), body: body() });
  assert.equal(out.ok, true);
  assert.deepEqual(out.confirmation.by, { accountId: 'uk-9', displayName: null });
});

test('CI-6 the confirmation carries the files the page named and the reason, and nothing else decides them', () => {
  const out = confirmationFor({ session, org: org(), body: { ...body(), reason: '  Both files came from the same download.  ' }, at: '2026-12-05T10:00:00Z' });
  assert.deepEqual(out.confirmation.files, [{ index: 0, sha256: 'aa' }, { index: 1, sha256: 'bb' }]);
  assert.equal(out.confirmation.reason, 'Both files came from the same download.');
  assert.equal(out.confirmation.at, '2026-12-05T10:00:00Z');
});
