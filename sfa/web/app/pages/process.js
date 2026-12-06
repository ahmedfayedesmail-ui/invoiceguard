// The Process explorer draws a process it was never told about. Every step, connection, wait, loop, variant, entry point
// and the layout itself are computed from the loaded event log by model/process-graph.js. Nothing in this file names a
// stage, a market or a process type; the five sample processes reach the same code and differ only in their numbers.
import { icon } from '../components/ui.js';
import { PROCESSES, processLog } from '../model/process-library.js';
import { discoverProcess, layoutProcess, METRIC } from '../model/process-graph.js';
import { analyseLog } from '../model/finding.js';
import { moneyDisplay } from '../../../src/report/money.js';
import { formatDuration } from '../model/duration.js';
import { RULES } from '../model/rules.js';

const state = { processId: PROCESSES[0].id, cut: 8, zoom: 1, sel: null, drill: null, view: 'graph' };
let host = null;

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fmtInt = (n) => Number(n || 0).toLocaleString('en-GB');
const fmtPct = (x) => (Math.round((x || 0) * 1000) / 10).toFixed(1) + '%';
// The one formatter for a duration. This screen prints no duration of its own.
const fmtWait = (ms) => formatDuration(ms);

/* ---------- the data: one log in, one discovered process out ---------- */
let cache = null;
function data() {
  const key = state.processId + '|' + state.cut;
  if (cache && cache.key === key) return cache.value;
  const spec = PROCESSES.find((p) => p.id === state.processId) || PROCESSES[0];
  const log = processLog(spec.id);
  const graph = discoverProcess(log, { activityCut: state.cut });
  const lay = layoutFor(graph);
  const amount = new Map();
  for (const e of log.events) if (e.amountCents > 0 && !amount.has(e.caseId)) amount.set(e.caseId, e.amountCents);
  const byCase = new Map();
  for (const e of log.events) { let a = byCase.get(e.caseId); if (!a) byCase.set(e.caseId, (a = [])); a.push(e); }
  for (const a of byCase.values()) a.sort((x, y) => x.timestamp - y.timestamp);
  const value = { spec, log, graph, lay, amount, byCase, currency: 'EUR' };
  cache = { key, value };
  return value;
}
const money = (d, ids) => moneyDisplay(ids.reduce((n, id) => n + (d.amount.get(id) || 0), 0), d.currency);

// The panel decides how wide a step may be, so the whole process fits without shrinking its text. Below the readable
// floor the canvas scrolls instead.
function panelWidth() {
  const w = host && host.clientWidth ? host.clientWidth : (typeof window !== 'undefined' ? window.innerWidth : 1200);
  return Math.max(320, w - 84); // the screen's own padding, the graph's padding and a scrollbar allowance
}
function layoutFor(graph) {
  const first = layoutProcess(graph);
  const cols = first.layers.length;
  const panel = panelWidth();
  if (cols > 1 && first.width > panel) {
    const gap = 20;
    const nodeW = Math.max(104, Math.floor((panel - (cols - 1) * gap) / cols));
    return layoutProcess(graph, { nodeW, gapX: gap });
  }
  return first;
}

/* ---------- one figure, its definition, and what it leaves out ---------- */
function kpi(label, value, spec) {
  const rows = [['Definition', spec.definition], ['Denominator', spec.denominator], ['Calculation', spec.calc], ['Source', spec.source], ['Excluded', spec.excluded], ['Not provable', spec.unprovable]];
  return '<div class="pg-kpi"><div class="k-lab">' + esc(label) + '</div><div class="k-val num">' + value + '</div>' +
    '<details class="k-def"><summary>How this is counted</summary>' +
    rows.map(([k, v]) => '<div class="k-row"><span>' + k + '</span><span>' + esc(v) + '</span></div>').join('') +
    '</details></div>';
}

function kpis(d) {
  const g = d.graph;
  const shown = g.edges.filter((e) => e.waitShown);
  const waits = shown.map((e) => e.medianMs).filter((x) => x != null).sort((a, b) => a - b);
  const med = waits.length ? waits[Math.floor(waits.length / 2)] : null;
  const hidden = g.edges.length - shown.length;
  return '<div class="pg-kpis">' +
    kpi('Cases', fmtInt(g.cases), { definition: 'every case in the loaded log, one per case id', denominator: 'itself', calc: 'distinct case ids in the log', source: 'the loaded event log', excluded: 'none', unprovable: 'none' }) +
    kpi('Steps discovered', fmtInt(g.activities), { definition: 'distinct activities the log contains', denominator: 'not a share', calc: 'distinct activity names in the log, before any cut', source: 'the loaded event log', excluded: 'none', unprovable: 'a step the file never recorded cannot appear' }) +
    kpi('Connections shown', fmtInt(g.edges.length), { definition: 'connections between the steps drawn, after the activity cut', denominator: 'not a share', calc: 'distinct step-to-step transitions across all cases', source: 'the loaded event log', excluded: 'movement between two merged activities (' + fmtInt(g.totals.mergedInternalCases) + ' case transitions) is not drawn', unprovable: 'the order of two activities recorded at the same moment' }) +
    kpi('Usual wait between steps', med == null ? '—' : fmtWait(med), { definition: 'the median of the waits on the connections that show a wait', denominator: fmtInt(shown.length) + ' of ' + fmtInt(g.edges.length) + ' connections', calc: 'median of each shown connection\u2019s median wait', source: 'the loaded event log', excluded: hidden ? hidden + ' connections show no wait (a merged step, or mixed precision)' : 'none', unprovable: 'no single wait describes a connection whose cases split into fast and slow' }) +
    '</div>';
}

