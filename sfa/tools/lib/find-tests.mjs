// Recursive test discovery. Browser tests are named ui.test.js or *.ui.test.js and are excluded when browser:false.
import { readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
export function findTests(root, { browser = true } = {}) {
  const out = [];
  const walk = (d) => { for (const n of readdirSync(d).sort()) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (n.endsWith('.test.js')) { if (!browser && (n === 'ui.test.js' || n.endsWith('.ui.test.js'))) continue; out.push(relative(root, p)); } } };
  walk(join(root, 'test')); return out;
}
