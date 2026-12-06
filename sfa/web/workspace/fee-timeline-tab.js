// N1: the "Fee timeline" tab of one client. Reads only what the opened workspace stored (fee-level digests and cited lines).
// Observations only: no claim wording, no money total, estimates marked and kept apart. All text goes through textContent (el) and clean().
import { loadClientTimeline, filterTimeline, filterOptions, NONE_MARKETPLACE } from '../../src/office/fee-timeline.js';
import { buildDossierZip, DossierError, EXCERPT_LABEL } from '../../src/office/fee-dossier.js';

const FILTERS = [['marketplace', 'Marketplace'], ['currency', 'Currency'], ['sku', 'SKU'], ['feeLine', 'Fee line']];
const STATE_TEXT = { ok: 'Fee levels stored', pruned: 'Summary only (removed by retention)', no_digest: 'Stored before fee levels were kept: import again', digest_error: 'Fee levels could not be read' };

export async function renderFeeTimeline(body, { ws, client, ui, el, clean, formatMinor, note, say, rerender }) {
  let tl; try { tl = await loadClientTimeline(ws, client.id); } catch (e) { return note('t-held', e?.message ? clean(String(e.message), 300) : 'The stored periods could not be read.'); }
  if (!ui.tl || ui.tl.clientId !== client.id) ui.tl = { clientId: client.id, marketplace: '', currency: '', sku: '', feeLine: '', limit: 50 };
  const st = ui.tl; const opts = filterOptions(tl);
  const view = filterTimeline(tl, st);
  const val = (k, v) => (k === 'marketplace' && v === '' ? NONE_MARKETPLACE : v);   // an empty marketplace is a real value, distinct from "All"
  const txt = (k, v) => (k === 'marketplace' && v === '' ? 'Blank marketplace, none given' : clean(v, 60));
  const sel = (k, label) => { const s = el('select', { id: 'tl-f-' + k, 'aria-label': label, style: 'width:100%;max-width:100%' }, [el('option', { value: '' }, 'All'), ...opts[k].map((v) => el('option', { value: val(k, v), selected: val(k, v) === st[k] }, txt(k, v)))]); s.addEventListener('change', () => { st[k] = s.value; st.limit = 50; rerender(); }); return el('div', { style: 'min-width:0' }, el('label', { for: 'tl-f-' + k }, label), s); };
  const cur = (m, c) => (m == null ? 'not shown' : `${formatMinor(m, c)} ${c}`);
  const ref = (r) => el('div', { class: 'fx' }, `${clean(r.periodLabel ?? '', 40)}, file ${clean(String(r.fileSha256 ?? 'unknown').slice(0, 12), 12)}, line ${Number(r.line)}, ${clean(String(r.day ?? ''), 12)}` + (st.excerpts ? (r.lineText ? ` (${EXCERPT_LABEL}): ` + clean(r.lineText, 300) : ' (line text not stored)') : ' (line text not included)'));
  const series = (g) => `${clean(g.sku, 60)} · ${clean(g.feeLine, 60)} · ${clean(g.marketplace || 'no marketplace', 60)} · ${clean(g.currency, 8)}`;

  const periodsT = el('div', { class: 'tbl', style: 'overflow-x:auto;max-width:100%' }, el('table', { id: 'tl-periods', style: 'min-width:36rem;white-space:nowrap' }, el('thead', {}, el('tr', {}, ['Period', 'From', 'To', 'Run', 'Tool version', 'State'].map((h) => el('th', {}, h)))),
    el('tbody', {}, tl.periods.map((p) => el('tr', { 'data-period': p.periodId }, el('td', {}, clean(p.label, 40)), el('td', {}, clean(p.start ?? 'unknown', 12)), el('td', {}, clean(p.end ?? 'unknown', 12)), el('td', { class: 'num' }, String(p.runSeq ?? '')), el('td', {}, clean(p.toolVersion ?? '', 20)), el('td', {}, STATE_TEXT[p.state] ?? p.state))))));
  const notes = [...tl.gaps.map((g) => `Between ${g.afterLabel ?? 'the start'} and ${g.beforeLabel}: ${g.text}`), ...tl.versionChanges.map((v) => `${v.fromLabel} to ${v.toLabel}: ${v.text}`), ...tl.sharedFiles.map((s) => `File ${s.fileSha256.slice(0, 12)} is stored under ${s.labels.join(', ')}. ${s.text}`)];
  const changes = view.boundaryChanges.slice(0, st.limit);
  const changesT = view.boundaryChanges.length ? el('div', { id: 'tl-changes' }, changes.map((b) => el('div', { class: 'card tl-change', 'data-sku': b.sku, style: 'margin:8px 0' },
    el('div', { style: 'overflow-wrap:anywhere' }, el('b', {}, clean(b.sku, 60)), ` · ${clean(b.feeLine, 60)} · ${clean(b.marketplace || 'no marketplace', 60)} · ${clean(b.currency, 8)}`),
    el('div', {}, `${clean(b.fromLabel, 40)} to ${clean(b.toLabel, 40)}: per unit ${cur(b.fromPerUnitMinor, b.currency)} to ${cur(b.toPerUnitMinor, b.currency)} (${b.direction})`),
    el('div', { class: 'est' }, b.estimateUnavailable ? clean(b.estimateUnavailable, 200) : b.estimate ? 'Estimate only, not a claim: about ' + cur(b.estimate.minor, b.currency) + ' *' : 'No estimate for this change.'),
    b.estimateRefused ? el('div', { class: 'small mut' }, b.estimateRefused.map((x) => clean(x, 300)).join(' ')) : null,
    el('div', { class: 'small mut' }, clean(b.gapNote, 300)),
    el('details', {}, el('summary', {}, 'Source lines on both sides'), el('div', { class: 'small' }, 'Earlier period'), b.lastSeenAtOld.map(ref), el('div', { class: 'small' }, 'Later period'), b.firstSeenAtNew.map(ref))))) : el('p', { id: 'tl-nochange', class: 'mut' }, 'No level change between periods is visible for this selection. That does not mean none happened inside a period or where data is missing.');
  const periodsShown = tl.periods;
  const seriesT = view.timelines.length ? el('div', { class: 'tbl', style: 'overflow-x:auto;max-width:100%' }, el('table', { id: 'tl-series', style: 'min-width:30rem' }, el('thead', {}, el('tr', {}, [el('th', { style: 'min-width:16rem' }, 'Series'), ...periodsShown.map((p) => el('th', { style: 'min-width:11rem' }, clean(p.label, 40)))])),
    el('tbody', {}, view.timelines.slice(0, st.limit).map((g) => el('tr', {}, el('td', { style: 'overflow-wrap:anywhere' }, series(g)), ...periodsShown.map((p) => { const pt = g.points.find((x) => x.periodId === p.periodId);
      if (!pt) return el('td', { class: 'mut' }, p.state === 'ok' ? 'not seen' : 'no data');
      const txt = (pt.startMinor == null ? 'not enough rows' : cur(pt.startMinor, g.currency)) + ' to ' + (pt.endMinor == null ? 'not enough rows' : cur(pt.endMinor, g.currency));
      return el('td', { class: 'num' }, txt, pt.continuesFromPrevious ? el('div', { class: 'small mut' }, 'continues the level before') : null); })))))) : el('p', { class: 'mut' }, 'No series match this selection.');
  const dl = el('button', { type: 'button', id: 'tl-download', onclick: async () => {
    try {
      const z = await buildDossierZip(view, { clientLabel: client.label, workspaceLabel: ws.meta.label, date: new Date(), includeExcerpts: !!st.excerpts });
      const url = URL.createObjectURL(new Blob([z.bytes], { type: 'application/zip' }));
      const a = el('a', { href: url, download: z.name, id: 'tl-dl-link', class: 'vh' }, 'Download dossier'); body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 30000);
      say('Dossier downloaded: ' + z.name);
    } catch (e) { note('t-held', e instanceof DossierError ? clean(e.message, 500) : 'The dossier could not be built. Nothing was saved.'); }
  } }, 'Download dossier (ZIP)');
  body.append(el('div', { class: 'card', id: 'tl-card' }, el('h3', {}, 'Fee timeline: ' + clean(client.label, 80)),
    el('p', { class: 'small', id: 'tl-saved-note' }, 'The saved workspace file holds SKU names, fee-line names, per-unit levels and source file hashes with line numbers, as they are. They are not anonymous.'),
    el('p', { class: 'small' }, 'Per-unit fulfilment fee levels read from the stored files of each period, shown in time order. A change is listed where the level at the end of one period differs from the level at the start of the next. These are observations of the client\'s own files, not claims.'),
    el('div', { class: 'bar', id: 'tl-filters' }, FILTERS.map(([k, l]) => sel(k, l))),
    el('h4', {}, 'Periods'), periodsT,
    notes.length ? el('ul', { id: 'tl-notes', class: 'small' }, notes.map((n) => el('li', {}, clean(n, 400)))) : null,
    el('h4', {}, `Level changes between periods (${view.boundaryChanges.length})`), changesT,
    view.boundaryChanges.length > changes.length ? el('p', {}, el('button', { type: 'button', class: 'alt', onclick: () => { st.limit += 50; rerender(); } }, 'Show 50 more')) : null,
    el('p', { class: 'small mut' }, '* An estimate is the change per unit times the units at the new level in the later period. It is not a claim and is not added to any figure. Currencies are never added together.'),
    el('h4', {}, 'Levels by period (start to end of each period)'), seriesT,
    view.insufficient.length ? el('p', { class: 'small mut', id: 'tl-insufficient' }, `${view.insufficient.length} period edge${view.insufficient.length === 1 ? '' : 's'} had too few agreeing rows to show a level. Those are marked "not enough rows".`) : null,
    el('p', {}, el('label', { style: 'display:block' }, (() => { const c = el('input', { type: 'checkbox', id: 'tl-excerpts', checked: !!st.excerpts }); c.addEventListener('change', () => { st.excerpts = c.checked; rerender(); }); return c; })(), ' Include stored source excerpts (' + EXCERPT_LABEL + '). Off: file hashes and line numbers only.')),
    el('p', {}, dl, el('span', { class: 'small mut' }, ' The dossier holds the selection above as JSON and readable Markdown, with file hashes and line numbers. It holds client data: keep it where you keep client files.')),
    el('details', {}, el('summary', {}, 'Limitations'), el('ul', { class: 'small' }, tl.limitations.map((x) => el('li', {}, x))))));
}