/* ---------- the graph ---------- */
function wrap(label, max) {
  const words = String(label).split(' ');
  const lines = [];
  let line = '';
  for (const w of words) {
    if (!line) line = w;
    else if ((line + ' ' + w).length <= max) line += ' ' + w;
    else { lines.push(line); line = w; }
  }
  if (line) lines.push(line);
  if (lines.length <= 2) return lines;
  return [lines[0], lines[1].slice(0, max - 1) + '\u2026'];
}
const heat = (share) => (share >= 0.75 ? 3 : share >= 0.25 ? 2 : share > 0 ? 1 : 0);
// A connection's state is carried three ways, so a reader who cannot separate the hues still reads it: a word from a closed
// set, a dash rhythm, and a colour. The comparison is against the usual wait between steps in this process, never a constant.
const EDGE_STATES = {
  faster: { word: 'Fine', dash: null, note: 'at or below the usual wait' },
  'slower-1': { word: 'Watch', dash: '6 3', note: 'up to 30% slower than usual' },
  'slower-2': { word: 'Attention', dash: '2 3', note: 'more than 30% slower than usual' },
  rework: { word: 'Rework', dash: '7 2 2 3', note: 'a step the case had already passed' },
  unknown: { word: 'Not comparable', dash: '1 3', note: 'no single wait is shown for this connection' },
};
function baseWait(g) {
  const m = g.edges.filter((e) => e.waitShown && e.medianMs != null).map((e) => e.medianMs).sort((a, b) => a - b);
  return m.length ? m[Math.floor(m.length / 2)] : null;
}
function edgeState(e, base) {
  if (e.isBack) return 'rework';
  if (!e.waitShown || e.medianMs == null || !base) return 'unknown';
  const r = e.medianMs / base;
  return r <= 1.12 ? 'faster' : r <= 1.3 ? 'slower-1' : 'slower-2';
}

function geometry(d) {
  const { graph, lay } = d;
  const pad = 18;
  const H = lay.height + 96, W = lay.width + pad * 2;
  const box = new Map();
  for (const n of graph.nodes) { const p = lay.positions.get(n.id); box.set(n.id, { x: p.x + pad, y: p.y + pad, w: p.w, h: p.h }); }
  const edges = graph.edges.map((e) => {
    const a = box.get(e.from), b = box.get(e.to);
    if (!a || !b) return null;
    if (e.isBack || e.from === e.to) {
      const sx = a.x + a.w / 2, sy = a.y + a.h, ex = b.x + b.w / 2, ey = b.y + b.h;
      const dip = Math.max(sy, ey) + 30 + Math.min(40, Math.abs(sx - ex) / 6);
      const dx = Math.max(40, Math.abs(ex - sx) / 2);
      const path = 'M' + sx + ',' + sy + ' C' + (sx + dx) + ',' + dip + ' ' + (ex - dx) + ',' + dip + ' ' + ex + ',' + ey;
      return { e, path, lx: (sx + ex) / 2, ly: dip - 8 };
    }
    const sx = a.x + a.w, sy = a.y + a.h / 2, ex = b.x, ey = b.y + b.h / 2;
    const dx = Math.max(30, (ex - sx) / 2);
    const path = 'M' + sx + ',' + sy + ' C' + (sx + dx) + ',' + sy + ' ' + (ex - dx) + ',' + ey + ' ' + ex + ',' + ey;
    return { e, path, lx: (sx + ex) / 2, ly: (sy + ey) / 2 - 7 };
  }).filter(Boolean);
  return { W, H, box, edges };
}

function selectedSet(d) {
  if (!state.sel) return null;
  const keep = new Set();
  if (state.sel.type === 'node') {
    keep.add(state.sel.id);
    for (const e of d.graph.edges) if (e.from === state.sel.id || e.to === state.sel.id) { keep.add(e.id); keep.add(e.from); keep.add(e.to); }
  } else {
    const e = d.graph.edges.find((x) => x.id === state.sel.id);
    if (e) { keep.add(e.id); keep.add(e.from); keep.add(e.to); }
  }
  return keep;
}

