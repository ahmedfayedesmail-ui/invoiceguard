// UX review MEDIUM 5: the escaped dot in report.md is deliberate (no viewer may link a seller's own text), and the report says so
// once, in its own words, before any finding. A reader who sees "Amazon\\.es" in the file is not left thinking it is a typo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runAudit } from '../../src/engine.js';
import { reportMarkdown } from '../../src/export.js';
import { tsv, run, rep } from '../a-engine/redteam/gen.mjs';
import { fuzzyLinks } from '../final-review/fuzzy-link-model.mjs';

test('report.md explains the escaped dot it prints for a file value, and carries no link', () => {
  const r = runAudit({ settlements: [tsv([...run(rep(3, 3), 'S1', 0, 1)], { mk: 'Amazon.es' })] });
  const md = reportMarkdown(r, {});
  assert.ok(md.includes('written with a backslash in front of it'), 'the report does not explain its own escaped dot');
  assert.ok(md.includes('Amazon\\.es'), 'the note does not show the escaped form it is explaining');
  assert.deepEqual(fuzzyLinks(md), [], 'report.md carries a link: ' + fuzzyLinks(md).join(', '));
});
