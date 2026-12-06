import test from 'node:test';
import assert from 'node:assert/strict';
import { ingestText } from '../../src/engine/derive/load.js';
test('A ingest text printed by the engine: seller values only as plain tokens, plurals written out', () => {
  assert.equal(ingestText('The encoding "x y z" is not supported.'), 'The encoding "a value from your file" is not supported.');
  assert.equal(ingestText('The encoding "UTF-8" is not supported.'), 'The encoding "UTF-8" is not supported.');
  assert.equal(ingestText('Columns not in the known list were ignored: my col, plain_col.'), 'Columns not in the known list were ignored: column 1, plain_col.');
  assert.equal(ingestText('3 line(s) had more columns. 1 row(s) were bad. 2 line end(s) odd.'), '3 lines had more columns. 1 row were bad. 2 line ends odd.');
  assert.equal(ingestText(null), '');
});