function graphSvg(d) {
  const geo = geometry(d);
  const keep = selectedSet(d);
  const base = baseWait(d.graph);
  const showLabels = state.zoom >= 1.15 || !!state.sel;
  const parts = [];
  parts.push('<defs><marker id="pg-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" class="arw"></path></marker></defs>');
  for (const { e, path } of geo.edges) {
    const dim = keep && !keep.has(e.id) ? ' dim' : '';
    const sel = state.sel && state.sel.type === 'edge' && state.sel.id === e.id ? ' sel' : '';
    const st = edgeState(e, base);
    parts.push('<path class="gedge' + dim + sel + '" data-state="' + st + '" data-edge="' + esc(e.id) + '" d="' + path + '" stroke-width="' + e.width + '"' + (EDGE_STATES[st].dash ? ' stroke-dasharray="' + EDGE_STATES[st].dash + '"' : '') + ' marker-end="url(#pg-arrow)"><title>' + esc(EDGE_STATES[st].word + ': ' + EDGE_STATES[st].note) + '</title></path>');
    parts.push('<path class="ghit" data-edge="' + esc(e.id) + '" d="' + path + '" stroke-width="' + Math.max(12, e.width + 8) + '"></path>');
  }
  const placed = [];
  if (showLabels) for (const { e, lx, ly } of geo.edges) {
    const st = edgeState(e, base);
    const text = (e.waitShown ? fmtWait(e.medianMs) : EDGE_STATES[st].word) + ' \u00b7 ' + EDGE_STATES[st].word;
    const w = text.length * 6.2 + 10, h = 15;
    const r = { x: lx - w / 2, y: ly - h + 4, w, h };
    if (placed.some((p) => !(r.x + r.w < p.x || r.x > p.x + p.w || r.y + r.h < p.y || r.y > p.y + p.h))) continue;
    placed.push(r);
    parts.push('<g class="elab" data-elab="' + esc(e.id) + '"><rect x="' + r.x + '" y="' + r.y + '" width="' + w + '" height="' + h + '" rx="3"></rect><text x="' + lx + '" y="' + (r.y + 11) + '" text-anchor="middle">' + esc(text) + '</text></g>');
  }
  for (const n of d.graph.nodes) {
    const b = geo.box.get(n.id);
    const dim = keep && !keep.has(n.id) ? ' dim' : '';
    const sel = state.sel && state.sel.type === 'node' && state.sel.id === n.id ? ' sel' : '';
    const lines = wrap(n.label, 20);
    parts.push('<g class="gnode' + dim + sel + (n.isMerge ? ' merge' : '') + '" data-heat="' + heat(n.share) + '" data-node="' + esc(n.id) + '" transform="translate(' + b.x + ',' + b.y + ')" tabindex="0" role="button" aria-label="' + esc(n.label + ', ' + fmtInt(n.cases) + ' cases') + '">' +
      '<rect class="nb" width="' + b.w + '" height="' + b.h + '" rx="8"></rect>' +
      lines.map((t, i) => '<text class="nl" x="11" y="' + (18 + i * 13) + '">' + esc(t) + '</text>').join('') +
      '<text class="nc num" x="' + (b.w - 11) + '" y="' + (b.h - 9) + '" text-anchor="end">' + fmtInt(n.cases) + '</text></g>');
  }
  return '<svg class="pg-svg" width="' + geo.W + '" height="' + geo.H + '" viewBox="0 0 ' + geo.W + ' ' + geo.H + '" role="img" aria-label="Process graph discovered from the loaded event log">' + parts.join('') + '</svg>';
}

function legend(d) {
  const base = baseWait(d.graph);
  return '<div class="pg-legend">' +
    '<div class="lg-row"><span class="lg-lab">Connection</span>' +
      Object.entries(EDGE_STATES).map(([k, v]) => '<span class="lg"><svg width="26" height="10" aria-hidden="true"><line x1="1" y1="5" x2="25" y2="5" class="lg-line" data-state="' + k + '"' + (v.dash ? ' stroke-dasharray="' + v.dash + '"' : '') + ' stroke-width="2"></line></svg>' + v.word + '</span>').join('') +
      '<span class="lg-src">Colour and dash say how the connection\u2019s usual wait compares with the usual wait between steps here (' + (base == null ? '\u2014' : fmtWait(base)) + '). Source: the waits in the loaded event log.</span></div>' +
    '<div class="lg-row"><span class="lg-lab">Line weight</span>' +
      '<span class="lg-src">How many times the connection was crossed, across every case: a case that crossed it twice is two crossings here and one case in the tables. Source: the loaded event log.</span></div>' +
    '<div class="lg-row"><span class="lg-lab">Step</span>' +
      [3, 2, 1, 0].map((h, i) => '<span class="lg"><i class="sw h' + h + '"></i>' + ['75% or more', '25\u201375%', 'up to 25%', 'none'][i] + '</span>').join('') +
      '<span class="lg-src">' + esc(METRIC.label) + ': ' + esc(METRIC.definition) + '. Source: ' + esc(METRIC.source) + '.</span></div>' +
    '</div>';
}

