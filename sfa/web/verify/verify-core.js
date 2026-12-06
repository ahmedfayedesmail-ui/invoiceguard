// Evidence-file check (Pick A). Pure: bytes in, a plain result object out. No DOM, no network, no storage, no clock.
// It REUSES the tested verifyReviewPacket and verifyDossierZip; it computes no hash and parses no manifest of its own.
// A match means: every file hashes to what the file's own manifest says, and the figures re-add from the findings file.
// It does not say who made the file, and it cannot catch a file edited together with its manifest.
import { verifyReviewPacket } from '../../src/office/review-packet.js';
import { verifyDossierZip } from '../../src/office/fee-dossier.js';
import { summaryTextOf, summaryBlocksOf, STATE_LABEL, REPORT_FILE } from '../../src/office/client-report.js';
import { indexZip, readZip, readEntry, ZipFormatError } from '../../src/report/zip.js';

/** Larger than any packet (25 MB + 1 MB) or dossier (16 MiB + 64 KiB) can be. Checked before a byte is read. */
export const MAX_FILE_BYTES = 26e6;
export const SHOWN_CHARS = 200000;
const MAX_REASONS = 25;

export const NOT_PROVEN = Object.freeze([
  'Who made it. The manifest sits inside the file and carries no signature, so it shows the file is consistent with itself, not who wrote it.',
  'That it is the latest version, or the only one. Another file for the same client and period can exist.',
  'That anyone can edit a file and its manifest together. Whoever can edit both can make the hashes agree; this check cannot see that.',
  'That the figures are right about any real marketplace file. The check recomputes sums from the findings file in the packet, not from the original reports.',
  'That any amount can be claimed, is owed or has been filed. Estimates and held items are not claims.',
]);

const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const plain = (s) => { const t = clean(s, 300).replace(/\bnot valid text\b/g, 'not readable text'); return t.replace(/^the file is not a readable packet: /, 'The file is not a readable packet: '); };
const result = (o) => ({ status: 'refused', kind: 'unknown', headline: '', reasons: [], files: [], figures: [], notProven: NOT_PROVEN, ...o });
const refused = (...reasons) => result({ status: 'refused', headline: 'This file was not read as an evidence file.', reasons: reasons.map(plain) });
const mismatch = (kind, reasons, files) => result({ status: 'mismatch', kind, headline: 'The hashes or figures do not match the file\'s own manifest. Nothing from this file is shown.', reasons: capReasons(reasons), files });
function capReasons(rs) { const out = rs.slice(0, MAX_REASONS).map(plain); if (rs.length > MAX_REASONS) out.push(`and ${rs.length - MAX_REASONS} more`); return out; }

const PACKET_HINT = ['PACKET-MANIFEST.txt', '00-COVER-SHEET.md', '01-findings.csv'];
const DOSSIER_HINT = ['MANIFEST.json', 'fee-timeline.json', 'fee-timeline.md'];

/** Small RFC 4180 reader for display only: the packet's figures file, after verifyReviewPacket accepted it. */
function csv(t) {
  const out = []; let row = [], cell = '', q = false;
  for (let i = 0; i < t.length; i++) { const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(cell); cell = ''; } else if (c === '\n') { row.push(cell); out.push(row); row = []; cell = ''; } else cell += c; }
  if (cell || row.length) { row.push(cell); out.push(row); }
  return out;
}
const FILE_TEXT_CONTROLS = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200e\u200f\u061c\u202a-\u202e\u2066-\u2069]/g; // direction and control characters are shown as a space: a file may not reorder or hide words
const shown = (bytes) => { const t = new TextDecoder().decode(bytes).replace(FILE_TEXT_CONTROLS, ' '); return t.length > SHOWN_CHARS ? t.slice(0, SHOWN_CHARS) + '\n[CUT OFF: this view shows the first ' + SHOWN_CHARS + ' characters]' : t; };

/** bytes: Uint8Array. Never throws. Returns { status: 'match' | 'mismatch' | 'refused', kind, headline, reasons[], files[], figures[], cover?, stated?, dossier?, notProven }. */
// The page shows this result and must not be able to change it: it is returned frozen, all the way down (the shown text is copied, never the file's own bytes).
const deepFreeze = (v) => { if (v && typeof v === 'object' && !ArrayBuffer.isView(v) && !Object.isFrozen(v)) { Object.freeze(v); for (const k of Object.keys(v)) deepFreeze(v[k]); } return v; };
export async function inspectEvidenceFile(bytes) { return deepFreeze(await inspectEvidenceFileUnfrozen(bytes)); }
async function inspectEvidenceFileUnfrozen(bytes) {
  try {
    if (!(bytes instanceof Uint8Array)) return refused('This is not a file the page can read.');
    if (bytes.length === 0) return refused('The file is empty.');
    if (bytes.length > MAX_FILE_BYTES) return refused(`The file is larger than ${MAX_FILE_BYTES / 1e6} MB, the most an evidence file here can be. It was not read.`);
    let idx; try { idx = indexZip(bytes); } catch (e) { return refused(e instanceof ZipFormatError ? e.message : 'This is not a zip file.'); }
    const names = [...idx.keys()];
    const files = names.map((n) => ({ name: clean(n, 120), bytes: idx.get(n).size }));
    const isP = names.some((n) => PACKET_HINT.includes(n)), isD = names.some((n) => DOSSIER_HINT.includes(n));
    if (isP === isD) return refused('This zip is neither a review packet nor a fee dossier. This page reads a review packet or a fee dossier made by this tool, and nothing else.');
    return isP ? await packet(bytes, files) : await dossier(bytes, files, idx);
  } catch (e) {
    return refused('The file could not be read.');
  }
}

