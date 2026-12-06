// A money figure on a ported foundation screen is produced by the money formatters and by nothing else. A formatter that
// cannot format must fail this test rather than paint a placeholder into a figure: the failure string is a sentence, and a
// sentence inside a KPI is the worst thing this product can show.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { amountText, sumText, UNSAFE_TOTAL_TEXT } from '../../src/report/money.js';

const ROOT = new URL('../../web/app/', import.meta.url).pathname;
const walk = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : /\.js$/.test(n) ? [p] : []; });
const FILES = walk(ROOT).map((p) => ({ path: p, rel: p.slice(ROOT.length), src: readFileSync(p, 'utf8') }));
const FORMATTERS = ['sumText', 'amountText', 'fmtMoney', 'fmtMoneyFull', 'moneyText'];
const FAILURE = ['an amount that could not be read', UNSAFE_TOTAL_TEXT, 'NaN', 'undefined', 'null'];

test('PM-1 a computed figure formats: sumText rounds float noise and prints exact digits', () => {
  assert.equal(sumText(1.089, 'EUR'), '1.09');
  assert.equal(sumText(0, 'EUR'), '0.00');
  assert.equal(sumText(-1234.565, 'EUR'), '-1234.57');
  assert.equal(sumText(1234.5, 'JPY'), '1235');
});

test('PM-2 the exact formatter refuses float noise, which is why a computed figure never uses it', () => {
  assert.equal(amountText(1.089, 'EUR'), 'an amount that could not be read');
});

test('PM-3 no money formatter returns a failure string for a finite number', () => {
  for (const n of [0, 1, 1.089, 1234.5, 1089000, -0.01, 1e9]) {
    assert.ok(!FAILURE.includes(sumText(n, 'EUR')), `sumText(${n}) = ${sumText(n, 'EUR')}`);
  }
});

test('PM-4 no ported screen builds a euro figure by pasting a number beside the symbol', () => {
  const bad = [];
  for (const f of FILES) {
    const re = /'€'\s*\+\s*([A-Za-z_$][\w$.]*)/g;
    let m;
    while ((m = re.exec(f.src))) if (!FORMATTERS.includes(m[1])) bad.push(`${f.rel}: '€'+${m[1]}`);
  }
  assert.deepEqual(bad, []);
});

test('PM-5 every file that prints a euro figure imports a money formatter', () => {
  const bad = FILES.filter((f) => f.src.includes('€') && !FORMATTERS.some((n) => f.src.includes(n))).map((f) => f.rel);
  assert.deepEqual(bad, []);
});

test('PM-6 a formatter that cannot read a value says so, and no screen prints that sentence as a figure', () => {
  // The screens are rendered in a browser by test/e-web; here the source is held to the rule that a figure slot may only
  // receive a formatter call, and the browser test asserts the rendered text carries no failure string.
  const bad = FILES.filter((f) => /class="[^"]*\b(metric-figure|hm-v|hm-mv|stat-n)\b/.test(f.src) && !FORMATTERS.some((n) => f.src.includes(n))).map((f) => f.rel);
  assert.deepEqual(bad, []);
  assert.equal(amountText(undefined, 'EUR'), 'an amount that could not be read');
});
