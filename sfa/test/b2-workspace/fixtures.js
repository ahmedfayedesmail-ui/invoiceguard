// B2 fixtures: synthetic audits only (gen/generate.js). A tiny deterministic clock and id source make saved bytes reproducible.
import { generate } from '../../gen/generate.js';
import { runAudit } from '../../src/index.js';
import { createWorkspace, openWorkspace } from '../../src/workspace/workspace.js';
import { zipStore, readZip } from '../../src/report/zip.js';
import { sha256Hex } from '../../src/report/sha256.js';

export const clock = (start = Date.UTC(2026, 11, 2, 9, 0, 0)) => { let t = start; return () => new Date((t += 1000)).toISOString(); };
export const ids = () => { let n = 0; return (bytes) => String(++n).padStart(bytes * 2, '0').slice(-bytes * 2); };
export const newWs = (label = 'Office') => createWorkspace({ label, now: clock(), randomId: ids() });
const cache = new Map();
/** One synthetic audit: { report, sources }. Different seeds give different file bytes, so SHA-256 duplicate checks stay quiet. */
export function audit(seed = 1, { currency = 'EUR', days = 28, faults } = {}) {
  const key = [seed, currency, days].join('|');
  if (!cache.has(key)) {
    const g = generate({ seed, periodDays: days, days, currency, faults: faults ?? [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 8, newFee: 1100 }, { kind: 'dup_line', sku: 'SYN-SKU-001', day: 5 }] });
    cache.set(key, { report: runAudit({ settlements: g.files }), sources: g.files.map((text) => ({ source: 'settlement', text })) });
  }
  return cache.get(key);
}
export { openWorkspace, zipStore, readZip, sha256Hex };
/** Rebuild a .sfaws with some entries replaced, others dropped or added; the ZIP-level checksums are recomputed, so only the MANIFEST layer can notice. */
export function rezip(bytes, edit) {
  const entries = readZip(bytes).map((e) => ({ name: e.name, bytes: new Uint8Array(e.bytes) }));
  return zipStore(edit(entries) ?? entries, { date: new Date(Date.UTC(2026, 11, 2)) });
}
