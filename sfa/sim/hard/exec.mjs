// Runs a case input through the product's own job path (bytes in, report out) and the CSV export.
import { runJob } from '../../src/runtime/worker-core.js';
import { findingsCsv } from '../../src/index.js';
export const bytesOf = (f) => (f.b64 !== undefined ? new Uint8Array(Buffer.from(f.b64, 'base64')) : new TextEncoder().encode(f.text));
export async function exec(input) {
  const msgs = []; const files = input.files.map((f, i) => ({ name: f.name ?? `settlement-${i + 1}.txt`, bytes: bytesOf(f) }));
  const job = { settlements: files }; if (input.preview) job.feePreview = { name: 'fee-preview.txt', bytes: bytesOf(input.preview) };
  const t0 = Date.now();
  try { await runJob('c', job, (m) => msgs.push(m)); } catch (e) { return { kind: 'threw', message: String(e?.stack ?? e).slice(0, 300) }; }
  const err = msgs.find((m) => m.type === 'error'); const res = msgs.find((m) => m.type === 'result');
  const out = { ms: Date.now() - t0 };
  if (res) { out.kind = 'result'; out.report = res.report; out.ok = res.report?.ok !== false; try { out.csv = findingsCsv(res.report); out.csvPromise = typeof out.csv?.then === 'function'; if (out.csvPromise) out.csv = await out.csv; } catch (e) { out.csvError = String(e?.message ?? e).slice(0, 200); } }
  else if (err) { out.kind = 'error'; out.code = err.code; out.message = err.message; out.ok = false; }
  else { out.kind = 'silent'; out.ok = false; }
  return out;
}
