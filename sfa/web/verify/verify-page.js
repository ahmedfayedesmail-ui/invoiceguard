// Page for the evidence-file check. All file text reaches the DOM through textContent. No network, no storage.
import { inspectEvidenceFile, oversizeResult, manyFilesResult, MAX_FILE_BYTES, NOT_PROVEN } from './verify-core.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'text') n.textContent = v; else if (k === 'class') n.className = v; else if (k === 'id') n.id = v; else if (k === 'type') n.type = v; else if (k === 'scope') n.scope = v;
    else if (k === 'tabindex') n.tabIndex = Number(v); else if (k === 'style') n.style.cssText = v;
    else if (k === 'data-h') n.dataset.h = v; else if (k === 'role') n.setAttribute('role', v); else if (k === 'aria-labelledby') n.setAttribute('aria-labelledby', v); else if (k === 'aria-label') n.setAttribute('aria-label', v);
  }
  for (const c of kids) if (c) n.append(c);
  return n;
};
const KIND = { 'review-packet': 'Review packet', 'fee-dossier': 'Fee dossier', unknown: 'Not recognised' };
const HEAD = { match: 'Hashes match the manifest', mismatch: 'Hashes do not match the manifest', refused: 'File not read' };

for (const t of NOT_PROVEN) $('np-list').append(el('li', { text: t }));

function table(caption, cols, rows, numCols = []) {
  const t = el('table'); t.append(el('caption', { text: caption, class: 'mut', style: 'text-align:left;padding:.25rem 0' }));
  t.append(el('thead', {}, el('tr', {}, ...cols.map((c) => el('th', { scope: 'col', text: c })))));
  t.append(el('tbody', {}, ...rows.map((r) => el('tr', {}, ...r.map((v, i) => el('td', { text: String(v), class: numCols.includes(i) ? 'num' : '' }))))));
  return el('div', { class: 'tw' }, t);
}

