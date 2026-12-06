// Pick A fixtures: SYNTHETIC packets and dossiers built by the shipped builders, plus tamper and hostile-zip makers.
import { newWs, openWorkspace, zipStore, readZip } from '../b2-workspace/fixtures.js';
import { mkFinding, mkReport } from '../office/helpers.js';
import { buildReviewPacketFromWorkspace } from '../../src/office/review-packet.js';
import { buildDossierZip } from '../../src/office/fee-dossier.js';
import { loadClientTimeline, filterTimeline } from '../../src/office/fee-timeline.js';
import { month, store, SEP, OCT, NOV } from '../n1-timeline/fixtures.js';
import { crc32, indexZip } from '../../src/report/zip.js';
export { zipStore, readZip, indexZip, crc32 };
export const AT = '2026-12-02T10:00:00.000Z';
const lines = (n, tag) => ['header,a,b', ...Array.from({ length: n }, (_, i) => `${tag}-row-${i + 2},amt,${i}`)].join('\n');
const fnd = (id, over = {}) => mkFinding({ id, sku: id, refs: [{ file: 0, line: 2 }, { file: 0, line: 3 }], refsTotal: 2, ...over });
export async function validPacket() {
  const ws = newWs(); const a = ws.addClient('Acme');
  const rep = mkReport([fnd('A-EUR-1', { money: 100.5 }), fnd('A-EUR-2', { money: 20.25, claimState: 'needs_review' }), fnd('A-GBP-1', { money: 7.1, currency: 'GBP' }), fnd('A-EUR-EST', { claimState: 'estimate_only', money: null, extraMoney: 999.99 })]);
  const out = await ws.addPeriod(a, { label: '2026-10', report: rep, sources: [{ source: 'settlement', text: lines(10, 'ALPHA') }] });
  return (await buildReviewPacketFromWorkspace(ws, { clientId: a, periodId: out.periodId, select: ['A-EUR-1', 'A-EUR-2', 'A-GBP-1', 'A-EUR-EST'], generatedAt: AT })).zip;
}
export async function validDossier() {
  const ws = newWs(); const c = ws.addClient('Acme'); await store(ws, c, '2026-09', SEP()); await store(ws, c, '2026-10', OCT()); await store(ws, c, '2026-11', NOV());
  const w = await openWorkspace((await ws.save()).bytes);
  const t = filterTimeline(await loadClientTimeline(w, c), {});
  return (await buildDossierZip(t, { clientLabel: 'Acme', workspaceLabel: 'Office' })).bytes;
}
/** Flip one byte inside one entry's data. fixCrc rebuilds the zip so the zip checksum agrees (only the manifest can then notice). */
export function tamper(zip, name, { at = 5, fixCrc = false } = {}) {
  if (!fixCrc) { const d = indexZip(zip).get(name); const out = zip.slice(); out[d.offset + Math.min(at, d.size - 1)] ^= 0x01; return out; }
  const es = readZip(zip).map((e) => ({ name: e.name, bytes: e.name === name ? Uint8Array.from(e.bytes, (v, i) => (i === Math.min(at, e.bytes.length - 1) ? v ^ 1 : v)) : e.bytes }));
  return zipStore(es, { date: new Date(AT) });
}
export const enc = (s) => new TextEncoder().encode(s);
export const rebuild = (zip, edit) => zipStore(edit(readZip(zip).map((e) => ({ name: e.name, bytes: e.bytes }))), { date: new Date(AT) });
/** Set the compression method of every entry to 8 (deflate) in both headers: a stored zip that claims to be compressed. */
export function claimDeflate(zip) {
  const out = zip.slice(); const dv = new DataView(out.buffer);
  for (let i = 0; i + 4 < out.length; i++) { const sig = dv.getUint32(i, true); if (sig === 0x04034b50) dv.setUint16(i + 8, 8, true); else if (sig === 0x02014b50) dv.setUint16(i + 10, 8, true); }
  return out;
}
/** Overwrite the sizes of the first central entry (and its local header) to a huge value, as a zip-bomb header would. */
export function lieSizes(zip, size) {
  const out = zip.slice(); const dv = new DataView(out.buffer);
  for (let i = 0; i + 30 < out.length; i++) { const sig = dv.getUint32(i, true); if (sig === 0x04034b50) { dv.setUint32(i + 18, size, true); dv.setUint32(i + 22, size, true); } else if (sig === 0x02014b50) { dv.setUint32(i + 20, size, true); dv.setUint32(i + 24, size, true); } }
  return out;
}
export const eocdWithCount = (count) => { const b = new Uint8Array(22); const dv = new DataView(b.buffer); dv.setUint32(0, 0x06054b50, true); dv.setUint16(8, count, true); dv.setUint16(10, count, true); return b; };

export const VERDICT_WORDS = /\b(approv\w*|reject\w*|valid\w*|invalid\w*|authentic\w*|genuine|trusted|trustworthy|safe|fraud\w*|forg\w*|certif\w*|passed?|fail\w*|verified|legit\w*|correct|wrong|good|bad|ok|success\w*)\b/i;
import { createHash } from 'node:crypto';
/** A packet whose cover sheet carries hostile text AND whose manifest is re-hashed to agree: the "edited together" case the page must still show only as text. */
export function selfConsistentHostile(zip, hostile) {
  return rebuild(zip, (es) => {
    const cov = es.find((e) => e.name === '00-COVER-SHEET.md'); const nb = enc(new TextDecoder().decode(cov.bytes) + '\n' + hostile + '\n'); cov.bytes = nb;
    const man = es.find((e) => e.name === 'PACKET-MANIFEST.txt'); const hex = createHash('sha256').update(nb).digest('hex');
    man.bytes = enc(new TextDecoder().decode(man.bytes).split('\n').map((l) => (/  00-COVER-SHEET\.md$/.test(l) ? `${hex}  ${String(nb.length).padStart(8)}  00-COVER-SHEET.md` : l)).join('\n'));
    return es;
  });
}
