#!/usr/bin/env node
// Runs the shipped analyseLog over log files supplied from outside this repository, so a cross-engine comparison reads the
// same rows rather than the same parameters. Two ingestions are available and both are reported: ours, and the adaptation
// a peer reported using (actor empty, timestamps to epoch ms, environment 'sample', process 'x'), because a difference
// between them is a difference in the adaptation path and not in the rule.
//
// Usage: node tools/sweep/run-logs.mjs <file.csv ...> [--adapt peer]
import fs from 'node:fs';
import { analyseLog } from '../../web/app/model/finding.js';

const argv = process.argv.slice(2);
const files = argv.filter((a, i) => !a.startsWith('--') && argv[i - 1] !== '--adapt');
const adaptPeer = argv.includes('--adapt') && argv[argv.indexOf('--adapt') + 1] === 'peer';

/** Ours: case_id, activity, timestamp (ISO 8601 UTC). One event per row, precision 'time', no amount, no actor. */
function ingestOurs(path) {
  const lines = fs.readFileSync(path, 'utf8').split(/\r?\n/).filter((l) => l.trim());
  const head = lines[0].split(',').map((s) => s.trim());
  const ci = head.indexOf('case_id'), ai = head.indexOf('activity'), ti = head.indexOf('timestamp');
  const events = [];
  for (let i = 1; i < lines.length; i += 1) {
    const c = lines[i].split(',');
    events.push({
      caseId: c[ci].trim(), activity: c[ai].trim(), timestamp: Date.parse(c[ti].trim()), precision: 'time',
      actor: null, amountCents: 0, currency: null, source: { file: 0, line: i, settlementId: 'SUPPLIED' }, synthetic: false,
    });
  }
  return { meta: { origin: 'supplied', label: path.split('/').pop(), processId: 'supplied', processName: 'supplied' }, events };
}

const fmt = (f) => {
  const g = f.group || {};
  const from = f.stageFrom || f.from || (f.scope && f.scope.from) || '?';
  const to = f.stageTo || f.to || (f.scope && f.scope.to) || '?';
  return from + ' -> ' + to + ' cases=' + g.count + ' of=' + g.of + ' sep=' + Number(g.separation).toFixed(2) + ' mat=' + Number(g.materiality).toFixed(2) + ' share=' + Number(g.share).toFixed(3) + ' boundaryMs=' + g.boundaryMs;
};

for (const path of files) {
  const log = ingestOurs(path);
  const opts = { environment: 'sample', process: adaptPeer ? 'x' : 'supplied log' };
  const out = analyseLog(log, opts);
  const groups = out.findings.filter((f) => f.rule === 'separation');
  console.log(path.split('/').pop() + '  cases=' + new Set(log.events.map((e) => e.caseId)).size + '  events=' + log.events.length + '  groups=' + groups.length + (adaptPeer ? '  [peer adaptation]' : ''));
  for (const g of groups) console.log('    ' + fmt(g));
  const thin = out.noBaseline ? out.noBaseline.filter((n) => n.reason === 'too-thin').length : 0;
  console.log('    steps not baseline: ' + (out.noBaseline ? out.noBaseline.length : 0) + ' (too-thin ' + thin + ')');
}