function render(r) {
  const out = $('result'); out.replaceChildren();
  const box = el('section', { class: 'status ' + r.status, 'aria-labelledby': 'st-h' });
  const h = el('h2', { id: 'st-h', text: HEAD[r.status], tabindex: '-1' });
  box.append(h, el('p', { text: r.headline, style: 'margin:0' }));
  if (r.reasons.length) { box.append(el('p', { text: r.status === 'refused' ? 'Reason:' : 'Reasons:', style: 'margin:.5rem 0 0;font-weight:600' }), el('ul', {}, ...r.reasons.map((x) => el('li', { text: x })))); }
  if (r.status === 'match') box.append(el('p', { text: 'A match does not show who made the file or that it is the latest one. The limits are listed below the result.', style: 'margin:.5rem 0 0' }));
  out.append(box);
  if (r.status === 'match') {
    if (r.kind === 'review-packet' && r.clientReport) {
      const cr = r.clientReport; const rc = el('section', { class: 'card', 'aria-labelledby': 'cr-h' }); rc.append(el('h2', { id: 'cr-h', text: cr.present ? 'Client report in this file' : 'No client report in this file', style: 'margin-top:0' }), el('p', { text: cr.note, id: 'cr-note' }));
      if (cr.present) {
        const sm = el('div', { id: 'cr-text', tabindex: '0', role: 'region', 'aria-label': 'Client report summary, read only', class: 'crs' });
        for (const b of cr.blocks ?? []) {
          if (b.t === 'lane') sm.append(el('div', { class: 'lane' }, ...b.cells.map((c) => el('span', { 'data-h': c.h, text: c.v }))));
          else if (b.t === 'cap') sm.append(el('p', { class: 'mut', text: b.text }));
          else if (b.t === 'h2') sm.append(el('h2', { text: b.text }));
          else if (b.t === 'h3') sm.append(el('h3', { text: b.text }));
          else sm.append(el('p', { text: b.text })); // 'p' and anything unrecognised: a plain paragraph, never a parsed tag
        }
        if (!(cr.blocks ?? []).length) sm.append(el('p', { text: cr.summary }));
        rc.append(sm);
        const url = URL.createObjectURL(new Blob([cr.bytes], { type: 'text/html' })); const a = document.createElement('a'); a.className = 'btn'; a.id = 'cr-download'; a.textContent = 'Download the client report page'; a.style.cssText = 'display:inline-block;margin-top:.75rem;text-decoration:none'; a.download = 'client-report.html'; a.href = url; rc.append(a);
        rc.append(el('p', { class: 'mut', text: 'The downloaded page repeats currency, period and confidence on every item, and keeps estimates apart from other figures.' }));
        setTimeout(() => URL.revokeObjectURL(url), 600000);
      }
      out.append(rc);
    }
    const card = el('section', { class: 'card', 'aria-labelledby': 'det-h' }); card.append(el('h2', { id: 'det-h', text: 'What the file says about itself', style: 'margin-top:0' }));
    const dl = el('dl'); const add = (k, v) => { if (v) dl.append(el('dt', { text: k }), el('dd', { text: v })); };
    add('Kind', KIND[r.kind]); const s = r.stated ?? {};
    if (r.kind === 'review-packet') { add('Client id', s.client); add('Period', s.period); add('Run', s.run); add('Generated at', s.generatedAt); add('Made with', s.tool); add('Packet identity', s.identity); }
    else { add('Format', s.format); add('Series', String(r.dossier.series)); add('Period points', String(r.dossier.points)); add('Level changes seen', String(r.dossier.changes)); }
    card.append(dl, el('p', { class: 'mut', text: 'These lines are read from the file. They are not confirmed by anything outside it.' }));
    out.append(card);
    if (r.kind === 'review-packet') {
      const fc = el('section', { class: 'card', 'aria-labelledby': 'fig-h' }); fc.append(el('h2', { id: 'fig-h', text: 'Figures in the packet (read only)', style: 'margin-top:0' }));
      fc.append(table('One line per currency and state. Amounts of different currencies or states are never added together.', ['Currency', 'State', 'Items', 'Amount', 'Note'], r.figures.map((f) => [f.currency, f.stateLabel ?? f.state, f.items, f.amount, f.reason]), [2, 3]));
      out.append(fc);
    }
    out.append(el('section', { class: 'card', 'aria-labelledby': 'cov-h' }, el('h2', { id: 'cov-h', text: r.kind === 'review-packet' ? 'Cover sheet (read only)' : 'Dossier text (read only)', style: 'margin-top:0' }), el('pre', { tabindex: '0', 'aria-label': 'File text, read only', text: r.cover })));
  }
  if (r.files.length) out.append(el('section', { class: 'card', 'aria-labelledby': 'fl-h' }, el('h2', { id: 'fl-h', text: 'Files in the ZIP', style: 'margin-top:0' }), table('Names and sizes as listed by the ZIP', ['Name', 'Bytes'], r.files.map((f) => [f.name, f.bytes]), [1])));
  const again = el('button', { class: 'btn sec', type: 'button', id: 'again', text: 'Check another file', style: 'margin-top:1rem' }); again.addEventListener('click', () => { out.replaceChildren(); $('live').textContent = ''; $('file').value = ''; $('file').focus(); });
  out.append(again);
  $('live').textContent = HEAD[r.status] + '.';
  h.focus();
}

let busy = false;
async function check(file) {
  if (busy || !file) return; busy = true; $('live').textContent = 'Reading the file in this page...';
  try {
    let r;
    if (file.size > MAX_FILE_BYTES) r = oversizeResult();
    else { let bytes; try { bytes = new Uint8Array(await file.arrayBuffer()); } catch { bytes = null; } r = await inspectEvidenceFile(bytes); }
    render(r);
  } finally { busy = false; $('file').value = ''; }
}
$('file').addEventListener('change', (e) => check(e.target.files[0]));
const drop = $('drop');
for (const t of ['dragenter', 'dragover']) drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add('over'); });
for (const t of ['dragleave', 'drop']) drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.remove('over'); });
drop.addEventListener('drop', (e) => { const fs = e.dataTransfer?.files; if (fs && fs.length > 1) { render(manyFilesResult()); return; } check(fs?.[0]); });
// A file dropped outside the zone must not make the browser navigate away to it.
for (const t of ['dragover', 'drop']) addEventListener(t, (e) => e.preventDefault());
