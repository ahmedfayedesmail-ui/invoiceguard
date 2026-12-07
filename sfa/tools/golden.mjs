// Writes test/integration/golden.json. Run ONLY on purpose, when a reviewed behavior change is intended: node tools/golden.mjs
import { writeFileSync } from 'node:fs';
import { cases, digest } from '../test/integration/golden-cases.js';
const g = {}; for (const c of cases()) g[c.name] = digest(c);
writeFileSync(new URL('../test/integration/golden.json', import.meta.url), JSON.stringify(g, null, 1) + '\n');
console.log(Object.keys(g).length + ' golden cases written');
