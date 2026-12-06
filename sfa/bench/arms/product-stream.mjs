// Arm: our product at the pinned SHA, chunked/streaming path (src/ingest/stream-audit.js, public API).
// unit = { files:[{ name, source }], feePreview:text|null } where source is a re-readable stream source
// (string, Uint8Array or { kind, byteLength, chunks() }). Used for T5 at sizes the string path refuses.
import { runAuditStream } from '../../src/index.js';
import { emptyResult } from '../lib/common.mjs';
import { fillFromReport } from './product.mjs';

export const meta = { id: 'product-stream', title: 'Settlement Fee Auditor (this repo, pinned SHA), chunked reader path', kind: 'software' };

export async function analyze(unit, opts = {}) {
  const out = emptyResult();
  const rep = await runAuditStream({ settlementSources: unit.files, feePreview: unit.feePreview ?? undefined });
  return fillFromReport(out, rep);
}
