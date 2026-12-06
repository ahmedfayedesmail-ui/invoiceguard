// C1 adapter for B1's chunked reader (parseSettlementStream, createRecordStream). Usage: C1_ADAPTER=$PWD/test/c1-reader-red-team/adapter-b1.mjs
import { parseSettlementStream } from '../../src/ingest/stream-settlement.js';
import { createRecordStream } from '../../src/ingest/stream-reader.js';
import { concat } from './harness.mjs';
export const reopen = (chunks, err) => ({ kind: 'bytes', byteLength: chunks.reduce((n, c) => n + c.length, 0), chunks: function* () { for (const c of chunks) yield c; if (err !== undefined) throw err; } });
function tableOf(chunks, opts) {
  // BOM/decoding for the table kind: same as the reference (UTF-8 BOM removed). Streaming decoder so a multibyte character may span chunks.
  let valid = true; try { new TextDecoder('utf-8', { fatal: true }).decode(concat(chunks)); } catch { valid = false; }
  const dec = new TextDecoder(valid ? 'utf-8' : 'windows-1252', { fatal: false, ignoreBOM: false }); const rs = createRecordStream({ delimiter: '\t', ...opts }); const records = [];
  for (const c of chunks) { const t = dec.decode(c, { stream: true }); if (t.length) records.push(...rs.push(t)); }
  const t = dec.decode(); if (t.length) records.push(...rs.push(t)); records.push(...rs.finish());
  return { records, counts: rs.counts };
}
// B1 adds streaming:{accounting,decode,textBytes} (documented in docs/b1/NOTES.md); the reference has no such field, so it is removed before comparing.
const strip = (r) => { if (r && r.streaming) { const { streaming, ...rest } = r; return rest; } return r; };
export async function candidate(chunks, kind, opts = {}) {
  if (kind === 'table') return tableOf(chunks, opts);
  return strip(await parseSettlementStream(reopen(chunks), opts));
}
export async function candidateStream(it, kind, opts = {}) {
  const got = []; let err; let failed = false;
  try { for await (const c of it) got.push(c); } catch (e) { failed = true; err = e; }
  if (kind === 'table') { if (failed) throw err; return tableOf(got, opts); }
  return strip(await parseSettlementStream(reopen(got, failed ? (err ?? new Error('x')) : undefined), opts));
}
