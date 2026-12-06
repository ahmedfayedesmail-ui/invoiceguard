// Declared limits of the chunked (streaming) ingest path. A different path from LIMITS in settlement.js (the string path keeps its 60 MB / 500k rows).
// Set from docs/b1/MEASUREMENTS.md (full audit of 1,000,000 rows measured; 2,000,000 rows ran out of memory in the audit stage on the 2 GB box). Tests read them from here.
export const STREAM_LIMITS = {
  maxRows: 1_000_000,         // data lines per file on the chunked path. SET FROM MEASUREMENT (see docs/b1/MEASUREMENTS.md)
  maxBytes: 400e6,           // bytes of one file on the chunked path
  chunkBytes: 1 << 20,       // size of one piece read from a file
  maxFieldLen: 500,
  // Heap per parsed row, plus memoryBytesPerTextByte per decoded byte of the file, through a whole audit. SET FROM MEASUREMENT, refitted on the
  // wide unique-row shape (parent defect report, 11:36 PM): 100k rows/18 MB peaked at 406 MB, 200k/35 MB at 740 MB, 300k/53 MB at 1007 MB, and
  // 400k/71 MB and 540k/96 MB were stopped by the runtime guard. The old 330 B/row + 9 B/text byte predicted 195 MB, 381 MB and 576 MB for
  // those three, about half of what was measured, so a shape could pass the static check and then run out of memory inside the engine.
  // 400 B/row + 17 B/text byte predicts 346 MB, 675 MB and 1.02 GB against 406, 740 and 1007 measured (85 to 95 per cent), and puts 540k at
  // 1.85 GB, over a 1021 MB budget, so it is refused before a row is built instead of at the edge of the heap.
  memoryBytesPerRow: 400,
  memoryBytesPerTextByte: 17,
  guardParseFraction: 0.70,  // runtime guard while rows are built: live heap over this share of the heap limit -> clean refusal (covers shapes the static estimate does not model)
  guardEngineFraction: 0.85, // runtime guard between engine stages (cannot see a spike inside one stage)
  guardPredictFactor: 3.0,   // before the engine starts: heap in use x this over the limit -> clean refusal (the engine peak was 2.3x to 2.4x the heap in use at its start on the shapes measured, plus margin)
  unknownHeapBytes: 400e6,   // heap assumed when the runtime cannot tell its limit
};

/** Heap the run may use, in bytes: Node reports its limit (--max-old-space-size or the default); Chrome reports jsHeapSizeLimit; otherwise null. */
export function heapLimitBytes() {
  try { const v8 = globalThis.process?.getBuiltinModule?.('node:v8'); const n = v8?.getHeapStatistics?.().heap_size_limit; if (Number.isFinite(n) && n > 0) return n; } catch { /* not Node */ }
  try { const n = globalThis.performance?.memory?.jsHeapSizeLimit; if (Number.isFinite(n) && n > 0) return n; } catch { /* not Chrome */ }
  return null;
}
/** Heap a full audit of a file needs: rows and width both count (wide rows cost more per row). A model fitted to the worst profile measured, kept on the safe side. */
export function estimateHeapBytes(dataLines, textBytes) { return Math.ceil(dataLines * STREAM_LIMITS.memoryBytesPerRow + textBytes * STREAM_LIMITS.memoryBytesPerTextByte); }
/** Heap the run may spend, in bytes. Over it the file is refused before the rows are built: never a crash. */
export function heapBudgetBytes(memoryBytes = heapLimitBytes()) { return memoryBytes === null ? STREAM_LIMITS.unknownHeapBytes : memoryBytes; }

/** Heap in use right now, bytes, or null when the runtime cannot say. */
export function heapUsedBytes() {
  try { const n = globalThis.process?.memoryUsage?.().heapUsed; if (Number.isFinite(n)) return n; } catch { /* not Node */ }
  try { const n = globalThis.performance?.memory?.usedJSHeapSize; if (Number.isFinite(n)) return n; } catch { /* not Chrome */ }
  return null;
}
/** A guard: returns true when heap in use is over `fraction` of the limit. Without a readable heap it never trips (the static estimate still applies). usedFn / limit are test seams. */
export function heapOver(fraction, limit = heapLimitBytes(), usedFn = heapUsedBytes) { if (!(limit > 0)) return false; const u = usedFn(); return u !== null && u > fraction * limit; }
