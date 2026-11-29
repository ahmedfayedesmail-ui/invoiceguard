// Coverage panel: what this run examined, what it could not, and why. PROVISIONAL SHAPE (docs/ws/e/REQUESTS.md item 10), to be replaced by the engine's own:
// report.coverage = { marketplace, asOf, packs: [{ id, status: 'used' | 'not_used', text }], checks: [{ id, label, status: 'ran' | 'skipped', text, findingCount? }] }
// The list is the engine's, per run. This file never reads a pack folder and never infers a check from the findings. Sentences are shown as they arrive.
// Absent coverage is stated as absent. It is never rendered as "everything was checked".
import { el } from './dom.js';
import { clean } from '../../src/report/text.js';
const F = { root: 'coverage', packs: 'packs', checks: 'checks' };
const isList = (x) => Array.isArray(x);
const li = (x, extra) => el('li', {}, el('b', {}, clean(x.label ?? x.id ?? 'item', 120) + ': '), x.text ? String(x.text) : '', extra ?? null);

export function coverageEl(report) {
  const c = report?.[F.root];
  if (!c || typeof c !== 'object' || (!isList(c[F.packs]) && !isList(c[F.checks]))) {
    return el('details', { class: 'card', id: 'coverage', open: '' }, el('summary', {}, 'What this run examined'),
      el('p', {}, 'This run did not say which fee tables or checks it used. Do not read the list of findings as covering everything. A line that was not flagged may not have been checkable.'));
  }
  const packs = isList(c[F.packs]) ? c[F.packs] : null, checks = isList(c[F.checks]) ? c[F.checks] : null;
  const by = (L, s) => (L ?? []).filter((x) => x?.status === s);
  const head = [c.marketplace ? `Marketplace: ${clean(c.marketplace, 40)}.` : null, c.asOf ? `Audited as of ${clean(c.asOf, 40)}.` : null].filter(Boolean).join(' ');
  const group = (title, L) => (L.length ? el('section', {}, el('h4', {}, `${title} (${L.length})`), el('ul', { class: 'small' }, L.map((x) => li(x, Number.isSafeInteger(x.findingCount) && x.status === 'ran' ? ` ${x.findingCount} flagged. Not flagged does not mean correct.` : null)))) : null);
  const other = (L) => (L ?? []).filter((x) => x?.status !== 'used' && x?.status !== 'not_used' && x?.status !== 'ran' && x?.status !== 'skipped');
  return el('details', { class: 'card', id: 'coverage', open: '' }, el('summary', {}, 'What this run examined'), head ? el('p', {}, head) : null,
    packs ? [group('Fee tables used', by(packs, 'used')), group('Fee tables not used, and why', by(packs, 'not_used'))] : el('p', { class: 'small' }, 'Which fee tables were used was not stated.'),
    checks ? [group('Checks that ran', by(checks, 'ran')), group('Checks skipped, and why', by(checks, 'skipped'))] : el('p', { class: 'small' }, 'Which checks ran was not stated.'),
    other(packs).length + other(checks).length ? el('p', { class: 'small' }, `${other(packs).length + other(checks).length} item(s) came with a status this page does not recognise, so they are not listed as used or checked.`) : null,
    el('p', { class: 'small mut' }, 'This lists what was examined. It is a list of what was looked at, not a statement about what is right.'));
}
