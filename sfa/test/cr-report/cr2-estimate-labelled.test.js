// CR2: every estimate figure carries the word 'estimate' at every appearance, including inside
// the firm-branded header. Contract point 2. RED until the adapter is wired.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildClientReport, reportTextOf } from './adapter.js';
import { canonicalInput, BUCKETS, FIRM_NAME } from './fixture.js';
import { renderingsOf, figureRe, figureLines } from './helpers.js';

const ESTIMATES = Object.entries(BUCKETS)
  .filter(([, b]) => b.estimate.minor || b.estimate.count)
  .map(([cur, b]) => ({ currency: cur, minor: b.estimate.minor }));

test('CR2 every appearance of an estimate figure says estimate on the same line', async () => {
  const doc = await buildClientReport(canonicalInput());
  const lines = reportTextOf(doc).split(/\r?\n/);
  for (const { currency, minor } of ESTIMATES) {
    for (const r of renderingsOf(minor, currency)) {
      const re = figureRe(r);
      for (const line of lines.filter((l) => re.test(l))) {
        assert.match(line, /estimate/i,
          `estimate figure ${r} ${currency} appears without the word estimate: "${line.trim().slice(0, 160)}"`);
      }
    }
  }
});

test('CR2 the firm-branded header never presents an estimate figure without estimate', async () => {
  const doc = await buildClientReport(canonicalInput());
  const lines = reportTextOf(doc).split(/\r?\n/);
  const headerLines = lines.filter((l) => l.includes(FIRM_NAME));
  assert.ok(headerLines.length > 0, 'the document carries no firm-branded header: the firm name is missing');
  for (const line of headerLines) {
    for (const figureLine of figureLines(line)) {
      if (ESTIMATES.some(({ currency, minor }) => renderingsOf(minor, currency).some((r) => figureRe(r).test(figureLine)))) {
        assert.match(line, /estimate/i, `an estimate figure sits in the branded header without the word estimate: "${line.trim().slice(0, 160)}"`);
      }
    }
  }
});
