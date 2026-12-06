// The engine has one name, decided by the owner: InvoiceGuard Core. The product a person signs in to is InvoiceGuard; the engine that makes a
// report is InvoiceGuard Core. This test pins both so neither can drift back, and it fails on any surface that still prints the old name.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TOOL } from '../../src/report/version.js';
import { reportMarkdown } from '../../src/report/report-md.js';
import { buildIcs } from '../../src/office/ics.js';

const OLD = 'Settlement Fee Auditor';

test('EN-1 the engine is named InvoiceGuard Core everywhere it states its own name', () => {
  assert.equal(TOOL.name, 'InvoiceGuard Core', 'the engine constant carries another name: ' + TOOL.name);
  const md = reportMarkdown({ findings: [], health: { files: [], rejected: [], rulesRun: [], rulesNotRun: [], notes: [], blindSpots: [], dictionary: '' } });
  assert.match(md, /InvoiceGuard Core/, 'the report header does not name the engine');
  assert.equal(md.includes(OLD), false, 'the report header still prints the old engine name');
  const cal = buildIcs({ events: [{ findingKey: 'k1', deadlineDay: '2026-12-01', windowSource: 'https://example.invalid/window', clientId: 'c1', periodId: 'p1' }], at: '2026-12-05T00:00:00.000Z' });
  assert.equal(cal.count, 1, 'the calendar fixture produced no event: ' + JSON.stringify(cal.skipped));
  assert.match(cal.text, /PRODID:-\/\/InvoiceGuard Core\/\//, 'the calendar product id does not name the engine');
  assert.equal(cal.text.includes(OLD), false, 'the calendar still prints the old engine name');
});
