// Wave 5 intake (red-first): a VAT Invoice Data Report is recognised as 'vidr' by the page sniffer, the standalone
// detector and the import validator, and it keeps its own identity (never mistaken for a settlement).
import test from 'node:test';
import assert from 'node:assert/strict';
import { sniffKind } from '../../web/ui/model.js';
import { validateVidr } from '../../web/ui/validate.js';
import { detectReportType } from '../../src/ingest/index.js';

const HEAD = 'order-id\tshipping-id\ttransaction-id\ttransaction-type\tis-amazon-invoiced\tinvoice-status\tis-business-order';
const V = HEAD + '\n405-1\tS1\tS1\tSHIPMENT\tTRUE\tInvoicePending\tTRUE\n';

test('VINT-1 the page sniffer names a VIDR', () => {
  assert.equal(sniffKind(V), 'vidr');
  assert.equal(sniffKind('settlement-id\tamount-description\tamount\nS1\tx\t1.00\n'), 'settlement'); // untouched
});

test('VINT-2 the validator accepts a real VIDR and counts shipments, and refuses a settlement with a plain reason', () => {
  const ok = validateVidr(V);
  assert.equal(ok.ok, true);
  assert.equal(ok.shipments, 1);
  const bad = validateVidr('settlement-id\tamount-description\tamount\nS1\tx\t1.00\n');
  assert.equal(bad.ok, false);
  assert.match(bad.title + bad.why + bad.next, /VAT Invoice Data Report|invoice/i);
});

test('VINT-3 the standalone detector recognises a VIDR as vidr', () => {
  const d = detectReportType(V);
  assert.equal(d.type, 'vidr');
});
