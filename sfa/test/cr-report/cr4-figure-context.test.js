// CR4: every money figure in the narrative sits with its currency, period and confidence
// context. Contract point 4, revised in wave 2 (UX1 F3-D4): the figure line itself no longer
// stutters "(period ...; confidence: ...)" when the finding block already carries Period /
// Confidence / Kind lines directly beside it. The context property is now: the figure line
// repeats its currency, and since the previous figure (or the top of the report) a period
// line and a confidence/kind context have appeared. A figure quoted with its block keeps
// its context; a report that drops the Period/Confidence lines fails here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildClientReport, reportTextOf } from './adapter.js';
import { canonicalInput } from './fixture.js';
import { figureLines, hasCurrencyContext, hasPeriodContext, CONFIDENCE_RE } from './helpers.js';

test('CR4 every figure repeats its currency and has period + confidence context beside it', async () => {
  const doc = await buildClientReport(canonicalInput());
  const lines = String(reportTextOf(doc)).split(/\r?\n/);

  const bad = [];
  let seen = 0, periodSeen = false, confidenceSeen = false;
  for (const line of lines) {
    if (hasPeriodContext(line)) periodSeen = true;
    if (CONFIDENCE_RE.test(line)) confidenceSeen = true;
    if (!figureLines(line).length) continue;
    seen++;
    const missing = [];
    if (!hasCurrencyContext(line)) missing.push('currency');
    if (!periodSeen) missing.push('period');
    if (!confidenceSeen) missing.push('confidence');
    if (missing.length) bad.push(`missing ${missing.join(', ')} near: "${line.trim().slice(0, 160)}"`);
    periodSeen = false; confidenceSeen = false;
  }
  assert.ok(seen > 0, 'the narrative shows no figures at all: a report with no figures is not client-ready');
  assert.deepEqual(bad, [], `figure(s) without full context:\n${bad.slice(0, 10).join('\n')}`);
});
