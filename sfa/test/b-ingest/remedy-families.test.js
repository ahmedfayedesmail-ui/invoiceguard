// The next step attached to a refusal must be one that can change the outcome for that family of refusal. A re-download gives the same refusal
// for a zip we cannot read, so the archive family says what to do instead; and no remedy may name an environment it cannot see (browser tabs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { blindSpotsOf } from '../../src/report/blindspots.js';

const unlock = (error, extra = {}) => blindSpotsOf({ ok: false, error, message: 'x', ...extra })[0].whatWouldUnlockIt;

test('each refusal family gets the remedy that can change its outcome', () => {
  assert.match(unlock('ARCHIVE_TOO_LARGE'), /Unzip the file yourself and add the report files on their own/);
  assert.doesNotMatch(unlock('ARCHIVE_TOO_LARGE'), /Download the report again from Seller Central and upload it unchanged/);
  assert.match(unlock('RECORD_TOO_LARGE'), /longest line/);
  assert.match(unlock('ENCODING_JAPANESE'), /save it as UTF-8 text without changing anything else/);
  assert.doesNotMatch(unlock('ENCODING_JAPANESE'), /download the report again from Seller Central and upload it unchanged/i);
});

test('the memory remedies name no environment the sentence cannot see, and offer the marketplace split', () => {
  assert.doesNotMatch(unlock('MEMORY_EXHAUSTED'), /tabs/, 'a browser-only remedy was shown in desktop runs too');
  assert.match(unlock('MEMORY_EXHAUSTED'), /add fewer files in one run/);
  assert.match(unlock('MEMORY_ESTIMATE_TOO_HIGH'), /by marketplace when a single month is still too big/);
});

test('a report inside the zip that is over the per-file limit is not told to unzip itself', () => {
  const s = unlock('ARCHIVE_ENTRY_TOO_LARGE');
  assert.match(s, /by marketplace/, 'the one case with no smaller date range needs the marketplace split');
  assert.doesNotMatch(s, /Unzip the file yourself/, 'unzipping does not make a single oversized report smaller');
  assert.match(unlock('ARCHIVE_TOO_LARGE'), /Unzip the file yourself/, 'the rest of the archive family keeps the unzip remedy');
});

test('each archive code that the unzip remedy does not fit gets its own line', () => {
  assert.doesNotMatch(unlock('ARCHIVE_DAMAGED'), /Unzip the file yourself/, 'unzipping does not repair a damaged archive');
  assert.match(unlock('ARCHIVE_DAMAGED'), /Download the report again/);
  assert.match(unlock('ARCHIVE_ENCRYPTED'), /with the password/, 'the encrypted case needs the password named');
  assert.match(unlock('ARCHIVE_ENCRYPTED'), /not opened here/);
  assert.match(unlock('ARCHIVE_TOO_LARGE'), /Unzip the file yourself/, 'the rest of the archive family keeps the unzip remedy');
  assert.match(unlock('ARCHIVE_NO_REPORT'), /Unzip the file yourself/);
});
