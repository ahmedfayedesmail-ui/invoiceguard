#!/usr/bin/env node
// Scan a built artifact — an extracted archive, a packaged client report, anything a reader or a customer receives — for the
// operator's personal identifiers. The tree test can only see tracked sources; this is the gate that sees what ships.
// Usage: node tools/scan-artifact.mjs <dir-or-file> [<dir-or-file> ...]   Exit 1 on any hit, 2 on a path that does not exist.
import { statSync } from 'node:fs';
import { scan, walkAll } from './lib/personal-names.mjs';
let bad = [], checked = 0;
for (const target of process.argv.slice(2)) {
  let st;
  try { st = statSync(target); } catch { console.error('no such path: ' + target); process.exit(2); }
  const root = st.isDirectory() ? target : target.replace(/\/[^/]*$/, '') || '.';
  const files = st.isDirectory() ? walkAll(target) : [target.slice(root.length + 1)];
  const r = scan(root, files, { handleLines: new Set() });
  bad = bad.concat(r.bad.map((b) => target + '/' + b)); checked += r.checked;
}
if (bad.length) { console.error('FAIL: the artifact carries a personal identifier:\n' + bad.join('\n')); process.exit(1); }
console.log('artifact scan: ' + checked + ' file(s) checked, no personal identifier found');