/* ---------- the side panel ---------- */
function inspector(d) {
  const g = d.graph;
  const name = (id) => (id === '__other' ? g.merge.label : id);
  if (!state.sel || state.sel.type === 'paths') {
    const top = g.variants.slice(0, 5);
    const firstPath = (top[0] || { activities: [] }).activities;
    // A list where every row reads the same is not a list: each row starts where it leaves the most common path.
    const differing = (v) => { let i = 0; while (i < v.activities.length && i < firstPath.length && v.activities[i] === firstPath[i]) i += 1; return { shared: i, rest: v.activities.slice(i) }; };
    return '<aside class="pg-insp"><div class="insp-title">Nothing selected</div>' +
      '<p class="insp-note">Click a step or a connection to see the cases behind it, its waits and where it goes next.</p>' +
      '<div class="section-head"><div class="section-title">Paths the cases took</div><div class="section-note">' + fmtInt(g.variants.length) + ' distinct paths</div></div>' +
      top.map((v) => { const d = differing(v); const head = d.shared ? '\u2026 ' + d.shared + ' shared \u203a ' : ''; const rest = d.rest.length ? d.rest.slice(0, 3).join(' \u203a ') + (d.rest.length > 3 ? ' \u203a \u2026' : '') : 'the same path'; return '<button class="pg-var" data-act="open-variant" data-variant="' + esc(v.id) + '"><span class="v-bar"><i style="width:' + Math.max(2, Math.round(v.share * 100)) + '%"></i></span><span class="v-lab" title="' + esc(v.activities.join(' \u203a ')) + '">' + esc(head + rest) + '</span><span class="v-n num">' + fmtInt(v.cases) + '</span></button>'; }).join('') +
      '</aside>';
  }
  if (state.sel.type === 'node') {
    const n = g.nodes.find((x) => x.id === state.sel.id);
    if (!n) return '<aside class="pg-insp"></aside>';
    const inE = g.edges.filter((e) => e.to === n.id), outE = g.edges.filter((e) => e.from === n.id);
    const row = (e, dir) => '<button class="pg-link" data-edge="' + esc(e.id) + '"><span>' + esc(name(dir === 'in' ? e.from : e.to)) + '</span><span class="num">' + fmtInt(e.cases) + '</span><span class="num muted">' + (e.waitShown ? fmtWait(e.medianMs) : '\u2014') + '</span></button>';
    return '<aside class="pg-insp">' +
      '<div class="insp-title">' + esc(n.label) + '</div>' +
      '<div class="insp-fig num">' + fmtInt(n.cases) + ' cases</div>' +
      '<div class="insp-sub">' + fmtPct(n.share) + ' of ' + fmtInt(g.cases) + ' cases passed through this step \u00b7 ' + money(d, n.caseIds) + ' of transaction value</div>' +
      (n.isMerge ? '<p class="insp-warn">This node groups ' + n.merged.length + ' activities with few cases. Its count is exact; its waits are not shown because the waits of the activities it groups are not comparable.</p>' : '') +
      '<div class="section-head"><div class="section-title">Came from</div></div>' + (inE.length ? inE.map((e) => row(e, 'in')).join('') : '<p class="insp-note">Nothing leads here: this is where the cases start.</p>') +
      '<div class="section-head"><div class="section-title">Went to</div></div>' + (outE.length ? outE.map((e) => row(e, 'out')).join('') : '<p class="insp-note">Nothing follows: the cases end here.</p>') +
      '<button class="btn btn-primary btn-sm insp-open" data-act="open-cases" data-kind="node" data-id="' + esc(n.id) + '">' + icon('cases', 13) + 'Open ' + fmtInt(n.caseIds.length) + ' cases</button>' +
      '</aside>';
  }
  const e = g.edges.find((x) => x.id === state.sel.id);
  if (!e) return '<aside class="pg-insp"></aside>';
  return '<aside class="pg-insp">' +
    '<div class="insp-title">' + esc(name(e.from)) + ' \u2192 ' + esc(name(e.to)) + '</div>' +
    '<div class="insp-fig num">' + fmtInt(e.cases) + ' cases</div>' +
    '<div class="insp-sub">' + fmtPct(e.share) + ' of ' + fmtInt(g.cases) + ' cases took this connection' + (e.traversals > e.cases ? ' \u00b7 crossed ' + fmtInt(e.traversals) + ' times in all' : '') + (e.isBack ? ' \u00b7 a step the case had already passed: rework' : '') + '</div>' +
    '<div class="pg-rows">' +
      '<div><span>Usual wait</span><span class="num">' + (e.waitShown ? fmtWait(e.medianMs) : '\u2014') + '</span></div>' +
      '<div><span>Nine in ten waited less than</span><span class="num">' + (e.waitShown ? fmtWait(e.p90Ms) : '\u2014') + '</span></div>' +
      '<div><span>Known to</span><span>' + (e.precision === 'time' ? 'the minute' : e.precision === 'day' ? 'the day' : 'mixed') + '</span></div>' +
      '<div><span>State</span><span class="pg-state" data-state="' + edgeState(e, baseWait(g)) + '">' + EDGE_STATES[edgeState(e, baseWait(g))].word + '</span></div>' +
      '<div><span>Transaction value</span><span class="num">' + money(d, e.caseIds) + '</span></div>' +
    '</div>' +
    (e.waitReason ? '<p class="insp-warn">' + esc(e.waitReason) + '</p>' : '') +
    (caseFactsFor(d, e).length ? caseFactsFor(d, e).map((f) => '<p class="insp-fact">' + esc(f.statement) + ' <span class="muted">Case ' + esc(f.caseId) + '.</span></p>').join('') : '') +
    '<button class="btn btn-primary btn-sm insp-open" data-act="open-cases" data-kind="edge" data-id="' + esc(e.id) + '">' + icon('cases', 13) + 'Open ' + fmtInt(e.caseIds.length) + ' cases</button>' +
    '</aside>';
}

