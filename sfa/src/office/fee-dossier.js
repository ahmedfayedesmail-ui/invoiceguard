// N1: the client-local dossier of a selected fee timeline: a store-only ZIP (src/report/zip.js) holding the timeline as JSON, the
// same content as readable Markdown, and a MANIFEST with the SHA-256 of both. It carries source references (file hash, line) and
// the limitations. Line text is included only where the workspace stored that line. Built in memory; this module has no I/O.
import { zipStore, indexZip, readEntry } from '../report/zip.js';
import { sha256Hex } from '../report/sha256.js';
import { formatMinor } from '../report/money.js';
import { mdText } from '../report/text.js';
import { LIMITATIONS, filterTimeline, UNSAFE_TOTAL, NONE_MARKETPLACE } from './fee-timeline.js';

export const DOSSIER_FORMAT = 'sfa-fee-dossier.v1';
const enc = new TextEncoder();
const BIDI = /[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;
const md = (s) => mdText(String(s ?? '').replace(BIDI, '').replace(/\[/g, '\uff3b').replace(/\]/g, '\uff3d').replace(/[\u0000-\u001f\u007f]/g, ' '), 400);
export const DOSSIER_LIMITS = Object.freeze({ points: 20000, changes: 5000, bytes: 16 * 1024 * 1024 });
export class DossierError extends Error { constructor(code, message) { super(message); this.name = 'DossierError'; this.code = code; } }
export const EXCERPT_LABEL = 'verbatim source excerpt, may contain order IDs and client data';
const short = (h) => (h ? String(h).slice(0, 12) : 'unknown');
const money = (m, c) => (m == null ? 'not shown' : `${formatMinor(m, c)} ${c}`);
const sel = (f) => ['marketplace', 'currency', 'sku', 'feeLine'].map((k) => `${k}: ${f?.[k] === NONE_MARKETPLACE ? 'Blank marketplace (none given)' : f?.[k] ? md(f[k]) : 'all'}`).join(', ');
const selJson = (f = {}) => { if (f.marketplace !== NONE_MARKETPLACE) return { ...f }; const { marketplace, ...rest } = f; return { ...rest, marketplaceBlank: true }; };

const withoutExcerpts = (t) => ({ ...t, boundaryChanges: t.boundaryChanges.map((b) => ({ ...b, lastSeenAtOld: b.lastSeenAtOld.map(({ lineText, ...r }) => r), firstSeenAtNew: b.firstSeenAtNew.map(({ lineText, ...r }) => r) })) });
export function dossierJson(timeline, { clientLabel = '', workspaceLabel = '', includeExcerpts = false } = {}) {
  timeline = includeExcerpts ? timeline : withoutExcerpts(timeline);
  return { format: DOSSIER_FORMAT, kind: 'observation-only', excerptsIncluded: !!includeExcerpts, excerptNote: includeExcerpts ? 'Source lines marked lineText are a ' + EXCERPT_LABEL + '.' : 'Source lines are named by file hash and line number only; no line text is included.', clientLabel: md(clientLabel), workspaceLabel: md(workspaceLabel), selection: selJson(timeline.filter),
    notClaims: 'Nothing in this file is a claim or a claimable amount. Estimates are not added to any total.',
    periods: timeline.periods, gaps: timeline.gaps, versionChanges: timeline.versionChanges, sharedFiles: timeline.sharedFiles,
    series: timeline.timelines, boundaryChanges: timeline.boundaryChanges, insufficientEdgeEvidence: timeline.insufficient, unusableRows: timeline.unusableRows, limitations: LIMITATIONS };
}

export function dossierMarkdown(t, { clientLabel = '', workspaceLabel = '', includeExcerpts = false } = {}) {
  const L = [];
  L.push(`# Fee-level timeline: ${md(clientLabel)}`, '', `Workspace: ${md(workspaceLabel)}`, `Selection: ${sel(t.filter)}`, '',
    'This is an observation of the client\'s own settlement files. It is not a claim and it carries no claimable amount. This file holds client data: keep it where you keep client files.', '');
  L.push('## Periods', '', '| Period | From | To | Run | Tool version | State |', '|---|---|---|---|---|---|');
  for (const p of t.periods) L.push(`| ${md(p.label)} | ${md(p.start ?? 'unknown')} | ${md(p.end ?? 'unknown')} | ${p.runSeq ?? ''} | ${md(p.toolVersion ?? '')} | ${p.state === 'ok' ? 'fee levels stored' : md(p.note ?? p.state)} |`);
  L.push('');
  if (t.gaps.length || t.versionChanges.length || t.sharedFiles.length) {
    L.push('## Gaps and changes in how the data was read', '');
    for (const g of t.gaps) L.push(`- Between ${md(g.afterLabel ?? 'start')} and ${md(g.beforeLabel)}: ${md(g.text)}`);
    for (const v of t.versionChanges) L.push(`- ${md(v.fromLabel)} to ${md(v.toLabel)}: ${md(v.text)}`);
    for (const s of t.sharedFiles) L.push(`- File ${short(s.fileSha256)} is stored under ${s.labels.map(md).join(', ')}. ${md(s.text)}`);
    L.push('');
  }
  L.push(`## Level changes between periods (${t.boundaryChanges.length}, observations only)`, '');
  if (!t.boundaryChanges.length) L.push('No level change between periods is visible in this selection. That does not mean none happened inside a period or where data is missing.', '');
  for (const b of t.boundaryChanges) {
    L.push(`### ${md(b.sku)} / ${md(b.feeLine)} / ${md(b.marketplace) || 'no marketplace'} / ${md(b.currency)}`, '',
      `- ${md(b.fromLabel)} to ${md(b.toLabel)}: per unit ${money(b.fromPerUnitMinor, b.currency)} to ${money(b.toPerUnitMinor, b.currency)} (${b.direction}, ${b.deltaPerUnitMinor > 0 ? '+' : ''}${formatMinor(b.deltaPerUnitMinor, b.currency)} ${md(b.currency)} per unit)`,
      `- ${md(b.gapNote)}`,
      b.estimateUnavailable ? `- Estimate: ${md(b.estimateUnavailable)}` : b.estimateRefused ? `- No estimate: ${b.estimateRefused.map(md).join(' ')}` : b.estimate ? `- Estimate only, not a claim: about ${money(b.estimate.minor, b.currency)}, from ${b.estimate.unitsAtNewLevel} units at the new level. ${md(b.estimate.basis)}` : '- No estimate: the periods are not consecutive or the change is not higher.');
    for (const [name, refs] of [['Earlier side', b.lastSeenAtOld], ['Later side', b.firstSeenAtNew]]) {
      L.push(`- ${name}:`); for (const r of refs) L.push(`  - ${md(r.periodLabel)}, file ${short(r.fileSha256)}, line ${r.line}, day ${md(r.day)}${includeExcerpts && r.lineText ? ` (${EXCERPT_LABEL}): ${md(r.lineText).slice(0, 300)}` : includeExcerpts ? ' (line text not stored)' : ' (line text not included)'}`);
    }
    L.push('');
  }
  L.push('## Levels by series', '');
  for (const s of t.timelines) {
    L.push(`### ${md(s.sku)} / ${md(s.feeLine)} / ${md(s.marketplace) || 'no marketplace'} / ${md(s.currency)}`, '', '| Period | Start level | End level | Continues from previous |', '|---|---|---|---|');
    for (const p of s.points) L.push(`| ${md(p.label)} | ${money(p.startMinor, s.currency)} | ${money(p.endMinor, s.currency)} | ${p.continuesFromPrevious ? 'yes (observation)' : p.adjacentToPrevious ? 'no' : 'not compared'} |`);
    L.push('');
  }
  if (t.insufficient.length) { L.push('## Not enough rows at a period edge', ''); for (const i of t.insufficient) L.push(`- ${md(i.sku)} / ${md(i.feeLine)} / ${md(i.currency)}, ${md(i.label)}, ${i.side}: ${md(i.text)}`); L.push(''); }
  L.push('## Limitations', ''); for (const x of LIMITATIONS) L.push(`- ${x}`);
  return L.join('\n') + '\n';
}

/** timeline: a result of buildClientTimeline / filterTimeline (the selection is what is exported). Returns { bytes, name, files }. */
export async function buildDossierZip(timeline, { clientLabel, workspaceLabel, date, includeExcerpts = false } = {}) {
  const t = timeline.filter ? timeline : filterTimeline(timeline, {});
  const points = t.timelines.reduce((n, s) => n + s.points.length, 0);
  if (points > DOSSIER_LIMITS.points || t.boundaryChanges.length > DOSSIER_LIMITS.changes) throw new DossierError('DOSSIER_TOO_BIG', `This selection has ${t.timelines.length} series with ${points} period points and ${t.boundaryChanges.length} level changes. A dossier holds at most ${DOSSIER_LIMITS.points} points and ${DOSSIER_LIMITS.changes} changes. Narrow the selection with the filters. Nothing was built.`);
  const json = enc.encode(JSON.stringify(dossierJson(t, { clientLabel, workspaceLabel, includeExcerpts }), null, 1) + '\n');
  const mdb = enc.encode(dossierMarkdown(t, { clientLabel, workspaceLabel, includeExcerpts }));
  if (json.length + mdb.length > DOSSIER_LIMITS.bytes) throw new DossierError('DOSSIER_TOO_BIG', `The dossier for this selection would be ${Math.round((json.length + mdb.length) / 1e6)} MB, above the ${DOSSIER_LIMITS.bytes / 1048576} MB limit. Narrow the selection with the filters. Nothing was built.`);
  const manifest = enc.encode(JSON.stringify({ format: DOSSIER_FORMAT, entries: { 'fee-timeline.json': { sha256: await sha256Hex(json), bytes: json.length }, 'fee-timeline.md': { sha256: await sha256Hex(mdb), bytes: mdb.length } } }, null, 1) + '\n');
  const list = [{ name: 'MANIFEST.json', bytes: manifest }, { name: 'fee-timeline.json', bytes: json }, { name: 'fee-timeline.md', bytes: mdb }];
  return { bytes: zipStore(list, { date: date ?? new Date(Date.UTC(2026, 0, 1)) }), name: includeExcerpts ? 'fee-timeline-dossier_with-excerpts.zip' : 'fee-timeline-dossier.zip', files: list.map((x) => x.name) };
}

const DOSSIER_NAMES = ['MANIFEST.json', 'fee-timeline.json', 'fee-timeline.md'];
/**
 * Reads a dossier ZIP back and checks it. Bounded: input above DOSSIER_LIMITS.bytes (plus the manifest), any entry count other than three,
 * any unexpected name, or any entry larger than the limit is refused with a named DossierError (DOSSIER_TOO_BIG or DOSSIER_BAD) before
 * any entry is read or parsed. Returns { manifest, timeline, markdown }.
 */
export async function verifyDossierZip(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b.length > DOSSIER_LIMITS.bytes + 65536) throw new DossierError('DOSSIER_TOO_BIG', `This file is ${Math.round(b.length / 1e6)} MB, above the ${DOSSIER_LIMITS.bytes / 1048576} MB a dossier can hold. It was not read.`);
  const idx = indexZip(b);
  const names = [...idx.keys()].sort();
  if (names.length !== 3 || names.join('|') !== [...DOSSIER_NAMES].sort().join('|')) throw new DossierError('DOSSIER_BAD', 'This zip is not a fee dossier: it holds exactly three entries: MANIFEST.json, fee-timeline.json and fee-timeline.md.');
  let total = 0;
  for (const d of idx.values()) { total += d.size; if (d.size > DOSSIER_LIMITS.bytes || total > DOSSIER_LIMITS.bytes + 65536) throw new DossierError('DOSSIER_TOO_BIG', `${d.name} is larger than a dossier can hold (${DOSSIER_LIMITS.bytes / 1048576} MB). It was not read.`); }
  const dec = new TextDecoder('utf-8', { fatal: true });
  const get = (n) => readEntry(b, idx.get(n));
  let manifest, timeline, markdown;
  try { manifest = JSON.parse(dec.decode(get('MANIFEST.json'))); timeline = JSON.parse(dec.decode(get('fee-timeline.json'))); markdown = dec.decode(get('fee-timeline.md')); } catch { throw new DossierError('DOSSIER_BAD', 'This dossier has an entry that is not valid text or JSON.'); }
  if (manifest?.format !== DOSSIER_FORMAT) throw new DossierError('DOSSIER_BAD', 'This zip is not a fee dossier of a format this version reads.');
  for (const n of ['fee-timeline.json', 'fee-timeline.md']) {
    if (manifest.entries?.[n]?.sha256 !== await sha256Hex(get(n))) throw new DossierError('DOSSIER_BAD', `${n} does not match the hash in MANIFEST.json.`);
  }
  for (const n of ['fee-timeline.json', 'fee-timeline.md']) if (manifest.entries[n].bytes !== idx.get(n).size) throw new DossierError('DOSSIER_BAD', `${n} has a different size from the one in MANIFEST.json.`);
  const series = Array.isArray(timeline?.series) ? timeline.series : [], changes = Array.isArray(timeline?.boundaryChanges) ? timeline.boundaryChanges : [];
  const points = series.reduce((n, x) => n + (Array.isArray(x?.points) ? x.points.length : 0), 0);
  if (points > DOSSIER_LIMITS.points || changes.length > DOSSIER_LIMITS.changes) throw new DossierError('DOSSIER_TOO_BIG', `This dossier holds ${points} period points and ${changes.length} level changes; the limits are ${DOSSIER_LIMITS.points} and ${DOSSIER_LIMITS.changes}. It was not used.`);
  const NONE = 'No level change between periods is visible in this selection.';
  if (changes.length > 0 && markdown.includes(NONE)) throw new DossierError('DOSSIER_BAD', 'The Markdown and the JSON of this dossier disagree: the Markdown says no level change is visible, the JSON lists some.');
  return { manifest, timeline, markdown };
}
