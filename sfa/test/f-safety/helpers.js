// Shared helpers for the security tests. Not a test file. All data SYNTHETIC.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, relative } from 'node:path';
export const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const read = (p) => readFileSync(join(ROOT, p), 'utf8');
export function walk(dir, exts) {
  const out = [];
  for (const n of readdirSync(join(ROOT, dir))) {
    if (n === 'node_modules') continue;
    const p = join(dir, n); const st = statSync(join(ROOT, p));
    if (st.isDirectory()) out.push(...walk(p, exts)); else if (exts.some((e) => n.endsWith(e))) out.push(relative('.', p));
  }
  return out;
}
/** Files the browser can ever load: everything under web/, src/ and gen/, except the loopback server. */
export const shippedFiles = () => ['web', 'src', 'gen'].flatMap((d) => walk(d, ['.js', '.mjs', '.html', '.css', '.json', '.svg']));
// The loopback server (src/server/) is Node code the page never loads: it speaks http, reads the disk and holds the session keys.
// The browser-side bans (no send primitive, no storage, relative imports only) apply to what the browser loads, and
// test/f-safety/claims-and-supply-chain.test.js S6.2b proves no browser file imports anything under src/server.
export const browserFiles = () => shippedFiles().filter((f) => !f.startsWith('src/server/'));
/** Strip comments so a word in a comment is not a hit (strings stay: a URL in a string is a hit). */
export const stripJsComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
export const CHROME = process.env.CHROME_BIN || '/usr/bin/google-chrome';
/** A text that looks like a leaked path, stack frame, or file URL. */
export const PATHISH = /(^|[\s"'(])\/(home|Users|tmp|var|root|usr|etc|downloads|mnt)\/|[A-Za-z]:\\|file:\/\/|node_modules|\bat\s+\S+\s+\(|\bat\s+(async\s+)?\S+:\d+:\d+|\.m?js:\d+/;

// Minimal RFC 4180 reader so a CSV can be checked cell by cell: the `sku` column is a data cell (the join key the seller needs, formula-neutralised); every other column, the title above all, is read as text.
export function csvRows(t) { const rows = []; let row = [], cell = '', q = false; for (let i = 0; i < t.length; i++) { const c = t[i]; if (q) { if (c === '"' && t[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; } else if (c === '"') q = true; else if (c === ',') { row.push(cell); cell = ''; } else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; } else if (c !== '\r') cell += c; } if (cell || row.length) { row.push(cell); rows.push(row); } return rows; }
export function csvTextWithoutDataColumns(t, dataCols = ['sku']) { const rows = csvRows(t); const head = rows[0] ?? []; return rows.map((r, i) => (i === 0 ? r : r.filter((_, j) => !dataCols.includes(head[j])))).map((r) => r.join(' | ')).join('\n'); }
