// The sample a person loads on the data page IS the fixture, byte for byte.
//
// Two documents once disagreed about the same file: the page showed a sample called synthetic-vendor-invoices.csv with one
// fingerprint, and the evidence file named vendor-invoices-2026-11.csv with another. That is the worst class of defect this
// product can produce - a document that claims to prove something about a file the person never opened. There is one source
// of truth now, the fixture, and the browser module is generated from it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SAMPLE_NAME, SAMPLE_PATH, SAMPLE_TEXT } from '../../web/app/fixtures/vendor-invoices-2026-11.csv.js';

const ROOT = new URL('../../', import.meta.url).pathname;

test('the browser sample is the fixture byte for byte', () => {
  const bytes = readFileSync(ROOT + SAMPLE_PATH);
  assert.equal(SAMPLE_NAME, SAMPLE_PATH.split('/').pop());
  assert.equal(SAMPLE_TEXT, new TextDecoder('utf-8', { fatal: true }).decode(bytes), 'the generated module and the fixture have drifted: run node tools/sync-fixture-module.mjs');
  assert.ok(bytes.length > 0);
});

test('the page has no second copy of the sample rows', () => {
  const page = readFileSync(ROOT + 'web/app/components/data-stage.js', 'utf8');
  assert.match(page, /fixtures\/vendor-invoices-2026-11\.csv\.js/, 'the page does not load the generated fixture module');
  assert.ok(!/Northwind Supplies;/.test(page), 'the page still carries its own copy of the sample rows');
  assert.ok(!/synthetic-vendor-invoices\.csv/.test(page), 'the page still names a sample file that is not the fixture');
});
