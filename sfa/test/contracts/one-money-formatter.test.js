// Money is shown by one formatter (src/report/money.js amountText / formatMinor): ISO exponent, exact string, no float display.
// A toFixed in src or web is allowed only where the number is not an amount of money, and each of those is listed here with its reason.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { amountText } from '../../src/report/money.js';
const ROOT = new URL('../../', import.meta.url).pathname;
const walk = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : /\.(m?js)$/.test(n) ? [p] : []; });
// file (relative) -> how many toFixed it may hold, and why none of them is money shown to a person
const ALLOWED = {
  
  'src/report/settlement-check.js': [1, 'exponent-aware integer conversion, not display'],
  'src/oversize/lookup.js': [1, 'a lookup key, not an amount'],
  'src/workspace/workspace.js': [1, 'megabytes'], 'src/runtime/budget.js': [1, 'megabytes'], 'src/ingest/settlement.js': [1, 'megabytes'],
  'src/ingest/stream-settlement.js': [3, 'megabytes'], 'src/ingest/archive.js': [1, 'megabytes'], 'web/ui/dom.js': [1, 'bytes'],
  'src/engine/derive/load.js': [2, 'megabytes in one refusal; the set-gap arithmetic compared to 0.01, not shown'],
  'src/engine/derive/coverage.js': [1, 'a count of rows, not an amount'],
  'src/engine/shared.js': [1, 'fmtLevel: a per-unit fee level that may carry more than two decimals'],
  'src/report/limits.js': [1, 'a tolerance setting, not an amount'],
  'web/app.js': [1, 'a package weight in the declared-sizes file'],
  'src/server/admin-ui.js': [1, 'a comment explaining why toFixed is not used'],
  'web/app/pages/process-evidence.js': [6, 'spans of days and hours, a share of orders as a percentage, and a path share; no amount of money is formatted on that page'],
  'web/app/pages/process.js': [29, 'graph geometry: bezier path coordinates and label offsets in SVG user units, percentages of cases, and a model confidence score; every amount on the page is formatted by amountText'],
  'web/app/components/ui.js': [28, 'chart geometry: sparkline and trend coordinates, bar widths and heat shares in user units; no amount of money is drawn here'],
  'web/app/pages/findings.js': [1, 'a share of cases as a percentage; every amount of money on the page is formatted by moneyDisplay'],
  'web/app/model/synthetic.js': [3, 'spans of days and hours, and a share as a percentage; the model formats money through amountText'],
};
test('FM-1 no toFixed outside the listed non-money places', () => {
  const seen = {};
  for (const abs of [...walk(ROOT + 'src'), ...walk(ROOT + 'web')]) { const rel = abs.slice(ROOT.length); const n = (readFileSync(abs, 'utf8').match(/\.toFixed\(/g) || []).length; if (n) seen[rel] = n; }
  const bad = Object.entries(seen).filter(([f, n]) => !ALLOWED[f] || n > ALLOWED[f][0]).map(([f, n]) => `${f} has ${n}`);
  assert.deepEqual(bad, []);
});
test('FM-2 the formatter uses the currency exponent and prints exact digits', () => {
  assert.equal(amountText(1234.5, 'EUR'), '1234.50'); assert.equal(amountText(500, 'JPY'), '500'); assert.equal(amountText(1.5, 'KWD'), '1.500'); assert.equal(amountText(-3, 'EUR'), '-3.00');
});
test('FM-3 an amount that is not a number is never shown as a figure', () => {
  for (const v of [NaN, Infinity, '5', null, undefined]) assert.equal(amountText(v, 'EUR'), 'an amount that could not be read');
});
