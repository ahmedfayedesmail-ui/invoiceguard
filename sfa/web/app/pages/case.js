// ONE FINDING'S CASES, AND ONE CASE'S EVENTS. The finding's evidence array holds at most five entries and is a preview;
// the set behind it is read from casesForFinding, which is the one way to read it. Every duration is printed by
// model/duration.js, and nothing here formats milliseconds or composes a sentence the engine already owns.
import { el } from '../components/dom.js';
import { PROCESSES, processLog } from '../model/process-library.js';
import { analyseLog, casesForFinding, WHY_WORDS, populationSentence } from '../model/finding.js';
import { discoverProcess } from '../model/process-graph.js';
import { formatDuration } from '../model/duration.js';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const fmtInt = (n) => Number(n || 0).toLocaleString('en-GB');
const PER = 20;

function collect() {
  const out = [];
  for (const spec of PROCESSES) {
    const log = processLog(spec.id);
    const amount = new Map();
    for (const e of log.events) if (e.amountCents > 0 && !amount.has(e.caseId)) amount.set(e.caseId, e.amountCents);
    const r = analyseLog(log, { environment: 'sample', process: spec.id, amountOf: (c) => amount.get(c) ?? null, currency: 'EUR' });
    const graph = discoverProcess(log, { activityCut: 999 });
    for (const f of r.findings) out.push({ f, graph, processName: spec.name });
  }
  return out;
}

const STYLE = '<style>' +
  '.cd-head{display:flex;align-items:baseline;gap:16px;flex-wrap:wrap;margin:0 0 6px}' +
  '.cd-head h1{font-size:22px;line-height:1.25;letter-spacing:-.01em;margin:0;font-variant-numeric:tabular-nums}' +
  '.cd-scope{margin-left:auto;font-size:12px;color:var(--ink-caption,#6b7280);font-variant-numeric:tabular-nums}' +
  '.cd-back{display:inline-block;font-size:13px;font-weight:600;margin:0 0 12px;color:var(--primary-ink,#1d4ed8);text-decoration:none}' +
  '.cd-sent{font-size:15px;line-height:1.45;margin:0 0 4px;max-width:70ch}' +
  '.cd-meta{font-size:12px;color:var(--ink-caption,#6b7280);margin:0 0 16px}' +
  '.cd-meta b{font-weight:600;color:var(--ink-secondary,#4b5563)}' +
  '.cd-figs{display:grid;grid-template-columns:repeat(3,1fr);border:1px solid var(--line,#e5e7eb);border-radius:10px;overflow:hidden;margin:0 0 20px;background:var(--bg-surface,#fff)}' +
  '.cd-fig{padding:12px 16px;border-left:1px solid var(--line,#e5e7eb)}' +
  '.cd-fig:first-child{border-left:0}' +
  '.cd-fig dt{font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:var(--ink-caption,#6b7280);margin:0 0 3px}' +
  '.cd-fig dd{margin:0;font-size:20px;font-weight:600;font-variant-numeric:tabular-nums}' +
  '.cd-fig small{display:block;font-size:11px;color:var(--ink-caption,#6b7280);margin-top:2px;line-height:1.4}' +
  '.cd-lh{display:flex;align-items:baseline;gap:12px;padding:0 0 8px;border-bottom:1px solid var(--line-strong,#d1d5db);margin:0 0 2px}' +
  '.cd-lh h2{font-size:15px;margin:0;font-weight:600}.cd-ord{margin-left:auto;font-size:12px;color:var(--ink-caption,#6b7280)}' +
  'table.cd{width:100%;border-collapse:collapse;background:var(--bg-surface,#fff)}' +
  '.cd th{text-align:left;font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:var(--ink-caption,#6b7280);font-weight:600;padding:9px 14px;border-bottom:1px solid var(--line,#e5e7eb)}' +
  '.cd th.num,.cd td.num{text-align:right}' +
  '.cd td{padding:9px 14px;border-bottom:1px solid var(--line,#e5e7eb);font-size:13px;font-variant-numeric:tabular-nums}' +
  '.cd a{color:var(--ink-strong,#111827);font-weight:600;text-decoration:none}.cd a:hover{text-decoration:underline}' +
  '.cd-pager{display:flex;gap:12px;align-items:center;padding:12px 0;font-size:12px;color:var(--ink-caption,#6b7280)}' +
  '.cd-pager .n{margin-left:auto;font-variant-numeric:tabular-nums}' +
  '.cd-pager a{font-weight:600;color:var(--primary-ink,#1d4ed8)}' +
  '.cd-ev{display:grid;grid-template-columns:130px minmax(0,1fr) 120px;gap:0 16px;padding:10px 16px;border-bottom:1px solid var(--line,#e5e7eb);background:var(--bg-surface,#fff)}' +
  '.cd-ev .w{font-size:12px;color:var(--ink-caption,#6b7280);font-variant-numeric:tabular-nums}' +
  '.cd-ev .a{font-size:14px}.cd-ev .a small{display:block;font-size:11px;color:var(--ink-caption,#6b7280)}' +
  '.cd-ev .d{text-align:right;font-size:13px;font-variant-numeric:tabular-nums;color:var(--ink-secondary,#4b5563)}' +
  '.cd-ev[data-mark]{background:var(--primary-tint,#eef2ff)}.cd-ev[data-mark] .a{font-weight:600}.cd-ev[data-mark] .d{font-weight:600;color:var(--primary-ink,#1d4ed8)}' +
  '.cd-note{margin:14px 0 0;padding-left:14px;border-left:2px solid var(--line-control,#d1d5db);font-size:13px;line-height:1.55;max-width:70ch;color:var(--ink-secondary,#4b5563)}' +
  '.cd-note b{color:var(--ink,#111827);font-weight:600}' +
  '@media (max-width:767px){.cd-figs{grid-template-columns:repeat(3,1fr)}.cd-fig{padding:8px 9px;border-left:1px solid var(--line,#e5e7eb)}' +
  '.cd-fig:first-child{border-left:0}.cd-fig dt{font-size:9.5px;letter-spacing:.04em}.cd-fig dd{font-size:15px}.cd-fig small{font-size:10px;line-height:1.3}' +
  '.cd-ev{grid-template-columns:1fr auto;gap:2px 12px}.cd-ev .w{grid-column:1;grid-row:1}.cd-ev .a{grid-column:1/-1;grid-row:2}.cd-ev .d{grid-column:2;grid-row:1}' +
  '.cd th:nth-child(4),.cd td:nth-child(4){display:none}}' +
  '</style>';

