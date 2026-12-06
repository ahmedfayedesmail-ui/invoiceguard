// Control over the refusal vocabulary of the ingest layer. ERR_CODES is the frozen contract set; the ingest layer names more refusals than
// that set holds, and every one of them is either in the set or listed here with a reason. A new refusal code fails this test until someone
// decides which it is, so a code cannot appear without a decision and a value cannot sit in the set with nothing producing it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ERR_CODES } from '../../src/contracts/errors.js';

const ROOT = new URL('../../', import.meta.url).pathname;

/** Refusal codes the ingest layer produces that are NOT in ERR_CODES, each with why. */
const OUTSIDE_ERR_CODES = {
  AMBIGUOUS_NUMBER_FORMAT: 'report reader: a different defect from the settlement codes, named in the sentence',  // numbers.js
  ARCHIVE_DAMAGED: 'archive reader: the remedy is in the refusal sentence itself',  // archive.js
  ARCHIVE_DUPLICATE_NAME: 'archive reader: the remedy is in the refusal sentence itself',  // archive.js
  ARCHIVE_ENCRYPTED: 'archive reader: the remedy is in the refusal sentence itself',  // archive.js
  ARCHIVE_ENTRY_SIZE_LIE: 'archive reader: the remedy is in the refusal sentence itself',  // archive.js
  ARCHIVE_ENTRY_TOO_LARGE: 'archive reader: the remedy is in the refusal sentence itself',  // archive.js
  ARCHIVE_NO_REPORT: 'archive reader: the remedy is in the refusal sentence itself',  // archive.js
  ARCHIVE_TOO_LARGE: 'archive reader: the remedy is in the refusal sentence itself',  // archive.js
  ARCHIVE_TOO_LARGE_UNPACKED: 'archive reader: the remedy is in the refusal sentence itself',  // archive.js
  ARCHIVE_TOO_MANY: 'archive reader: the remedy is in the refusal sentence itself',  // archive.js
  ARCHIVE_TOO_MANY_FILES: 'archive reader: the remedy is in the refusal sentence itself',  // archive.js
  ARCHIVE_UNSAFE_PATH: 'archive reader: the remedy is in the refusal sentence itself',  // archive.js
  ARCHIVE_UNSUPPORTED: 'archive reader: the remedy is in the refusal sentence itself',  // archive.js
  CANCELLED: 'chunked reader: the file changed or ran out of memory while it was read',  // stream-settlement.js
  CHUNK_FAILED: 'chunked reader: the file changed or ran out of memory while it was read',  // stream-settlement.js
  ENCODING_JAPANESE: 'report reader: a different defect from the settlement codes, named in the sentence',  // settlement.js
  MEMORY_ESTIMATE_TOO_HIGH: 'memory family: split from TOO_MANY_ROWS, remedy in blindspots and the validator map',  // settlement.js
  MEMORY_EXHAUSTED: 'memory family: split from TOO_MANY_ROWS, remedy in blindspots and the validator map',  // stream-settlement.js
  MISSING_CONTEXT_COLUMNS: 'report reader: a different defect from the settlement codes, named in the sentence',  // settlement.js
  MIXED_NUMBER_FORMATS: 'report reader: a different defect from the settlement codes, named in the sentence',  // numbers.js
  NOT_RE_READABLE: 'chunked reader: the file changed or ran out of memory while it was read',  // stream-settlement.js
  NO_VALID_ROWS: 'report reader: a different defect from the settlement codes, named in the sentence',  // declared.js
  OUT_OF_MEMORY_RISK: 'chunked reader: the file changed or ran out of memory while it was read',  // stream-audit.js
  RECORD_TOO_LARGE: 'chunked reader: the file changed or ran out of memory while it was read',  // stream-settlement.js
  ROW_ACCOUNTING_MISMATCH: 'chunked reader: the file changed or ran out of memory while it was read',  // stream-settlement.js
  SOURCE_CHANGED: 'chunked reader: the file changed or ran out of memory while it was read',  // stream-settlement.js
  TOO_MANY_ROWS: 'report reader: a different defect from the settlement codes, named in the sentence',  // declared.js
  UNKNOWN_KIND: 'report reader: a different defect from the settlement codes, named in the sentence',  // reports.js
  UNKNOWN_SCHEMA: 'report reader: a different defect from the settlement codes, named in the sentence',  // feepreview.js
  WRONG_REPORT: 'report reader: a different defect from the settlement codes, named in the sentence',  // feepreview.js
};

function producedCodes(dir) {
  const out = new Set();
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) { for (const c of producedCodes(p)) out.add(c); continue; }
    if (!name.endsWith('.js')) continue;
    for (const m of readFileSync(p, 'utf8').matchAll(/(?:error|refuse)\s*[:(]\s*'([A-Z][A-Z0-9_]+)'/g)) out.add(m[1]);
  }
  return out;
}

test('every refusal code the ingest layer produces is in ERR_CODES or in the documented list', () => {
  const produced = producedCodes(join(ROOT, 'src/ingest'));
  const known = new Set([...ERR_CODES, ...Object.keys(OUTSIDE_ERR_CODES)]);
  const unknown = [...produced].filter((c) => !known.has(c)).sort();
  assert.deepEqual(unknown, [], 'a refusal code was produced without a decision: add it to ERR_CODES or to OUTSIDE_ERR_CODES with a reason');
  for (const [code, reason] of Object.entries(OUTSIDE_ERR_CODES)) assert.ok(reason.length > 10, code + ' needs a reason');
});

// Codes the engine produces through a variable rather than a literal, so the scan above cannot see them. Listed so a NEW idle value still fails.
const PRODUCED_NOT_AS_A_LITERAL = {
  NO_INPUT: 'engine/index.js returns it from health.rejected[0] rather than as a literal error: "..."',
};

test('no code sits in ERR_CODES with nothing producing it', () => {
  const produced = producedCodes(join(ROOT, 'src'));
  const idle = ERR_CODES.filter((c) => !produced.has(c) && !Object.prototype.hasOwnProperty.call(PRODUCED_NOT_AS_A_LITERAL, c));
  assert.deepEqual(idle, [], 'a value nothing produces is a promise the code does not keep');
  for (const [code, why] of Object.entries(PRODUCED_NOT_AS_A_LITERAL)) assert.ok(why.length > 10, code + ' needs a reason');
});
