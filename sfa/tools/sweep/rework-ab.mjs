#!/usr/bin/env node
// The rework question, measured two ways on one fixture. A: the reference is computed from the cases that did not go back
// to the step, and the finding still covers every case at the step. B: the cases that went back are removed from the log
// before the engine runs, which is the peer's experiment shape and answers a different question.
// Usage: node tools/sweep/rework-ab.mjs <fixtures-dir> [--fixture NAME] [--step "Coded|Manager approved"]
import fs from 'node:fs';
import { analyseLog, stepWaits } from '../../web/app/model/finding.js';
import { discoverProcess } from '../../web/app/model/process-graph.js';

const argv = process.argv.slice(2);
const DIR = argv[0];
const flag = (n, d) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : d; };
if (!DIR || !fs.existsSync(DIR)) { console.error('usage: node tools/sweep/rework-ab.mjs <fixtures-dir> [--fixture NAME]'); process.exit(2); }
const WANT = flag('fixture', 'invoice-approval.faults-10000');
const truthFile = fs.readdirSync(DIR).find((f) => f.includes(WANT) && f.includes('.truth-'));
const truth = JSON.parse(fs.readFileSync(DIR + '/' + truthFile, 'utf8'));
const evFile = fs.readdirSync(DIR).find((f) => f.includes(WANT) && f.includes('.events'));
const [head, ...rows] = fs.readFileSync(DIR + '/' + evFile, 'utf8').trim().split(/\r?\n/);
const cols = head.split(',');
const recs = rows.map((r) => { const c = r.split(','); const o = {}; cols.forEach((k, i) => { o[k] = c[i]; }); return o; });
const events = recs.map((r, i) => ({ caseId: r.case_id, activity: r.activity, timestamp: Date.parse(r.timestamp), precision: 'time', actor: r.resource || null, amountCents: r.amount_cents ? Number(r.amount_cents) : 0, currency: r.currency || null, source: { file: 0, line: i + 2 } }));
const log = { meta: { origin: 'peer', label: WANT, processId: WANT, processName: WANT }, events };

// A case went back when it has the same activity twice, which is the rework rule's own definition.
const seen = new Map();
for (const e of events) { const k = e.caseId + '\u0000' + e.activity; seen.set(k, (seen.get(k) || 0) + 1); }
const rework = new Set([...seen].filter(([, n]) => n > 1).map(([k]) => k.split('\u0000')[0]));
const all = new Set(events.map((e) => e.caseId));
const clean = [...all].filter((c) => !rework.has(c));
const count = (r) => r.findings.filter((f) => f.rule === 'separation' || f.rule === 'median+separation');

const whole = analyseLog(log, { environment: 'sample', process: WANT });
const filtered = analyseLog({ ...log, events: events.filter((e) => !rework.has(e.caseId)) }, { environment: 'sample', process: WANT });

// A: the reference from the cases that never went back; the group may contain any case at the step.
const graph = discoverProcess(log, { activityCut: 999 });
const allowed = new Set(graph.edges.filter((e) => e.from !== '__other' && e.to !== '__other').map((e) => e.from + '\u0000' + e.to));
const steps = stepWaits(log, allowed);
const sorted = (xs) => [...xs].sort((a, b) => a - b);
const median = (xs) => { const s = sorted(xs), n = s.length; return n % 2 ? s[(n - 1) / 2] : Math.round((s[n / 2 - 1] + s[n / 2]) / 2); };
const stepRows = [];
for (const [key, st] of steps) {
  if (st.waits.length < 8) continue;
  const cleanWaits = st.waits.filter((w) => !rework.has(w.caseId)).map((w) => w.ms);
  if (cleanWaits.length < 8) continue;
  const body = sorted(cleanWaits);
  let best = null;
  for (let i = 4; i < body.length - 2; i += 1) {
    const med = median(body.slice(0, i + 1));
    if (body[i] > 0 && body[i + 1] / body[i] >= 3 && body[i + 1] / med >= 2) { best = { boundary: body[i + 1], below: i + 1, med, sep: body[i + 1] / body[i] }; break; }
  }
  if (!best) continue;
  const above = st.waits.filter((w) => w.ms >= best.boundary);
  stepRows.push({ step: st.from + ' -> ' + st.to, cleanReferenceBoundary: best.boundary, aboveAll: above.length, aboveClean: above.filter((w) => !rework.has(w.caseId)).length, ofAll: st.waits.length, ofClean: cleanWaits.length, separation: Number(best.sep.toFixed(2)) });
}
const out = {
  fixture: WANT, cases: truth.cases, events: events.length,
  reworkCases: rework.size, reworkShareOfCases: Number((rework.size / all.size).toFixed(3)),
  planted: (truth.expected.shouldReport || []).find((x) => x.finding === 'slow group') || null,
  engine: {
    whole: count(whole).map((f) => ({ rule: f.rule, step: f.scope.stageFrom + ' -> ' + f.scope.stageTo, cases: f.scope.cases, of: f.scope.of })),
    reworkRemovedFromLog: count(filtered).map((f) => ({ rule: f.rule, step: f.scope.stageFrom + ' -> ' + f.scope.stageTo, cases: f.scope.cases, of: f.scope.of })),
  },
  referenceFromCleanCasesOnly: stepRows.slice(0, 5),
};
console.log(JSON.stringify(out, null, 1));