// Detection keeps a single case; classification does not put it in the findings list. It is shown here, at the step, and it
// opens the case itself, so a real case is never dropped for being alone.
function caseFactsFor(d, edge) {
  return findingsOf(d).caseFacts.filter((f) => f.stageFrom === edge.from && f.stageTo === edge.to);
}

/* ---------- the drill: the cases behind a figure ---------- */
function drillView(d) {
  const { kind, id } = state.drill;
  const g = d.graph;
  const src = kind === 'node' ? g.nodes.find((n) => n.id === id) : g.edges.find((e) => e.id === id);
  if (!src) return '';
  const ids = src.caseIds || [];
  const shown = ids.slice(0, 200);
  const name = (x) => (x === '__other' ? g.merge.label : x);
  const title = kind === 'node' ? name(id) : name(src.from) + ' \u2192 ' + name(src.to);
  const rows = shown.map((cid) => {
    const evs = d.byCase.get(cid) || [];
    let wait = '\u2014';
    if (kind === 'edge') { for (let i = 1; i < evs.length; i += 1) if (evs[i - 1].activity === src.from && evs[i].activity === src.to) { wait = fmtWait(evs[i].timestamp - evs[i - 1].timestamp); break; } }
    else if (evs.length) wait = fmtWait(evs[evs.length - 1].timestamp - evs[0].timestamp);
    return '<tr><td class="num">' + esc(cid) + '</td><td>' + esc(evs.map((x) => x.activity).join(' \u203a ')) + '</td><td class="r num">' + wait + '</td><td class="r num">' + moneyDisplay(d.amount.get(cid) || 0, d.currency) + '</td></tr>';
  }).join('');
  return '<div class="pg-drill" data-modal="1"><div class="dh"><div class="dh-title">' + esc(title) + '</div><div class="dh-sub">' + fmtInt(ids.length) + ' cases' + (ids.length > shown.length ? ' \u00b7 showing ' + fmtInt(shown.length) + ' of ' + fmtInt(ids.length) : '') + '</div><button class="btn btn-sm" data-act="close-drill">Close</button></div>' +
    '<div class="table-wrap"><table class="dt"><thead><tr><th>Case</th><th>Path</th><th class="r">' + (kind === 'edge' ? 'This wait' : 'Through the case') + '</th><th class="r">Amount</th></tr></thead><tbody>' + rows + '</tbody></table></div></div>';
}