/** Every evidence and checklist file must be named by a line of 01-findings.csv, and every file a line names must be there. Names only: no second hash or manifest reading. */
function packetLinks(bytes) {
  const es = new Map(readZip(bytes).map((e) => [e.name, e.bytes])); const rows = csv(new TextDecoder().decode(es.get('01-findings.csv'))); const h = rows[0] ?? [];
  const named = new Set(); const out = [];
  for (const r of rows.slice(1).filter((x) => x.length > 1)) {
    const ev = r[h.indexOf('evidence_file')] ?? '', cl = r[h.indexOf('claim_checklist')] ?? '';
    if (ev) { named.add(ev); if (!es.has(ev)) out.push('01-findings.csv names a file that is not in the packet: ' + clean(ev, 60)); } else out.push('01-findings.csv names no evidence file for ' + clean(r[h.indexOf('no')], 10));
    if (/^claim-checklist\//.test(cl)) { named.add(cl); if (!es.has(cl)) out.push('01-findings.csv names a file that is not in the packet: ' + clean(cl, 60)); }
  }
  for (const n of es.keys()) if (/^(evidence|claim-checklist)\//.test(n) && !named.has(n)) out.push('no line of 01-findings.csv names this file: ' + clean(n, 60));
  return out;
}

async function packet(bytes, files) {
  const v = await verifyReviewPacket(bytes);
  if (!v.ok) return mismatch('review-packet', v.problems, files);
  const links = packetLinks(bytes); if (links.length) return mismatch('review-packet', links, files);
  const es = new Map(readZip(bytes).map((e) => [e.name, e.bytes]));
  const man = new TextDecoder().decode(es.get('PACKET-MANIFEST.txt')); const head = man.split('\n\nSHA-256')[0];
  const field = (n) => clean((new RegExp('^' + n + ': (.*)$', 'm').exec(head) ?? [])[1] ?? '', 200);
  const rows = csv(new TextDecoder().decode(es.get('02-figures-by-currency.csv'))); const h = rows[0] ?? []; const ix = (n) => h.indexOf(n);
  const col = (r, n) => clean(ix(n) < 0 ? '' : r[ix(n)], 200);
  const figures = rows.slice(1).filter((r) => r.length > 1).map((r) => ({ currency: col(r, 'currency'), state: col(r, 'state'), stateLabel: STATE_LABEL[col(r, 'state')] ?? col(r, 'state'), items: col(r, 'items'), amount: col(r, 'amount'), reason: col(r, 'no_figures_reason') }));
  const crb = es.get(REPORT_FILE);
  const clientReport = crb ? { present: true, summary: summaryTextOf(crb), blocks: summaryBlocksOf(crb), bytes: crb, note: 'This page was read from the ZIP. Its figure lines re-add from the findings file, like the figures above. It does not show who made it, and it does not say that any amount is owed.' } : { present: false, note: 'This ZIP has no client report page. It was made before that page existed, or without it.' };
  return result({ status: 'match', kind: 'review-packet', clientReport, headline: 'Every file hashes to what the manifest says, and the figures re-add from the findings file.', files, figures, cover: shown(es.get('00-COVER-SHEET.md')), stated: { client: field('client'), period: field('period'), run: field('run'), generatedAt: field('generatedAt'), tool: field('tool'), identity: field('identity') } });
}

async function dossier(bytes, files, idx) {
  // verifyDossierZip folds a bad zip checksum into a generic reason, so each entry's own checksum is read first to name the file.
  const bad = [];
  for (const d0 of idx.values()) { try { readEntry(bytes, d0); } catch (e) { bad.push(e instanceof ZipFormatError ? e.message : `${d0.name} could not be read`); } }
  if (bad.length) return mismatch('fee-dossier', bad, files);
  let d;
  try { d = await verifyDossierZip(bytes); } catch (e) {
    if (e?.name === 'DossierError' && e.code === 'DOSSIER_TOO_BIG') return refused(e.message);
    if (e?.name === 'DossierError' || (e instanceof ZipFormatError && e.code === 'CHECKSUM')) return mismatch('fee-dossier', [e.message], files);
    return refused(e instanceof ZipFormatError ? e.message : 'The file could not be read.');
  }
  if (!Array.isArray(d.timeline?.series) || !Array.isArray(d.timeline?.boundaryChanges)) return mismatch('fee-dossier', ['fee-timeline.json does not have the lists of series and level changes a dossier carries.'], files);
  const t = d.timeline; const series = Array.isArray(t.series) ? t.series : [];
  const points = series.reduce((n, s) => n + (Array.isArray(s?.points) ? s.points.length : 0), 0);
  return result({ status: 'match', kind: 'fee-dossier', headline: 'Both files hash to what MANIFEST.json says.', files, cover: shown(new TextEncoder().encode(d.markdown)), stated: { format: clean(d.manifest?.format, 60) }, dossier: { series: series.length, points, changes: Array.isArray(t.boundaryChanges) ? t.boundaryChanges.length : 0 } });
}

/** For several files dropped at once: nothing is read, so the page never picks one for the person. */
export const manyFilesResult = () => deepFreeze(refused('Several files were dropped. Drop one ZIP at a time. Nothing was read.'));

/** For a file the browser reports as too large: the same refusal, without reading any byte. */
export const oversizeResult = () => deepFreeze(refused(`The file is larger than ${MAX_FILE_BYTES / 1e6} MB, the most an evidence file here can be. It was not read.`));
