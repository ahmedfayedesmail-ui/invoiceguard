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

// ---- Real engine output. The scan above rewrites a fixture's marketplace; this one runs the engine on data generated for each store,
// with a seller-entered window and with none (so a researched store window applies where one exists), and scans the engine report
// itself (every key and every string) and every bundle file built from it. A scanner that cannot catch a planted count is proven too.
import { fixture as mkFixture } from './d-helpers.js';
const KEY_BAN = /^(daysLeft|daysPast|ageDays|days_left|deadline_days_left)$/;
const scanValue = (v, path, hits) => {
  if (v == null) return;
  if (typeof v === 'string') { for (const re of COUNTDOWN) { const m = re.exec(v); if (m) hits.push(`${path}: "${m[0]}"`); } if (/\b(Starts|starts)\s+\d+\s+days?\s+before/.test(v)) hits.push(`${path}: "starts N days before"`); return; }
  if (Array.isArray(v)) { v.forEach((x, i) => scanValue(x, `${path}[${i}]`, hits)); return; }
  if (typeof v === 'object') for (const [k, x] of Object.entries(v)) { if (KEY_BAN.test(k)) hits.push(`${path}.${k}: banned key`); scanValue(x, `${path}.${k}`, hits); }
};
const STORES = ['Amazon.com', 'Amazon.es', 'Amazon.de', 'Amazon.it', 'Amazon.fr', 'Amazon.co.uk', 'Amazon.nl', ''];

import { runAudit } from '../../src/engine.js';
import { resolveTotals } from '../../src/report/totals.js';
const exportable = (reportAll) => { const findings = (reportAll.findings ?? []).filter((f) => f.rule !== 'D4'); const d = resolveTotals({ findings });
  return { ...reportAll, findings, totalsByCurrency: Object.fromEntries(Object.entries(d.byCurrency).map(([c, b]) => [c, b.claimable.minor / 100])), totals: undefined }; };
const MODES = [{ name: 'seller-entered window', claimWindow: true }, { name: 'no seller window, store window where researched', claimWindow: false }];

test('real engine output and every bundle file carry no day count, for every store, both window modes and early and late as-of dates', async () => {
  let reports = 0; let withDeadline = 0; let withNote = 0; let files = 0;
  for (const marketplace of STORES) for (const mode of MODES) for (const asOf of ['2026-10-05', '2026-12-31']) {
    const base = mkFixture({ marketplace, claimWindow: mode.claimWindow });
    const input = { ...base.input, asOf }; if (mode.claimWindow) input.claimWindow = { days: 30, asOf, source: 'seller note' }; else delete input.claimWindow;
    const reportAll = runAudit(input); const hits = []; const tag = `${marketplace || 'blank'}/${mode.name}/${asOf}`;
    scanValue(reportAll, `${tag}/report`, hits); reports++;
    for (const f of reportAll.findings) { if (f.deadline) withDeadline++; if (f.windowNote) withNote++; }
    const ents = readZip((await buildBundle(exportable(reportAll), { generatedAt: GEN_AT, sources: base.sources, asOf })).zip);
    for (const e of ents) { if (!/\.(md|txt|csv|json)$/.test(e.name)) continue; files++; scanValue(new TextDecoder().decode(e.bytes), `${tag}/${e.name}`, hits); }
    assert.deepEqual(hits, [], `day count in real output: ${hits.slice(0, 3).join(' | ')}`);
  }
  assert.ok(reports >= 32 && files > 150, `vacuous: ${reports} reports, ${files} files`);
  assert.ok(withDeadline > 0, 'vacuous: no engine finding carried a deadline');
  assert.ok(withNote > 0, 'vacuous: no engine finding carried a windowNote, so the note sentence was never scanned');
});

test('the scanner goes red on a planted count in real engine output, and the unplanted output is clean', () => {
  const base = mkFixture({ marketplace: 'Amazon.com' });
  const plants = [
    (g) => { g.windowNote = 'Starts 12 days before the window you entered.'; },
    (g) => { g.deadline = { ...(g.deadline ?? {}), daysLeft: 4 }; },
    (g) => { g.windowNote = 'The window has 9 days left.'; },
    (g) => { g.deadline = { ...(g.deadline ?? {}), note: 'closed 30 days ago' }; },
  ];
  for (const [i, plant] of plants.entries()) {
    const copy = structuredClone(base.reportAll); plant(copy.findings[0]);
    const hits = []; scanValue(copy, 'planted', hits); assert.ok(hits.length > 0, `plant ${i} was not caught`);
  }
  const clean = []; scanValue(base.reportAll, 'clean', clean); assert.deepEqual(clean, []);
});
