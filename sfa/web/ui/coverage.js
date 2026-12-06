// Coverage panel: what this run examined, what it could not, and why. The shape is the engine's (canonical, from the producer, 7ee7bc2):
// coverage.run { marketplaces[], currencies[], dateRange {first, last}, packSelection }
// coverage.packs[] { id, disposition, usedBy[], validFrom, validTo, reason }
// coverage.perRule: D1..D9, each { ran, reasonNotRun, examined, flagged, clean }  (object keyed by rule id, or an array with an id)
// The list is the engine's, per run. This file never reads a pack folder and never infers a check from the findings. Absent coverage is stated as absent.
import { plural } from './plural.js';
import { el } from './dom.js';
import { proseToken } from './token.js';
import { clean } from '../../src/report/text.js';
const NO_REASON = 'No reason was given, so treat it as not checked.';
const USED = new Set(['selected']), NOT_USED = new Set(['valid_not_used', 'out_of_period', 'held', 'not_selected']);
const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
const range = (p) => (p.validFrom || p.validTo ? ` Valid ${p.validFrom ? 'from ' + proseToken(p.validFrom, 'date', 0) : ''}${p.validTo ? ' to ' + proseToken(p.validTo, 'date', 1) : ''}.` : '');
const packLi = (p) => el('li', { 'data-disposition': clean(p.disposition, 30) }, el('b', {}, (typeof p.label === 'string' && p.label ? String(p.label) : proseToken(p.id, 'fee table', 0)) + ': '), p.reason ? clean(p.reason, 300) + ' ' : (USED.has(p.disposition) ? '' : NO_REASON + ' '), range(p).trim(), Array.isArray(p.usedBy) && p.usedBy.length ? ` Used by ${p.usedBy.map((x, i) => proseToken(x, 'rule', i)).join(', ')}.` : '');
const rules = (pr) => (Array.isArray(pr) ? pr.filter((r) => r && (r.rule !== undefined || r.id !== undefined)).map((r) => [String(r.rule ?? r.id), r]) : isObj(pr) ? Object.entries(pr).filter(([, r]) => isObj(r)) : null);
const group = (title, L) => (L.length ? el('section', {}, el('h4', {}, `${title} (${L.length})`), el('ul', { class: 'small' }, L)) : null);

export function coverageEl(report) {
  const c = report?.coverage;
  const run = isObj(c?.run) ? c.run : null, packs = Array.isArray(c?.packs) ? c.packs : null, rl = rules(c?.perRule);
  if (!run && !packs && !rl) return el('details', { class: 'card', id: 'coverage', open: '' }, el('summary', {}, 'What this run examined'),
    el('p', {}, 'This run did not say which fee tables or checks it used. Do not read the list of findings as covering everything. A line that was not flagged may not have been checkable.'));
  const head = run ? [Array.isArray(run.marketplaces) && run.marketplaces.length ? `Marketplace: ${run.marketplaces.map((x, i) => proseToken(x, 'marketplace', i)).join(', ')}.` : null,
    isObj(run.dateRange) && (run.dateRange.first || run.dateRange.last) ? `Rows dated ${proseToken(run.dateRange.first, 'date', 0)} to ${proseToken(run.dateRange.last, 'date', 1)}.` : null,
    run.bundledFeeTablesConsulted === false ? 'No bundled fee table was consulted. Only fee tables you supplied could be used.' : run.bundledFeeTablesConsulted === true ? 'A bundled fee table was consulted.' : run.packSelection === 'seller_supplied_only' ? 'Only fee tables you supplied were used. No bundled fee table was consulted.' : null].filter(Boolean).join(' ') : '';
  const used = (packs ?? []).filter((p) => USED.has(p?.disposition)), notUsed = (packs ?? []).filter((p) => NOT_USED.has(p?.disposition));
  const unknownP = (packs ?? []).length - used.length - notUsed.length;
  const ran = (rl ?? []).filter(([, r]) => r.ran === true), skipped = (rl ?? []).filter(([, r]) => r.ran === false), unknownR = (rl ?? []).length - ran.length - skipped.length;
  const lbl = (id, r) => (typeof r.label === 'string' && r.label ? r.label : 'Check ' + proseToken(id, 'rule', 0)); // the engine's label verbatim; the fallback is a diagnostic
  // perRule[].limits: the engine's own sentences (thresholds, structural blind spots), printed verbatim under the result. Absent or empty prints nothing.
  const limitsEl = (r) => (Array.isArray(r.limits) && r.limits.some((x) => typeof x === 'string' && x) ? el('ul', { class: 'small mut limits' }, r.limits.filter((x) => typeof x === 'string' && x).map((x) => el('li', {}, clean(x, 400)))) : null);
  const ranLi = ([id, r]) => el('li', {}, el('b', {}, lbl(id, r) + ': '), Number.isSafeInteger(r.examined) && Number.isSafeInteger(r.flagged) ? `${r.examined} examined, ${r.flagged} flagged` : 'ran, but the engine did not give counts', limitsEl(r));
  const skipLi = ([id, r]) => el('li', {}, el('b', {}, lbl(id, r) + ': '), r.reasonNotRun ? clean(r.reasonNotRun, 300) : NO_REASON, limitsEl(r));
  return el('details', { class: 'card', id: 'coverage', open: '' }, el('summary', {}, 'What this run examined'), head ? el('p', { id: 'coverage-run' }, head) : null,
    packs ? [group('Fee tables used', used.map(packLi)), group('Fee tables not used, and why', notUsed.map(packLi))] : el('p', { class: 'small' }, 'Which fee tables were used was not stated.'),
    rl ? [group('Checks that ran', ran.map(ranLi)), group('Checks skipped, and why', skipped.map(skipLi))] : el('p', { class: 'small' }, 'Which checks ran was not stated.'),
    unknownP + unknownR > 0 ? el('p', { class: 'small' }, `${plural(unknownP + unknownR, 'item')} came with a status this page does not recognise, so they are not listed as used or checked.`) : null,
    ran.length ? el('p', { class: 'small', id: 'coverage-note' }, 'Not flagged does not mean correct.') : null,
    el('p', { class: 'small mut' }, 'This is a list of what was looked at, not a statement about what is right.'));
}
