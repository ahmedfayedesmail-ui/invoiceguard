// Seeded synthetic workspace generator. Usage: node tools/b2/gen-workspace.mjs <clients> <periods> <out.sfaws> [--files-out dir]
// Each client-period is a real engine audit of a generated settlement file (different seed per pair, so every file hash is unique).
import { writeFileSync, mkdirSync } from 'node:fs';
import { generate } from '../../gen/generate.js';
import { runAudit } from '../../src/index.js';
import { createWorkspace } from '../../src/workspace/workspace.js';
const [n, p, out] = [Number(process.argv[2] ?? 20), Number(process.argv[3] ?? 3), process.argv[4] ?? '/tmp/ws.sfaws'];
const filesOut = process.argv.includes('--files-out') ? process.argv[process.argv.indexOf('--files-out') + 1] : null;
let tick = Date.UTC(2026, 11, 2); let rid = 0;
export function faultsFor(seed) { const r = seed % 5; const skus = ['SYN-SKU-001', 'SYN-SKU-002', 'SYN-SKU-003']; const s = skus[seed % 3];
  return [[{ kind: 'fee_step', sku: s, day: 5 + (seed % 6), newFee: 700 + (seed % 7) * 150 }], [{ kind: 'fee_step', sku: s, day: 4, newFee: 1400 }, { kind: 'dup_line', sku: skus[(seed + 1) % 3], day: 7 }], [{ kind: 'dup_line', sku: s, day: 6 }], [], [{ kind: 'fee_step', sku: s, day: 8, newFee: 950 }, { kind: 'fee_step', sku: skus[(seed + 2) % 3], day: 9, newFee: 1200 }]][r]; }
const ws = createWorkspace({ label: 'Synthetic office', now: () => new Date((tick += 1000)).toISOString(), randomId: (b) => String(++rid).padStart(b * 2, '0') });
const t0 = Date.now();
for (let c = 0; c < n; c++) {
  const id = ws.addClient(`Client ${String(c + 1).padStart(3, '0')}`);
  for (let k = 0; k < p; k++) {
    const seed = 1000 + c * 37 + k; const month = String(1 + k).padStart(2, '0');
    const g = generate({ seed, periodDays: 14, days: 14, startDate: `2026-${month}-01`, faults: faultsFor(seed) });
    const report = runAudit({ settlements: g.files });
    await ws.addPeriod(id, { label: `2026-${month}`, report, sources: g.files.map((text) => ({ source: 'settlement', text })) });
    if (filesOut && c < 3) { mkdirSync(filesOut, { recursive: true }); g.files.forEach((t, i) => writeFileSync(`${filesOut}/c${c + 1}-p${month}-${i}.txt`, t)); }
  }
}
const res = await ws.save(); writeFileSync(out, res.bytes);
console.log(JSON.stringify({ clients: n, periodsPerClient: p, bytes: res.size, entries: res.entries, buildMs: Date.now() - t0, warnings: res.warnings }));