/* ---------- where the waiting is: the finding object, rendered ---------- */
// This panel renders findings computed by model/finding.js from the whole log. It does not decide what a finding is, it does
// not compose a sentence, and the cut above the graph does not reach it: a display control decides what is drawn.
function findingsOf(d) {
  return analyseLog(d.log, { environment: 'sample', process: state.processId, amountOf: (c) => d.amount.get(c) ?? null, currency: d.currency });
}
// The rule's name comes from the registry, and nothing else is added to it: a reader does not need to be told that a
// detector is an extreme mode, and a note addressed to me is not a note to them.
const ruleName = (ruleId) => {
  const r = RULES.find((x) => x.id === (ruleId === 'median+separation' ? 'separation' : ruleId));
  return r ? r.simpleName : ruleId;
};
function bottlenecks(d) {
  const g = d.graph;
  const { findings, observations, noBaseline } = findingsOf(d);
  const name = (id) => (id === '__other' ? g.merge.label : id);
  // The order is the model's (the wait each finding accounts for, then the cases), and the note says so: a reader who
  // sees 900 cases above 8 cases is owed the rule that put them in that order.
  const head = '<div class="section-head"><div class="section-title">Where the waiting is</div><div class="section-note">' + fmtInt(findings.length) + (findings.length === 1 ? ' finding' : ' findings') + ' from the whole log, whatever the graph is set to draw, ordered by the wait each one accounts for</div></div>';
  const obsOf = (from, to) => observations.find((o) => o.stageFrom === from && o.stageTo === to);
  if (!findings.length) {
    const busiest = observations.slice().sort((x, y) => y.cases - x.cases)[0];
    const nb = busiest ? noBaseline.find((n) => n.stageFrom === busiest.stageFrom && n.stageTo === busiest.stageTo) : null;
    const why = busiest ? ' The busiest step, ' + esc(name(busiest.stageFrom)) + ' \u2192 ' + esc(name(busiest.stageTo)) + ', has no baseline yet: ' + (nb && nb.reason === 'too-thin' ? 'too few measurable cases to compare groups' : nb && nb.reason === 'mostly-not-measurable' ? 'most of its cases have no usable wait' : 'its waits do not form two groups with a gap between them') + '. The slowest ' + (busiest.tail ? fmtPct(busiest.tail.share) : '0%') + ' of its cases are a tail, not a group, and a tail on its own is the shape of the distribution.' : '';
    return head + '<p class="pg-note">No step shows two groups with a gap between them, and no case came back, so nothing here stands out.' + why + ' This is not a clean bill of health: a group waiting two or three times as long is not what this test can see.</p>';
  }
  return head + findings.map((f) => {
    const g2 = f.group;
    const obs = obsOf(f.scope.stageFrom, f.scope.stageTo);
    // One fact per line, each with its own label. A reader should not have to parse a paragraph of engine notes to find
    // the two numbers they came for, and commentary addressed to me does not belong on a screen.
    const rows = g2
      ? [
        ['In the group', fmtInt(g2.count) + ' cases, ' + fmtPct(g2.share) + ' of those compared'],
        ['The boundary', fmtWait(g2.boundaryMs) + ' or longer'],
        ['Everyone else', fmtInt(g2.belowCount) + ' waited ' + fmtWait(g2.highestBelowMs) + ' or less'],
        ['Separation', g2.separation.toFixed(1) + '\u00d7 the highest wait below, ' + g2.materiality.toFixed(1) + '\u00d7 the median below'],
      ]
      : f.kind === 'repeat'
        ? [['Went back', fmtInt(f.scope.cases) + ' of ' + fmtInt(f.scope.of) + ' cases']]
        : [['Cases', f.scope.cases === f.scope.of ? 'every case in the process took this connection (' + fmtInt(f.scope.cases) + ')' : fmtInt(f.scope.cases) + ' of ' + fmtInt(f.scope.of) + ' took this connection'], ['Usual wait', fmtWait(f.mode_detail.medianMs)]];
    if (f.population) rows.push(['At this step', fmtInt(f.population.measurable) + ' compared, ' + fmtInt(f.population.excluded) + ' not measurable']);
    if (obs && obs.tail && obs.tail.count) rows.push(['Tail', 'the slowest ' + fmtPct(obs.tail.share) + ' (' + fmtInt(obs.tail.count) + ' cases, ' + fmtWait(obs.tail.totalMs) + '), not counted as a finding']);
    const detail = rows.map(([k, v]) => '<span class="bn-fact"><b>' + esc(k) + '</b> ' + esc(v) + '</span>').join('');
    return '<button class="pg-bn" data-edge="' + esc((g.edges.find((e) => e.from === f.scope.stageFrom && e.to === f.scope.stageTo) || {}).id || '') + '" data-finding-key="' + esc(f.key) + '" data-rule="' + esc(f.rule) + '">' +
      '<span class="bn-main">' + esc(name(f.scope.stageFrom)) + ' \u2192 ' + esc(name(f.scope.stageTo)) + '</span>' +
      // One quantity in this slot on every card: the cases the finding is about. The slot carried a duration on a group
      // card and a count on the others, so the same position meant two things and neither could be compared with the next.
      '<span class="bn-fig num">' + fmtInt(f.scope.cases) + ' cases</span>' +
      '<span class="bn-sub">' + detail + '</span>' +
      '<span class="bn-rule">found by ' + esc(ruleName(f.rule)) + (f.confidence.level === 'low' ? ' \u00b7 low confidence' : '') + '</span></button>';
  }).join('');
}

/* ---------- the same edges as a table ---------- */
function table(d) {
  const g = d.graph;
  const name = (id) => (id === '__other' ? g.merge.label : id);
  return '<div class="table-wrap"><table class="dt pg-table"><thead><tr><th>From</th><th>To</th><th class="r">Cases</th><th class="r">Crossings</th><th class="r">Share</th><th class="r">Usual wait</th><th>Note</th></tr></thead><tbody>' +
    g.edges.map((e) => '<tr data-edge="' + esc(e.id) + '"><td>' + esc(name(e.from)) + '</td><td>' + esc(name(e.to)) + '</td><td class="r num">' + fmtInt(e.cases) + '</td><td class="r num">' + fmtInt(e.traversals) + '</td><td class="r num">' + fmtPct(e.share) + '</td><td class="r num">' + (e.waitShown ? fmtWait(e.medianMs) : '\u2014') + '</td><td class="muted">' + esc(e.isBack ? 'Rework' : e.waitReason || '') + '</td></tr>').join('') +
    '</tbody></table></div>';
}