function listView(entry, q) {
  const { f, graph } = entry;
  const set = casesForFinding(f, graph);
  const pages = Math.max(1, Math.ceil(set.total / PER));
  const page = Math.min(Math.max(parseInt(q.get('p') || '1', 10) || 1, 1), pages);
  // The header says longest wait first, so the list is sorted by the wait the finding measured, descending, and a case
  // with no measurable wait goes last rather than counting as zero. The order the set arrives in is by case id.
  const ordered = set.caseIds.slice().sort((a, b) => {
    const x = set.waitMsFor(a), y = set.waitMsFor(b);
    if (x == null && y == null) return a < b ? -1 : 1;
    if (x == null) return 1;
    if (y == null) return -1;
    return y - x || (a < b ? -1 : 1);
  });
  const rows = ordered.slice((page - 1) * PER, page * PER).map((id) => {
    const ms = set.waitMsFor(id);
    return '<tr><td><a href="#/case?f=' + encodeURIComponent(f.key) + '&c=' + encodeURIComponent(id) + '">' + esc(id) + '</a></td>' +
      '<td class="num">' + (ms == null ? 'not measurable' : formatDuration(ms)) + '</td></tr>';
  }).join('');
  const notMeas = set.notMeasurable.length;
  const compared = set.total;
  const pop = f.population || null;
  const root = el('section', { class: 'screen-inner' });
  root.innerHTML = STYLE +
    '<a class="cd-back" href="#/">&lsaquo; What we found</a>' +
    // The sentence is the finding's own statement, built in the model layer from its figures. Nothing is composed here,
    // and the step is named inside it, so the pair is printed once and no line under it repeats it.
    '<div class="cd-head"><h1>' + fmtInt(set.total) + ' cases</h1>' +
    '<span class="cd-scope">' + esc(entry.processName) + '</span></div>' +
    '<p class="cd-sent">' + esc(f.statement || '') + '</p>' +
    '<dl class="cd-figs">' +
      '<div class="cd-fig"><dt>Cases in this finding</dt><dd>' + fmtInt(compared) + '</dd><small>the cases the rule compared at this step</small></div>' +
      '<div class="cd-fig"><dt>Not measurable</dt><dd>' + fmtInt(notMeas) + '</dd><small>at this step, in no share</small></div>' +
      '<div class="cd-fig"><dt>Examples shown</dt><dd>' + fmtInt(set.preview.length) + '</dd><small>the row shows ' + fmtInt(set.preview.length) + ' of these ' + fmtInt(compared) + ' cases</small></div>' +
    '</dl>' +
    (pop ? '<p class="cd-note">' + esc(populationSentence(pop)) + '</p>' : '') +
    '<div class="cd-lh"><h2>The cases</h2><span class="cd-ord">longest wait first</span></div>' +
    '<table class="cd"><thead><tr><th>Case</th><th class="num">Wait at this step</th></tr></thead><tbody>' + rows + '</tbody></table>' +
    '<div class="cd-pager"><a href="#/case?f=' + encodeURIComponent(f.key) + '&p=' + Math.max(1, page - 1) + '">&lsaquo; Previous</a>' +
      '<a href="#/case?f=' + encodeURIComponent(f.key) + '&p=' + Math.min(pages, page + 1) + '">Next &rsaquo;</a>' +
      '<span class="n">Page ' + page + ' of ' + pages + ' &middot; cases ' + fmtInt((page - 1) * PER + 1) + ' to ' + fmtInt(Math.min(page * PER, set.total)) + ' of ' + fmtInt(set.total) + '</span></div>';
  return root;
}

