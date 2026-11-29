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
/** Files the browser can ever load: everything under web/, src/ and gen/. */
export const shippedFiles = () => ['web', 'src', 'gen'].flatMap((d) => walk(d, ['.js', '.mjs', '.html', '.css', '.json', '.svg']));
/** Strip comments so a word in a comment is not a hit (strings stay: a URL in a string is a hit). */
export const stripJsComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
export const CHROME = process.env.CHROME_BIN || '/usr/bin/google-chrome';
/** A text that looks like a leaked path, stack frame, or file URL. */
export const PATHISH = /(^|[\s"'(])\/(home|Users|tmp|var|root|usr|etc|downloads|mnt)\/|[A-Za-z]:\\|file:\/\/|node_modules|\bat\s+\S+\s+\(|\bat\s+(async\s+)?\S+:\d+:\d+|\.m?js:\d+/;
