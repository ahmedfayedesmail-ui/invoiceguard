// R3: per-case golden check at the current HEAD. Compares digest(c) to golden.json AND to the delivered diff file. Never writes golden.json.
import { readFileSync } from 'node:fs';
import { cases, digest } from '../integration/golden-cases.js';
const golden = JSON.parse(readFileSync(new URL('../integration/golden.json', import.meta.url)));
const claimed = process.argv[2] ? JSON.parse(readFileSync(process.argv[2])).changes : null;
const rows = []; let other = 0;
for (const c of cases()) { const n = digest(c), o = golden[c.name]; const moved = Object.keys(n).filter((k) => n[k] !== o[k]);
  const cl = claimed?.find((x) => x.name === c.name);
  const agree = claimed ? (cl ? JSON.stringify(cl.after) === JSON.stringify(n) && JSON.stringify(cl.before) === JSON.stringify(o) : moved.length === 0) : null;
  const nonWording = moved.filter((k) => !['report', 'md'].includes(k)); if (nonWording.length) other++;
  rows.push(`${c.name.padEnd(28)} moved=[${moved}] findings ${o.findings}->${n.findings} claimedDiffAgrees=${agree}`); }
console.log(rows.join('\n')); console.log('cases', rows.length, 'cases where csv/evidence/findings moved:', other);