function narrow(d) {
  const g = d.graph;
  return '<div class="pg-narrow">' +
    '<div class="section-head"><div class="section-title">Steps, most cases first</div><div class="section-note">cases that reached the step</div></div>' +
    '<div class="table-wrap"><table class="dt pg-steps"><thead><tr><th>Step</th><th class="r">Cases</th><th class="r">Share</th></tr></thead><tbody>' +
    g.nodes.slice().sort((a, b) => b.cases - a.cases).map((n) => '<tr data-node="' + esc(n.id) + '"><td>' + esc(n.label) + '</td><td class="r num">' + fmtInt(n.cases) + '</td><td class="r num">' + fmtPct(n.share) + '</td></tr>').join('') +
    '</tbody></table></div>' + bottlenecks(d) +
    '<div class="section-head"><div class="section-title">Connections</div><div class="section-note">' + fmtInt(g.edges.length) + ' shown</div></div>' + table(d) + '</div>';
}

/* ---------- the screen ---------- */
function render() {
  const d = data();
  const g = d.graph;
  const isNarrow = typeof window !== 'undefined' && window.innerWidth <= 860;
  const options = PROCESSES.map((p) => '<option value="' + p.id + '"' + (p.id === state.processId ? ' selected' : '') + '>' + esc(p.name) + '</option>').join('');
  const cuts = [4, 6, 8, 10, 12, 999];
  return '<div class="screen-inner pg">' +
    '<header class="screen-head"><div class="h-main"><h1 class="screen-title">Process explorer</h1>' +
      '<div class="screen-scope"><span>' + esc(d.spec.name) + ' \u00b7 discovered from ' + fmtInt(g.events) + ' events in ' + fmtInt(g.cases) + ' cases</span></div></div>' +
      '<div class="head-actions"><button class="btn btn-sm" data-act="toggle-view">' + icon('queue', 13) + (state.view === 'graph' ? 'Table view' : 'Graph view') + '</button>' +
      '<button class="btn btn-primary btn-sm" data-act="open-all">' + icon('cases', 13) + 'Open ' + fmtInt(g.cases) + ' cases</button></div></header>' +
    '<div class="pg-controls">' +
      '<label class="pg-ctl"><span>Process</span><select class="select" data-act="pick-process">' + options + '</select></label>' +
      '<label class="pg-ctl"><span>Keep up to</span><select class="select" data-act="pick-cut">' + cuts.map((c) => '<option value="' + c + '"' + (c === state.cut ? ' selected' : '') + '>' + (c >= 999 ? 'all ' + fmtInt(g.activities) : c) + '</option>').join('') + '</select></label>' +
      '<span class="pg-ctl-note" data-drawn="' + fmtInt(g.nodes.length) + '">' + fmtInt(g.nodes.length) + ' of ' + fmtInt(g.activities) + ' steps drawn' + (g.merge.label ? ', the ' + g.merge.merged.length + ' quietest merged into ' + esc(g.merge.label) + ' which carries a count and no wait' : ', every step in the log') + '.</span>' +
      '<button class="btn btn-sm" data-act="open-paths">' + icon('variants', 13) + 'Paths (' + fmtInt(g.variants.length) + ')</button>' +
      '<span class="pg-zoombtns">' +
        '<button data-act="zoom-out" aria-label="Zoom out" title="Zoom out">' + icon('minus', 14) + '</button>' +
        '<button data-act="zoom-in" aria-label="Zoom in" title="Zoom in">' + icon('plus', 14) + '</button>' +
        '<button data-act="zoom-fit" aria-label="Fit to width" title="Fit to width">' + icon('maximize', 13) + '</button>' +
      '</span>' +
    '</div>' +
    kpis(d) +
    (state.view === 'table' ? table(d) : isNarrow ? narrow(d) : '<div class="pg-body"><div class="pg-canvas" id="pg-canvas"><div class="pg-zoombox" style="transform:scale(' + state.zoom + ')">' + graphSvg(d) + '</div></div>' + (state.sel ? '<button class="pg-drawer-close" data-act="close-panel" aria-label="Close the panel">' + icon('x', 14) + '</button>' + inspector(d) : '') + '</div>' + legend(d) + bottlenecks(d)) +
    (state.drill ? drillView(d) : '') +
    '</div>';
}

function paint() { if (host) { host.innerHTML = render(); requestAnimationFrame(fit); } }

// The graph opens fitted to the panel it is drawn in: a reader must not have to scroll to discover that the process
// continues to the right. Zoom buttons then move away from that fitted scale.
function fit() {
  if (!host) return;
  const canvas = host.querySelector('.pg-canvas');
  const box = host.querySelector('.pg-zoombox');
  const svg = box && box.querySelector('svg');
  if (!canvas || !svg) return;
  // Measure what is actually drawn, not the drawing's nominal width: the nominal size leaves a band below a one-row flow
  // and clips the last node when the nominal width is a few pixels wider than the panel.
  let w = Number(svg.getAttribute('width')) || 1;
  let h = Number(svg.getAttribute('height')) || 1;
  try { const bb = svg.getBBox(); if (bb && bb.width > 0) { w = bb.x + bb.width; h = bb.y + bb.height; } } catch {}
  const avail = Math.max(120, canvas.clientWidth - 12);
  const raw = avail / w;
  // Past a third smaller the labels stop being readable, so below that the canvas scrolls at a legible size instead.
  const z = Math.min(1, Math.max(0.66, raw));
  state.zoom = Math.round(z * 100) / 100;
  box.style.transform = 'scale(' + state.zoom + ')';
  box.style.width = Math.round(w * state.zoom) + 'px';
  box.style.height = Math.round(h * state.zoom) + 'px';
  canvas.style.height = Math.max(180, Math.round(h * state.zoom) + 16) + 'px';
}

