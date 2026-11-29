// No day count reaches the seller, in any bundle file, for any marketplace, with or without a reference date: a countdown reads as a
// deadline we stand behind, and the window is not ours to settle. The date and whether the window is settled are printed; the number is not.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, GEN_AT } from './d-helpers.js';
import { buildBundle, readZip } from '../../src/report/index.js';
import { NOTE_LABEL } from '../../src/report/text.js';

const COUNTDOWN = [
  /\b\d+\s+(calendar\s+|business\s+)?days?\s+(left|remain\w*|late|overdue|ago|before|after the (deadline|window))/i,
  /\b(left|remain\w*|passed by|overdue by|late by)\s*:?\s*\d+\s+days?/i,
  /\bdays?[_ ](left|remaining)\b/i, /\bdaysLeft\b/, /\bageDays\b/,
  /\(\d+\s+days?\s+left/i,
];

test('no bundle file prints a day count, for the US, ES, DE and UK, with and without an as-of date', async () => {
  let scanned = 0; let sawDate = 0;
  for (const marketplace of ['US', 'ES', 'DE', 'UK']) {
    for (const asOf of ['2026-10-20', '2026-12-31', undefined]) {
      const base = fixture({});
      const report = { ...base.report, findings: base.report.findings.map((f) => ({ ...f, marketplace })) };
      const ents = readZip((await buildBundle(report, { generatedAt: GEN_AT, sources: base.sources, ...(asOf ? { asOf } : {}) })).zip);
      for (const e of ents) {
        if (!/\.(md|txt|csv|json)$/.test(e.name)) continue;
        // The seller's own quoted note (NOTE_LABEL) is his words, not ours: the scan reads our prose only.
        const text = new TextDecoder().decode(e.bytes).split('\n').filter((l) => !l.includes(NOTE_LABEL)).join('\n');
        scanned++;
        if (/ends on \d{4}-\d{2}-\d{2}|window you entered ends on/.test(text)) sawDate++;
        for (const re of COUNTDOWN) {
          const m = re.exec(text);
          assert.ok(!m, `${marketplace} ${asOf ?? 'no as-of'} ${e.name}: day count "${m?.[0]}" near "${text.slice(Math.max(0, (m?.index ?? 0) - 50), (m?.index ?? 0) + 60).replace(/\n/g, ' ')}"`);
        }
        if (e.name === 'next-steps.csv') assert.ok(!/deadline_days_left/.test(text.split('\n')[0]), 'the days-left column is gone');
      }
    }
  }
  assert.ok(scanned > 40, 'vacuous: too few files scanned');
  assert.ok(sawDate > 0, 'vacuous: no deadline date was ever printed, so the scan never met the sentence it guards');
});
