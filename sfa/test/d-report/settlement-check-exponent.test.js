// Currency exponent in the check card: whole yen for JPY, three decimals for KWD, never a rounded figure the file did not state. SYNTHETIC data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { settlementChecks } from '../../src/report/settlement-check.js';
import { formatMinor } from '../../src/report/money.js';
import { file, sale, fee } from '../h-contract-scc/gen.js';

const card = async (currency, total, ...amts) => (await settlementChecks({ files: [{ index: 0, text: file({ total, currency, rows: amts.map((a, i) => sale(i + 1, a)) }) }] }))[0];
const cat = (c, key = 'item_price') => c.categories.find((k) => k.key === key);

test('EX-1 JPY: whole yen, minor equals the yen, displays without decimals, ties yes', async () => {
  const c = await card('JPY', '1500', '1000', '500');
  assert.equal(cat(c).minor, 1500); assert.equal(formatMinor(cat(c).minor, 'JPY'), '1500');
  assert.equal(c.ties.status, 'yes'); assert.equal(c.ties.statedMinor, 1500);
});
test('EX-2 JPY "1000.50" is NOT turned into 1001: the total is unavailable (fail-closed) and ties is unknown', async () => {
  const c = await card('JPY', '1000.50', '1000.50');
  assert.deepEqual([cat(c).minor, cat(c).unsafe, cat(c).count], [null, true, 1]);
  assert.equal(c.ties.status, 'unknown'); assert.equal(c.ties.computedMinor, null); assert.equal(c.ties.statedMinor, null);
  assert.match(c.headline.text, /^[1-9]\d* lines? needs? a human$|^checks passed$/);
  assert.doesNotMatch(JSON.stringify(c), /\b1001\b/);
});
test('EX-3 KWD: three decimals are the currency precision and tie exactly (wave-2 reader fix); a fourth decimal fails closed instead of showing a figure the file did not state', async () => {
  const c = await card('KWD', '1234.50', '1234.50');
  assert.equal(cat(c).minor, 1234500); assert.equal(formatMinor(1234500, 'KWD'), '1234.500'); assert.equal(c.ties.status, 'yes');
  const exact = await card('KWD', '1234.567', '1234.567');
  assert.equal(cat(exact).minor, 1234567, 'KWD keeps its third decimal: the reader no longer cuts it to the cent');
  assert.equal(exact.ties.status, 'yes'); assert.equal(exact.ties.computedMinor, 1234567); assert.equal(exact.ties.statedMinor, 1234567);
  const d = await card('KWD', '1234.5678', '1234.5678');
  assert.deepEqual([cat(d).minor, cat(d).unsafe], [null, true]); assert.equal(d.ties.status, 'unknown'); assert.match(d.ties.reason, /decimal places/);
  assert.ok(d.checks.some((k) => k.id === 'amount_precision' && k.status === 'needs_human'));
  assert.match(d.ties.reason, /original amounts stay on their rows/);
  assert.doesNotMatch(JSON.stringify(d.categories) + JSON.stringify(d.ties), /1234568|1234\.568\b/);
  assert.equal((await card('KWD', '1.234', '1.234')).status, 'not_read');
});
test('EX-4 EUR (default 2) is unchanged: 10.10 is 1010, 10.0051 is not rounded to 1001', async () => {
  const c = await card('EUR', '10.10', '10.10'); assert.equal(cat(c).minor, 1010); assert.equal(c.ties.status, 'yes');
  const d = await card('EUR', '10.0051', '10.0051'); assert.equal(cat(d).minor, null); assert.equal(d.ties.status, 'unknown');
});
test('EX-5 negative values keep their sign and exactness (JPY -1000, KWD -1234.50, EUR -0.01)', async () => {
  assert.equal(cat(await card('JPY', '-1000', '-1000')).minor, -1000);
  assert.equal(cat(await card('KWD', '-1234.50', '-1234.50')).minor, -1234500);
  assert.equal(cat(await card('EUR', '-0.01', '-0.01')).minor, -1);
  assert.equal(cat(await card('JPY', '-1000.5', '-1000.5')).minor, null);
});
test('EX-6 huge values fail closed with a count, never a rounded number', async () => {
  const c = await card('EUR', '90071992547409.93', '90071992547409.93', '1.00');
  assert.equal(cat(c).minor, null); assert.equal(cat(c).unsafe, true); assert.equal(cat(c).count, 2);
  assert.equal(c.ties.status, 'unknown');
  const j = await card('JPY', '9007199254740993', '9007199254740993');
  assert.equal(cat(j).minor, null); assert.equal(j.ties.status, 'unknown');
});