function on(event) {
  const t = event.target.closest('[data-act], [data-node], [data-edge]');
  if (!t) return;
  if (t.dataset.node) { state.sel = { type: 'node', id: t.dataset.node }; paint(); return; }
  if (t.dataset.edge) { state.sel = { type: 'edge', id: t.dataset.edge }; state.drill = null; paint(); return; }
  const act = t.dataset.act;
  if (act === 'pick-process') { state.processId = t.value; state.sel = null; state.drill = null; cache = null; paint(); }
  else if (act === 'pick-cut') { const v = Number(t.value); state.cut = v >= 999 ? 999 : v; state.sel = null; cache = null; paint(); }
  else if (act === 'zoom-in') { state.zoom = Math.min(2.5, Math.round((state.zoom + 0.15) * 100) / 100); paint(); }
  else if (act === 'zoom-out') { state.zoom = Math.max(0.3, Math.round((state.zoom - 0.15) * 100) / 100); paint(); }
  else if (act === 'zoom-fit') { paint(); }
  else if (act === 'toggle-view') { state.view = state.view === 'graph' ? 'table' : 'graph'; paint(); }
  else if (act === 'open-cases') { state.drill = { kind: t.dataset.kind, id: t.dataset.id }; paint(); }
  else if (act === 'open-all') { const g = data().graph; state.drill = { kind: 'node', id: g.entry || g.nodes[0].id }; paint(); }
  else if (act === 'open-variant') { const v = data().graph.variants.find((x) => x.id === t.dataset.variant); if (v) state.sel = { type: 'node', id: v.activities[0] }; paint(); }
  else if (act === 'close-drill') { state.drill = null; paint(); }
  else if (act === 'open-paths') { state.sel = { type: 'paths', id: '' }; paint(); }
  else if (act === 'close-panel') { state.sel = null; paint(); }
}
function onKey(e) {
  if (e.key !== 'Escape') return;
  if (state.drill) { state.drill = null; paint(); }
  else if (state.sel) { state.sel = null; paint(); }
}

/* ---------- invariants a test can run against the real page ---------- */
function screenInvariants() {
  const out = [];
  const check = (name, ok, detail) => out.push({ name, ok: !!ok, detail });
  const d = data();
  const g = d.graph;
  const ids = new Set(g.nodes.map((n) => n.id));
  check('every connection starts and ends on a drawn step', g.edges.every((e) => ids.has(e.from) && ids.has(e.to)), g.edges.length + ' connections, ' + g.nodes.length + ' steps');
  const byCase = new Map();
  for (const e of d.log.events) { let a = byCase.get(e.caseId); if (!a) byCase.set(e.caseId, (a = new Set())); a.add(e.activity); }
  const sets = [...byCase.values()];
  const wrong = g.nodes.filter((n) => n.kind === 'activity' && n.caseIds.length !== sets.filter((s) => s.has(n.id)).length);
  check('each step count equals the cases that recorded it', wrong.length === 0, wrong.map((n) => n.id).join(', ') || 'all ' + g.nodes.length + ' steps agree');
  const merged = g.edges.filter((e) => e.from === '__other' || e.to === '__other');
  check('a merged step carries a count and no wait', merged.every((e) => !e.waitShown && !!e.waitReason), merged.length + ' connections touch a merged step');
  const kpiDefs = document.querySelectorAll('.pg-kpi');
  check('every figure on the strip carries its definition', kpiDefs.length > 0 && [...kpiDefs].every((k) => k.querySelectorAll('.k-row').length === 6), kpiDefs.length + ' figures');
  const text = document.body.innerText;
  check('no figure is painted as a failure', !/an amount that could not be read|NaN|Infinity|Total unavailable/.test(text), 'scanned ' + text.length + ' characters');
  const open = document.querySelector('[data-act="open-cases"]');
  if (open && state.sel) {
    const printed = Number((open.textContent.match(/[\d,]+/) || ['0'])[0].replace(/,/g, ''));
    const real = state.sel.type === 'node' ? (g.nodes.find((n) => n.id === state.sel.id) || {}).caseIds : (g.edges.find((e) => e.id === state.sel.id) || {}).caseIds;
    check('the open button prints the number of cases it opens', printed === (real || []).length, 'button ' + printed + ' \u00b7 set ' + ((real || []).length));
  }
  return out;
}

export function mount(node) {
  host = node;
  host.addEventListener('click', on);
  host.addEventListener('change', on);
  document.addEventListener('keydown', onKey);
  window.addEventListener('resize', fit);
  paint();
  return () => { host.removeEventListener('click', on); host.removeEventListener('change', on); document.removeEventListener('keydown', onKey); window.removeEventListener('resize', fit); host = null; };
}

export { screenInvariants };
