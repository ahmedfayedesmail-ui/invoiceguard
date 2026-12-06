// THE ADAPTER. This is the ONLY file in test/cr-report that is edited when the builder's patch
// lands. Wire buildClientReport to the builder's real entry point; adjust textOf/allTextOf/
// entryNames only if the document format needs it. Tests never change to fit the implementation.
//
// Canonical input: see fixture.js and README.md in this directory.
import { readZip } from '../../src/report/zip.js';
import { newWs } from '../b2-workspace/fixtures.js';
import { mkFinding, mkReport } from '../office/helpers.js';
import { buildReviewPacketFromWorkspace } from '../../src/office/review-packet.js';

// Wired to the builder's patch (branch client-report): the client-ready report is
// 07-client-report.html inside the review packet, so the exported document IS the packet.
// Canonical findings map to gate-shaped findings; refs { file: <fileName>, line } map to the
// numeric file index of the source with that fileName, line unchanged.
export async function buildClientReport(input) {
  const ws = newWs();
  const clientId = ws.addClient(input.clientName);
  const fileIndex = new Map((input.sources ?? []).map((s, i) => [s.fileName, i]));
  const findings = (input.report?.findings ?? []).map((f) => mkFinding({
    ...f,
    // mkFinding defaults `money` to a synthetic charge figure. A canonical finding that states only `extraMoney` must not inherit one:
    // a finding carrying two different money figures is refused by the money rules (figure.js), which is correct and is not what this
    // fixture means to say. Map the two money fields exactly as the canonical input states them.
    money: f.money ?? null,
    extraMoney: f.extraMoney ?? null,
    refs: (f.refs ?? []).map((r) => ({ file: fileIndex.get(r.file) ?? 0, line: r.line })),
    refsTotal: (f.refs ?? []).length,
    sku: f.sku ?? f.id,
  }));
  const report = mkReport(findings);
  const { periodId } = await ws.addPeriod(clientId, { label: input.periodLabel, report, sources: input.sources });
  const r = await buildReviewPacketFromWorkspace(ws, { clientId, periodId, select: 'all', generatedAt: input.generatedAt, firmName: input.firmName });
  return { bytes: r.zip, mediaType: 'application/zip' };
}

/** Zip entry names, or null for a single-file document. */
export function entryNames(doc) {
  if (doc?.mediaType !== 'application/zip') return null;
  return readZip(doc.bytes).map((e) => e.name);
}

const dec = new TextDecoder();
// The text a reader sees: style blocks and tags resolved to line breaks, entities resolved.
// Verbatim quoted evidence (<pre> source rows) is dropped: a quoted row is not the report's own
// figure presentation. Raw byte text (allTextOf) keeps everything, so the summed-total scan and
// the markup-escape checks inspect what the file literally carries.
const unesc = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const visibleText = (s) => unesc(s
  .replace(/<style[\s\S]*?<\/style>/gi, '\n')
  .replace(/<pre[\s\S]*?<\/pre>/gi, '\n')
  .replace(/<\/(p|h1|h2|h3|h4|li|tr|caption|section|article|header|div|ul|table)>/gi, '\n')
  .replace(/<\/(td|th)>/gi, ' | ')
  .replace(/<br\s*\/?>/gi, '\n')
  .replace(/<[^>]*>/g, ''));

const NARRATIVE = /\.(md|markdown|txt|html)$/i;
const MACHINE = /manifest/i; // manifests are integrity data, not narrative
const PAGE = /\.html?$/i; // the client-ready report page inside a multi-file export

/** Reader-visible narrative text of the whole document (cover sheets AND report pages). */
export function textOf(doc) {
  if (doc?.mediaType === 'application/zip') {
    return readZip(doc.bytes)
      .filter((e) => NARRATIVE.test(e.name) && !MACHINE.test(e.name))
      .map((e) => '=== ' + e.name + ' ===\n' + visibleText(dec.decode(e.bytes)))
      .join('\n');
  }
  return visibleText(dec.decode(doc?.bytes ?? new Uint8Array()));
}

/** Reader-visible text of the client-ready report page only (the document's own surface). */
export function reportTextOf(doc) {
  if (doc?.mediaType === 'application/zip') {
    return readZip(doc.bytes)
      .filter((e) => PAGE.test(e.name))
      .map((e) => visibleText(dec.decode(e.bytes)))
      .join('\n');
  }
  return visibleText(dec.decode(doc?.bytes ?? new Uint8Array()));
}

/** Raw per-entry text: [{ name, text }]. Single-file documents give one entry named '(document)'. */
export function entryTexts(doc) {
  if (doc?.mediaType === 'application/zip') return readZip(doc.bytes).map((e) => ({ name: e.name, text: dec.decode(e.bytes) }));
  return [{ name: '(document)', text: dec.decode(doc?.bytes ?? new Uint8Array()) }];
}

/** Every UTF-8-decodable text in the document, including csv/json/manifest entries. RAW bytes as text. */
export function allTextOf(doc) {
  if (doc?.mediaType === 'application/zip') {
    return readZip(doc.bytes).map((e) => '=== ' + e.name + ' ===\n' + dec.decode(e.bytes)).join('\n');
  }
  return dec.decode(doc?.bytes ?? new Uint8Array());
}
