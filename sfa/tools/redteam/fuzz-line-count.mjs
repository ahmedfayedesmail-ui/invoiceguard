// Differential fuzz: preflight countLines must equal the reader's record count, and UTF-16 must equal UTF-8.
// Usage: SFA_SRC=<path to sfa> node fuzz-line-count.mjs [N]   Prints TREE; exit 1 on any mismatch. Red-team (tests only).
import { execSync } from 'node:child_process';
const src = process.env.SFA_SRC; console.log('TREE', execSync('git -C ' + src + ' rev-parse HEAD', { encoding: 'utf8' }).trim(), 'SFA_SRC', src);
const { countLines } = await import(src + '/src/runtime/budget.js'); const { readTable } = await import(src + '/src/ingest/reader.js');
const N = Number(process.argv[2] || 300000), A = ['a', 'b', '\t', '\r', '\n'];
let seed = 12345; const rnd = (n) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
let under = 0, over = 0, u16 = 0, first = null;
for (let i = 0; i < N; i++) {
  let s = ''; for (let k = 1 + rnd(14); k > 0; k--) s += A[rnd(5)];
  const u8 = new TextEncoder().encode(s); const c = countLines(u8);
  const recs = readTable(s, { delimiter: '\t' }).records.length;
  if (c < recs) { under++; first ??= JSON.stringify(s); } else if (c > recs) over++;
  const le = new Uint8Array(s.length * 2 + 2); le[0] = 0xff; le[1] = 0xfe; for (let j = 0; j < s.length; j++) { le[2 + 2 * j] = s.charCodeAt(j); }
  if (countLines(le) !== c) u16++;
}
console.log({ N, underCounts: under, overCounts: over, utf16Mismatch: u16, firstUnder: first });
process.exit(under || over || u16 ? 1 : 0);
