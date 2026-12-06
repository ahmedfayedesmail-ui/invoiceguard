// WHAT WE FOUND. The product's answer: one row per finding, each carrying the rule that produced it, the money, the cases
// and the share, and opening into the cases behind it. It renders the finding object and nothing else: no surface composes
// its own sentence, and the limit of the rule that produced a row is printed on the row, not buried.
import { el } from '../components/dom.js';
import { PROCESSES, processLog } from '../model/process-library.js';
import { analyseLog } from '../model/finding.js';
import { discoverProcess } from '../model/process-graph.js';
import { byId } from '../model/capabilities.js';
import { RULES, findingSentence } from '../model/rules.js';
import { moneyDisplay } from '../../../src/report/money.js';
import { formatDuration } from '../model/duration.js';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const fmtInt = (n) => Number(n || 0).toLocaleString('en-GB');
const fmtPct = (x) => (Math.round((x || 0) * 1000) / 10).toFixed(1) + '%';

function collect() {
  const out = [];
  let cases = 0, events = 0;
  for (const spec of PROCESSES) {
    const log = processLog(spec.id);
    cases += new Set(log.events.map((e) => e.caseId)).size; events += log.events.length;
    const amount = new Map();
    for (const e of log.events) if (e.amountCents > 0 && !amount.has(e.caseId)) amount.set(e.caseId, e.amountCents);
    const r = analyseLog(log, { environment: 'sample', process: spec.id, amountOf: (c) => amount.get(c) ?? null, currency: 'EUR' });
    // The process's total waiting, so a step's share of it can be printed with the denominator it used.
    const graph = discoverProcess(log, { activityCut: 999 });
    const processTotalMs = graph.edges.reduce((n, e) => n + (e.totalMs || 0), 0);
    const processCases = graph.cases;
    for (const f of r.findings) {
      const e = graph.edges.find((x) => x.from === f.scope.stageFrom && x.to === f.scope.stageTo);
      out.push({ ...f, processName: spec.name, processTotalMs, processCases, stepTotalMs: e ? e.totalMs : null, stepCases: e ? e.cases : null });
    }
  }
  out.sort((a, b) => (b.money.minor || 0) - (a.money.minor || 0) || (a.key < b.key ? -1 : 1));
  return { findings: out, cases, events };
}

function ruleFor(f) { return RULES.find((r) => r.id === (f.rule === 'median+separation' ? 'separation' : f.rule)) || null; }

// The claim decides the section, not the width of the step. The usual-wait rule claims a step's own usual wait is long,
// for however many cases reach it; the separation rule claims that inside one step a subset waits far more than the rest.
const SECTION = {
  median: { id: 'time', title: 'Where the time goes', note: 'Steps whose own usual wait is long, for however many cases reach them.' },
  separation: { id: 'groups', title: 'Groups that are different', note: 'Inside one step, a set of cases waits far more than the rest. This is the part the step\u2019s own shape does not explain.' },
  'median+separation': { id: 'groups', title: 'Groups that are different', note: '' },
  repeat: { id: 'back', title: 'Cases that went back', note: 'Cases that went back to a step they had already passed.' },
};