function caseView(entry, q) {
  const { f, graph } = entry;
  const set = casesForFinding(f, graph);
  const id = q.get('c');
  const ms = set.waitMsFor(id);
  const evs = set.eventsFor(id);
  // The row the finding measured to: the first time the case reaches the step's "to" activity straight after its "from".
  // The preview's own index is used when this case is one of the five, and the same rule finds it otherwise, so the
  // highlight lands on the same row for every case in the set rather than only for the previewed five.
  const derived = evs.findIndex((e, i) => i > 0 && e.activity === set.step.to && evs[i - 1].activity === set.step.from);
  const previewed = (set.preview.find((p) => p.caseId === id) || {}).caseEventIndex;
  const idx = previewed == null ? derived : previewed;
  const why = (set.notMeasurable.find((x) => x.caseId === id) || {}).why;
  const rows = evs.map((e) => {
    const prev = evs[e.index - 1];
    const gap = prev ? e.timestamp - prev.timestamp : null;
    const mark = e.index === idx;
    return '<div class="cd-ev"' + (mark ? ' data-mark' : '') + '>' +
      '<span class="w">' + esc(new Date(e.timestamp).toISOString().slice(0, 16).replace('T', ' ')) + '</span>' +
      '<span class="a">' + esc(e.activity) + (mark ? '<small>the wait this finding measured ends here</small>' : '') + '</span>' +
      '<span class="d">' + (gap == null ? '' : formatDuration(gap)) + '</span></div>';
  }).join('');
  const root = el('section', { class: 'screen-inner' });
  root.innerHTML = STYLE +
    '<a class="cd-back" href="#/case?f=' + encodeURIComponent(f.key) + '">&lsaquo; ' + fmtInt(set.total) + ' cases: ' + esc(set.step.from) + ' &rarr; ' + esc(set.step.to) + '</a>' +
    '<div class="cd-head"><h1>' + esc(id) + '</h1>' +
      '<span class="cd-scope">' + evs.length + ' events &middot; ' + esc(entry.processName) + '</span></div>' +
    '<p class="cd-meta"><b>' + esc(set.step.from) + ' &rarr; ' + esc(set.step.to) + '</b> &middot; ' +
      (ms == null ? 'no measurable wait at this step' : 'waited ' + formatDuration(ms) + ' at this step') + '</p>' +
    (ms == null && why ? '<p class="cd-note"><b>Why it cannot be measured.</b> ' + esc(WHY_WORDS[why] || why) + '</p>' : '') +
    '<div class="cd-lh"><h2>The case, event by event</h2><span class="cd-ord">' + evs.length + ' events, in the order the file records them</span></div>' +
    rows +
    '<p class="cd-note"><b>Where the wait comes from.</b> The step runs from ' + esc(set.step.from) + ' to ' + esc(set.step.to) +
      '; the wait is the time between the two rows, both of which are in this file.</p>';
  return root;
}

export function render(ctx) {
  // The route hands the page its parameters, so this page reads the address through the router rather than parsing it a
  // second time: one place decides what a route key is.
  const q = (ctx && ctx.params) || new URLSearchParams();
  const key = q.get('f');
  const entry = collect().find((x) => x.f.key === key);
  if (!entry) return el('section', { class: 'screen-inner' }, el('p', { text: 'That finding is not in this workspace.' }));
  return q.get('c') ? caseView(entry, q) : listView(entry, q);
}
