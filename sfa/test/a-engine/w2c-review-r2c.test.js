// R2c independent review of W2c. Synthetic data only. Tests only, the product is not changed.
// Each test passes on base 5dd28dd (pre-W2) and is RED on the W2c tip (b3949b2 + docs 6a3e535).
import test from 'node:test';
import assert from 'node:assert/strict';
import { runAudit } from '../../src/engine.js';
import { runAuditStream } from '../../src/ingest/stream-audit.js';
import { parseSettlement } from '../../src/ingest/settlement.js';
import { parseSettlementStream } from '../../src/ingest/stream-settlement.js';

const HEAD = 'settlement-id\ttransaction-type\torder-id\tamount-type\tamount-description\tamount\tcurrency';
const row = (i, desc, amount) => `s\tOrder\to${i}\tItemFees\t${desc}\t${amount}\tUSD`;
const file = (lines) => HEAD + '\n' + lines.join('\n') + '\n';
const U = (n, a = '-1.50') => Array.from({ length: n }, (_, i) => row(i, 'U' + i, a));
const src = (t) => ({ kind: 'text', byteLength: t.length, chunks: function* () { yield t; } });

// D4: string and stream must give the same code when the row limit is exceeded and the file also has over 2000 pairs.
// A leading blank line makes 2002 data lines at maxRows 2001: base answered TOO_MANY_ROWS on every path. W2c: string says the
// description cap (its guard counts one record past the cap), stream says TOO_MANY_ROWS. The same split shows through runAudit / runAuditStream.
for (const [name, lines, cap] of [
  ['blank first line, 2001 pairs, maxRows 2001', ['', ...U(2001)], 2001],
]) {
  test(`R2c-D4 parseSettlement vs parseSettlementStream agree: ${name}`, async () => {
    const t = file(lines);
    const a = parseSettlement(t, { maxRows: cap }), b = await parseSettlementStream(t, { maxRows: cap });
    assert.equal(a.ok, false); assert.equal(b.ok, false);
    assert.equal(a.error, b.error, `string ${a.error} / stream ${b.error}`);
    assert.equal(a.error, 'TOO_MANY_ROWS', 'base code');
  });
  test(`R2c-D4 runAudit vs runAuditStream agree: ${name}`, async () => {
    const t = file(lines);
    const a = runAudit({ settlements: [t] }, { maxRows: cap }), b = await runAuditStream({ settlementSources: [src(t)] }, { maxRows: cap }, {}, { memoryBytes: 2e9 });
    assert.equal(a.error, b.error, `string ${a.error} / stream ${b.error}`);
  });
}

// D5: row limit precedence at maxRows 2001/2002 (W2c turns the early throw off only at maxRows <= 2000). A file over the row
// limit (or mixed-format under it) keeps base's code: base answered TOO_MANY_ROWS / MIXED_NUMBER_FORMATS.
test('R2c-D5 mixed-format file with 2001 pairs and 2002 lines at maxRows 2001 keeps base TOO_MANY_ROWS (string and stream)', async () => {
  const t = file([...U(2001), row(9000, 'M', '1,50')]);
  const a = parseSettlement(t, { maxRows: 2001 }), b = await parseSettlementStream(t, { maxRows: 2001 });
  assert.equal(a.error, 'TOO_MANY_ROWS'); assert.equal(b.error, 'TOO_MANY_ROWS');
});
test('R2c-D5 mixed-format file with 2001 pairs at maxRows 2002 keeps base MIXED_NUMBER_FORMATS (string and stream)', async () => {
  const t = file([...U(2001), row(9000, 'M', '1,50')]);
  const a = parseSettlement(t, { maxRows: 2002 }), b = await parseSettlementStream(t, { maxRows: 2002 });
  assert.equal(a.error, 'MIXED_NUMBER_FORMATS'); assert.equal(b.error, 'MIXED_NUMBER_FORMATS');
});
