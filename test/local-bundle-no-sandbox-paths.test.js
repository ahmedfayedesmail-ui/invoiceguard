// Round 2 (QA): the committed local bundles must not embed a build-machine path (a build with node_modules outside the repo did).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
test('public/local bundles contain no /tmp/ or /home/ paths', () => {
  for (const f of ['engine.js', 'loop-engine.js']) { const t = readFileSync(new URL('../public/local/' + f, import.meta.url), 'utf8'); assert.ok(!/\/tmp\/|\/home\/sandbox/.test(t), f + ' embeds a build path'); }
});