function row(f, advanced) {
  const rule = ruleFor(f);
  const g = f.group;
  // One label, one quantity. A group row names the group, the population it was compared against, and the cases at that
  // step that could not be compared; no label stands for two different numbers on two rows.
  const facts = [
    // The rule's name comes from the registry that defines it, never from a word typed on this page.
    { k: '', v: rule ? (advanced ? rule.advancedName : rule.simpleName) : f.rule },
    { k: 'Process', v: f.processName },
    ...(g ? [
      { k: 'In the group', v: fmtInt(f.scope.cases) + ' cases' },
      { k: 'Compared against', v: fmtInt(f.scope.of) + ' cases with a measurable wait' },
      { k: 'Not compared', v: fmtInt(f.population ? f.population.excluded : 0) + ' cases at this step' },
      { k: 'Share of the compared', v: fmtPct(g.share) },
    ] : [
      // "900 of 900" is a long way of saying every case: when the connection carries every case in the process the fact
      // says so once, and when it carries some the share is the fact. One phrase, in the sentence and on the row.
      { k: 'Cases', v: f.scope.cases === f.scope.of ? fmtInt(f.scope.cases) + ', every case in the process' : fmtInt(f.scope.cases) + ' of ' + fmtInt(f.scope.of) },
    ]),
    ...(f.stepTotalMs && f.processTotalMs ? [{ k: 'Share of the waiting', v: fmtPct(f.stepTotalMs / f.processTotalMs) }] : []),
    // The figure is labelled with what it is. It is the value of the cases, never a saving and never the cost of the wait.
    { k: 'Value of the cases affected', v: f.money.status === 'established' ? moneyDisplay(f.money.minor, f.money.currency) : 'unpriced: ' + f.money.reason },
  ];
  const sentence = findingSentence(f.rule, {
    from: f.scope.stageFrom, to: f.scope.stageTo, cases: f.scope.cases, of: f.scope.of,
    usual: formatDuration(f.mode_detail.medianMs),
    multiple: f.mode_detail.slowFactor,
    count: g ? g.count : null, below: g ? g.belowCount : null,
    boundary: g ? formatDuration(g.boundaryMs) : null, highest: g ? formatDuration(g.highestBelowMs) : null,
  });
  return '<article class="fd-row" data-finding-key="' + esc(f.key) + '" data-rule="' + esc(f.rule) + '">' +
    // The scope appears once, inside the sentence that names the connection it is about. A second line saying the same
    // pair, a line above or a fact beside it, is the same pair printed twice.
    '<div class="fd-main"><p class="fd-sentence">' + esc(sentence) + '</p>' +
    '<div class="fd-facts">' + facts.map((x) => '<span class="fd-fact"><b>' + esc(x.k) + '</b> ' + esc(x.v) + '</span>').join('') + '</div>' +
    '<p class="fd-open-row"><a class="fd-open" href="#/case?f=' + esc(f.key) + '">Open the cases behind this finding</a></p>' +
    (rule ? '<details class="fd-limit"><summary>What this rule does not prove</summary><p>' + esc(rule.limit) + '</p>' +
      (advanced ? '<p class="fd-method"><b>Test:</b> ' + esc(rule.tests) + '</p><p class="fd-method"><b>Threshold:</b> ' + esc(rule.threshold.value + ' ' + rule.threshold.unit) + '</p><p class="fd-method"><b>Computed over:</b> ' + esc(rule.population) + '</p>' : '') +
      '</details>' : '') +
    '</div>' +
    '</article>';
}

export function render(ctx) {
  const { findings, cases, events } = collect();
  // The comparison limit is a field on every finding, so the page prints that field rather than a sentence about it.
  const comparisons = [...new Set(findings.map((f) => (f.comparison && f.comparison.reason) || '').filter(Boolean))];
  const comparisonNote = comparisons.length ? 'Nothing here is compared with an earlier period: ' + comparisons.join('; ') + '.' : '';
  const advanced = document.documentElement.dataset.mode === 'advanced';
  const root = el('section', { class: 'screen-inner fd-screen' });
  const cap = byId('findings');
  root.innerHTML =
    '<div class="fd-head"><div><h1>' + esc(cap ? cap.label : 'What we found') + '</h1>' +
    '<p class="fd-sub">' + fmtInt(findings.length) + (findings.length === 1 ? ' finding' : ' findings') + ' across ' + fmtInt(cases) + ' cases and ' + fmtInt(events) + ' events in this workspace. Every row is computed from the loaded log, and the rule that produced it is on the row.</p></div></div>' +
    (findings.length
      ? ['time', 'groups', 'back'].map((id) => {
          const group = findings.filter((f) => (SECTION[f.rule] || SECTION.repeat).id === id);
          if (!group.length) return '';
          const meta = Object.values(SECTION).find((x) => x.id === id);
          return '<section class="fd-section" data-section="' + id + '"><h2>' + esc(meta.title) + '</h2>' + (meta.note ? '<p class="fd-note">' + esc(meta.note) + '</p>' : '') +
            '<div class="fd-list">' + group.map((f) => row(f, advanced)).join('') + '</div></section>';
        }).join('')
      : '<div class="fd-empty"><h2>Nothing here stands out</h2><p>No rule reported anything on the ' + fmtInt(cases) + ' cases in this workspace. That is what the rules found, not a statement about what they can see: what they cannot see is printed only where the coverage of each rule is known, and it is not known here yet.</p></div>') +
    (comparisonNote ? '<p class="fd-foot">What was not proven: ' + esc(comparisonNote) + '</p>' : '');
  return root;
}
