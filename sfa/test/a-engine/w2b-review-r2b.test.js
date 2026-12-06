// R2b independent review of W2b. Synthetic data only. Tests only, the product is not changed.
// Every test below passes on base 5dd28dd (the pre-W2 tree) and is RED on W2b: each is a file or run that base accepted (or a code parity base had) and W2b changes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runAudit } from '../../src/engine.js';
import { runAuditStream } from '../../src/ingest/stream-audit.js';
import { parseSettlement } from '../../src/ingest/settlement.js';
import { parseSettlement as facadeParse } from '../../src/parse.js';
import { parseSettlementStream } from '../../src/ingest/stream-settlement.js';

const HEAD = 'settlement-id\ttransaction-type\torder-id\tamount-type\tamount-description\tamount\tcurrency';
const row = (i, desc, amount) => `s\tOrder\to${i}\tItemFees\t${desc}\t${amount}\tUSD`;
const file = (lines) => HEAD + '\n' + lines.join('\n') + '\n';
const CODE = 'TOO_MANY_UNCLASSIFIED_DESCRIPTIONS';
const src = (t) => ({ kind: 'text', byteLength: t.length, chunks: function* () { yield t; } });
const good = file(Array.from({ length: 50 }, (_, i) => row(i, 'G' + i, '-1.50')));

// D1: a second file that base rejects softly (the run still audits the good file and says file 2 was not read)
// must not turn the whole run into a cap refusal. Base never counted the rows of a rejected file.
const mixedBig = file([...Array.from({ length: 2001 }, (_, i) => row(100 + i, 'U' + i, '-1.50')), row(9000, 'M', '1,50')]);
const ambigBig = file(Array.from({ length: 2001 }, (_, i) => row(100 + i, 'U' + i, '-1,234')));
for (const [name, bad, code] of [['mixed formats', mixedBig, 'MIXED_NUMBER_FORMATS'], ['ambiguous formats', ambigBig, 'AMBIGUOUS_NUMBER_FORMAT']]) {
  test(`R2b-D1 runAudit: good file + ${name} file with 2001 pairs keeps base behaviour (file 2 rejected, run ok)`, () => {
    const r = runAudit({ settlements: [good, bad] });
    assert.equal(r.ok, true, 'base audited file 1 and listed file 2 as not read');
    assert.deepEqual(r.health.rejected.map((x) => x.error), [code]);
  });
  test(`R2b-D1 runAuditStream: good file + ${name} file with 2001 pairs keeps base behaviour`, async () => {
    const r = await runAuditStream({ settlementSources: [src(good), src(bad)] }, {}, {}, { memoryBytes: 2e9 });
    assert.equal(r.ok, true);
    assert.deepEqual(r.health.rejected.map((x) => x.error), [code]);
  });
}

// D2: the legacy facade (src/parse.js, overCap truncate; used by web/office/office.js and web/ui/validate.js)
// reads only the first maxRows lines. The early scan counts records past that cut, so 2000 kept pairs are refused.
test('R2b-D2 facade truncate: 2003 lines, maxRows 2000 keeps 2000 pairs and is accepted as on base', () => {
  const t = file(Array.from({ length: 2003 }, (_, i) => row(i, 'U' + i, '-1.50')));
  const r = facadeParse(t, { maxRows: 2000 });
  assert.equal(r.ok, true, 'base truncated to 2000 lines (2000 pairs) and returned rows');
  assert.equal(r.rows.length, 2000);
});

// D3: string and stream must refuse with the same code (base: both TOO_MANY_ROWS). W2b: string says cap, stream says TOO_MANY_ROWS.
test('R2b-D3 string and stream return the same code when maxRows is exceeded by a file with over 2000 pairs', async () => {
  const t = file(Array.from({ length: 2003 }, (_, i) => row(i, 'U' + i, '-1.50')));
  const a = parseSettlement(t, { maxRows: 2000 });
  const b = await parseSettlementStream(t, { maxRows: 2000 });
  assert.equal(a.ok, false); assert.equal(b.ok, false);
  assert.equal(a.error, b.error);
});
