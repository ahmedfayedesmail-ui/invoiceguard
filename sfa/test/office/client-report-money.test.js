// The client report is the one page a client reads, so every sentence in it that talks about a figure, a total or a check has to be true
// of the rows under it. These guards are the same class as MONEY-SUMMARY and STANDS on the client page, run over the renderer the page
// will use: a summary line may not contradict its rows, may not claim a check the record does not carry, and may not state a figure or a
// total the record does not hold. Each one failed on the renderer as it stood.
import test from 'node:test';
import assert from 'node:assert/strict';
import { renderClientReport } from '../../src/office/client-report.js';

const row = (over = {}) => ({
  no: 'F-001', id: 'f1', rule: 'D7', sku: 'SYN-SKU-002', title: 'a fee appeared', state: 'unverified_file', held: true,
  cur: 'GBP', figText: null, why: 'held file: no figure is given', confidence: 'high', formula: 'f', doesNotProve: 'd',
  disposition: 'open', stale: false, nextText: 'n', cited: [], total: 0, stored: 0, sourceLines: [], reasons: [], ...over,
});
const model = (over = {}) => ({
  firmName: 'Haddad Trading', clientId: 'c1', clientLabel: 'Split Ltd', periodId: 'p1', periodLabel: '2024-10-09..2024-10-09',
  runId: 'run-1', toolVersion: '0.0.1', identity: 'packet-1', generatedAt: '2026-12-05T00:00:00.000Z', signState: 'draft',
  lanes: [], rows: [], notChecked: [{ subject: 'Fee Preview', reason: 'no Fee Preview file was supplied' }], ...over,
});

test('CR-MONEY-1 a held row that carries the figure the check recorded is not described as showing no figure', () => {
  // The packet gives a held row no figure at all; the app's record does record one (GBP 0.41 held). The renderer must say what is
  // true of the rows it is given, so the sentence is chosen from them, not fixed in advance.
  const html = renderClientReport(model({ rows: [row({ figText: '0.41' })] }));
  assert.doesNotMatch(html, /Held items show no figure/, 'the page says held items show no figure while a held row shows one');
  assert.match(html, /0\.41 GBP/, 'the held row figure is not on the page');
});

test('CR-MONEY-2 the currencies line names every currency a row carries, even with no figure lines', () => {
  const html = renderClientReport(model({ rows: [row()] }));
  assert.doesNotMatch(html, /Currencies in this report: none/, 'the header says there is no currency while a row carries one');
  assert.match(html, /Currencies in this report: GBP/, 'the header does not name the currency the rows carry');
});

test('CR-MONEY-3 the estimates note appears only when an estimate is in the report', () => {
  const html = renderClientReport(model({ rows: [row()] }));
  assert.doesNotMatch(html, /Estimates are listed separately/, 'the page says estimates are listed separately when there is none');
  const withEst = renderClientReport(model({ rows: [row({ state: 'estimate_only', held: false, figText: '5.00' })] }));
  assert.match(withEst, /Estimates are listed separately/, 'the page drops the estimates note when an estimate is present');
});

test('CR-MONEY-4 with no figure lines the page does not claim the rows carry no figure', () => {
  const html = renderClientReport(model({ rows: [row({ state: 'needs_review', held: false, figText: '12.34' })] }));
  assert.doesNotMatch(html, /carry no figure of their own/, 'the page says the items carry no figure while a row shows one');
});

test('CR-MONEY-5 a clean period with no recorded counts does not say it read zero files', () => {
  const html = renderClientReport(model({ clean: true, rows: [], lanes: [] }));
  assert.doesNotMatch(html, /read 0 settlement files/, 'the page invents a count of zero files the record does not carry');
});

test('CR-MONEY-6 who recorded a decision is stated from the caller, not as a fixed "there is no login"', () => {
  const html = renderClientReport(model({ rows: [row()], authNote: 'Decisions and sign-offs name the account that recorded them; each was recorded by a signed-in person.' }));
  assert.match(html, /name the account that recorded them/, 'the page does not use the sentence the caller supplies about who recorded a decision');
  assert.doesNotMatch(html, /there is no login/, 'the page still says there is no login, which is false in the app that shows it');
});
