// Writes test/integration/golden.json. Run ONLY on purpose, when a reviewed behavior change is intended: node tools/golden.mjs
import { writeFileSync } from 'node:fs';
import { cases, digest } from '../test/integration/golden-cases.js';
import { guard, observed } from './lib/observed.mjs';
const g = {}; for (const c of cases()) g[c.name] = digest(c);
guard(() => observed(Object.keys(g).length, 'golden cases written'));
writeFileSync(new URL('../test/integration/golden.json', import.meta.url), JSON.stringify(g, null, 1) + '\n');
console.log(Object.keys(g).length + ' golden cases written');
