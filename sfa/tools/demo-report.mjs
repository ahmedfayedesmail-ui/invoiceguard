// Writes the REAL engine report for the synthetic demo the page builds (the #demo button in web/app.js), as JSON.
// Usage: node tools/demo-report.mjs [out.json]   (no argument: stdout)
// The seed and fault list are read from web/app.js itself, so the fixture cannot drift from the page's demo.
// The engine call is runAudit({ settlements, feePreview, declared }) on the generator's output; the page runs the same engine through
// its worker, so this is the engine's output for the demo input, not a capture of the page's own run.
import { readFileSync, writeFileSync } from 'node:fs';
import { generate } from '../gen/generate.js';
import { runAudit } from '../src/engine.js';

const app = readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');
const m = /generate\(\{\s*seed:\s*(\d+),\s*faults:\s*(\[[^\]]*\])\s*\}\)/.exec(app);
if (!m) { console.error('demo generate(...) call not found in web/app.js'); process.exit(1); }
const g = generate({ seed: Number(m[1]), faults: Function('"use strict"; return (' + m[2] + ')')() });
const report = runAudit({ settlements: g.files, feePreview: g.feePreview, declared: g.declared });
const json = JSON.stringify(report, null, 2) + '\n';
if (process.argv[2]) writeFileSync(process.argv[2], json); else process.stdout.write(json);
