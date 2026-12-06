// Entry points of the chunked path. The engine is unchanged: it receives settlement inputs that are already parsed ({ name, parsed, bytes, decode? }).
//   ingestStreams(files, opts)            files: [{ name?, source }], source = re-readable chunk source (stream-source.js), a string or bytes.
//   runAuditStream(input, params, hooks, opts)   input.settlementSources replaces input.settlements; everything else is the runAudit input.
// A failure of the READ itself (source error, decoder error, cancel, accounting mismatch, a line larger than the carry limit) refuses the whole run.
// A refusal about the CONTENT of one file (wrong format, missing columns, over the row cap) is reported exactly like the string path does: that file is not read and the report says so.
import { parseSettlementStream } from './stream-settlement.js';
import { runAudit } from '../engine.js';
import { LIMITS } from './settlement.js';
import { heapBudgetBytes, estimateHeapBytes, heapOver, STREAM_LIMITS } from './stream-limits.js';

export const READ_FAILURES = new Set(['CHUNK_FAILED', 'RECORD_TOO_LARGE', 'SOURCE_CHANGED', 'ROW_ACCOUNTING_MISMATCH', 'CANCELLED', 'NOT_RE_READABLE']);

export async function ingestStreams(files, opts = {}) {
  const inputs = []; let usedHeap = 0; // estimated heap of the files already read: the memory budget is for all files of a run together
  for (let i = 0; i < files.length; i++) {
    const f = files[i]; const source = f && typeof f === 'object' && 'source' in f ? f.source : f;
    const r = await parseSettlementStream(source, { ...opts, heapBudget: (typeof opts.heapBudget === 'number' ? opts.heapBudget : heapBudgetBytes(opts.memoryBytes)) - usedHeap, file: i, onProgress: opts.onProgress ? (o) => opts.onProgress({ ...o, file: i, files: files.length }) : undefined });
    if (!r.ok && READ_FAILURES.has(r.error)) return { ok: false, error: r.error, message: r.message, file: i, partial: false };
    const name = String((f && f.name) ?? ''); if (r.ok) usedHeap += estimateHeapBytes(r.rows.length, r.streaming.accounting.textBytes ?? r.streaming.accounting.bytes);
    if (!r.ok) { inputs.push({ name, text: '' , failed: r }); continue; }
    const d = r.streaming.decode; const noted = d && ((d.issues ?? []).length > 0 || d.guessed === true);
    inputs.push({ name, parsed: r, bytes: r.streaming.accounting.bytes, identity: r.streaming.digest, ...(noted ? { decode: d } : {}) });
  }
  return { ok: true, inputs };
}

export async function runAuditStream(input = {}, params = {}, hooks = {}, opts = {}) {
  const { settlementSources, ...rest } = input ?? {};
  // F2: params.maxRows lowers the row cap on the string path (loadFiles passes it to the parser). The same valid value must reach the chunked parse; an invalid one is ignored there too, and runAudit reports it.
  const pm = params?.maxRows; const cap = Number.isInteger(pm) && pm >= 1 && pm <= LIMITS.maxRows ? pm : undefined;
  const got = await ingestStreams(settlementSources ?? [], cap !== undefined && opts.maxRows === undefined ? { ...opts, maxRows: cap } : opts);
  // A read refusal names no gate-owned fields (G2): the report shape for a refused read is ok/partial/error/message/file
  // plus an empty findings list, and nothing else. Consumers must treat ok:false as terminal.
  if (!got.ok) return { ok: false, partial: false, error: got.error, message: got.message, file: got.file, findings: [] };
  // A content refusal of a file becomes a parsed refusal the engine reports as it reports a refused string input.
  const settlements = got.inputs.map((x) => (x.failed ? { name: x.name, parsed: x.failed } : x));
  // Runtime guard: between engine stages, live heap over the limit share ends the run with a clean refusal. The guard throws out of runAudit; nothing partial is returned.
  let guardCalls = 0; const guard = () => { const frac = guardCalls++ === 0 ? 1 / STREAM_LIMITS.guardPredictFactor : STREAM_LIMITS.guardEngineFraction; if (heapOver(frac, opts.memoryBytes ?? undefined, opts.heapUsedFn ?? undefined)) throw Object.assign(new Error('memory'), { code: 'MEMORY_GUARD' }); };
  try { return runAudit({ ...rest, settlements }, params, { ...(hooks ?? {}), guard }); }
  catch (e) { if (e && e.code === 'MEMORY_GUARD') return { ok: false, partial: false, error: 'OUT_OF_MEMORY_RISK', message: 'The memory this run can use was already in use when this file reached the check, so the check was stopped and no report was made. Nothing was cut off silently. That budget is shared by every file in the run, so a file that would pass on its own can be stopped when it is added next to others: audit this file on its own, or add fewer files at once. If it is stopped even on its own, it is too big for this computer and a shorter date range is the way through.', findings: [], totals: {} }; throw e; }
}
