// A check run inside the app: the settlement files a person picks on a client's page are uploaded here, read here, audited by the
// same engine and rule pack the standalone page uses, and written into that client's record with an evidence pack beside them.
//
// What this closes: the only way to get a real file checked used to be the standalone page in the browser, which writes a report file
// a person then had to find again and upload to the client's page. Two steps, two products, and a client record that could only be
// filled by someone who knew the first step existed. Now the file is chosen on the client's page and the record is written from it.
//
// INVARIANTS (pinned by test/server/check-run.test.js):
// - The uploaded file's own name never leaves this module. Files are given neutral names (settlement-1.txt), and the record, the
//   audit entry and the page carry only those: a seller's own file name can carry a store name or a person's name.
// - Nothing is stored unless the run finished: a refused or failed run returns ok:false, and the caller writes nothing.
// - The stored report is the evidence pack's own report.json, parsed back. The screen and the pack cannot disagree, because they are
//   the same bytes.
// - The declared budget (src/runtime/budget.js) is checked on the uploaded bytes before anything is decoded, so a refused file is
//   never half-read.
// - Files are decoded by the engine's own decoder (src/ingest/decode.js), not assumed to be UTF-8: a Windows-1252 or UTF-16 report
//   read as UTF-8 would be corrupted before the engine ever saw it.
import { decodeBytes } from '../ingest/decode.js';
import { runAudit } from '../engine/index.js';
import { BUDGET, preflight, countLines } from '../runtime/budget.js';
import { SourceBook } from '../report/sources.js';
import { buildBundle } from '../report/bundle.js';
import { reportJson } from '../report/report-json.js';
import { sha256Hex } from '../report/sha256.js';
import { TOOL } from '../report/version.js';

/** One run takes a settlement set, not an archive: Amazon splits one settlement across a few files, never dozens. */
export const MAX_FILES = 12;

const text = (u8) => new TextDecoder('utf-8').decode(u8);
const bytesOf = (b) => (b instanceof Uint8Array ? b : new Uint8Array(b ?? []));
const refuse = (code, message, status = 400) => ({ ok: false, code, message, status });

/**
 * Audit the uploaded files as one run. Pure with respect to the app: it reads no clock and writes nothing. The caller decides
 * whether to keep the result.
 * @param {{ settlements?: {bytes: Uint8Array}[], feePreview?: {bytes: Uint8Array}|null, generatedAt: string }} opts
 * @returns {Promise<
 *   { ok: false, code: string, message: string, status: number } |
 *   { ok: true, runId: string, periodId: string, ruleVersion: string, report: object, counts: object,
 *     evidence: { zip: Uint8Array, sha256: string, bytes: number, files: string[] } | null, evidenceNote: string | null,
 *     inputs: object[] }>}
 */
export async function runCheck({ settlements = [], feePreview = null, events = [], generatedAt } = {}) {
  if (!generatedAt || Number.isNaN(Date.parse(String(generatedAt)))) throw new Error('runCheck needs generatedAt: a run never reads the clock.');
  const files = (Array.isArray(settlements) ? settlements : []).map((f) => ({ bytes: bytesOf(f?.bytes) }));
  if (!files.length) return refuse('NO_FILES', 'No settlement file was chosen, so nothing was checked.');
  if (files.length > MAX_FILES) return refuse('TOO_MANY_FILES', `One run takes up to ${MAX_FILES} settlement files. ${files.length} were chosen. Nothing was checked.`);
  for (const [i, f] of files.entries()) if (!f.bytes.length) return refuse('EMPTY_FILE', `Settlement file ${i + 1} is empty. Nothing was checked.`);
  const preview = feePreview?.bytes ? { bytes: bytesOf(feePreview.bytes) } : null;
  if (preview && !preview.bytes.length) return refuse('EMPTY_FILE', 'The Fee Preview file is empty. Nothing was checked.');

  // The declared limits, on the bytes, before anything is decoded. `preflight` reads file names only to build its sentence, and it
  // is given neutral ones here so a refusal cannot echo a seller's own file name back into the page.
  const neutral = files.map((f, i) => ({ name: `settlement-${i + 1}.txt`, bytes: f.bytes }));
  const pre = preflight(neutral, { extras: preview ? { feePreview: { name: 'fee-preview-1.txt', bytes: preview.bytes } } : {} });
  if (!pre.ok) return refuse(pre.code, pre.reason);

  const decoded = files.map((f) => decodeBytes(f.bytes));
  const decodedPreview = preview ? decodeBytes(preview.bytes) : null;
  const inputs = [];
  for (const [i, d] of decoded.entries()) {
    inputs.push({ source: 'settlement', file: i, fileName: `settlement-${i + 1}.txt`, bytes: files[i].bytes.length, lines: countLines(files[i].bytes), sha256: await sha256Hex(files[i].bytes) });
  }
  if (preview) inputs.push({ source: 'feePreview', file: 0, fileName: 'fee-preview-1.txt', bytes: preview.bytes.length, lines: countLines(preview.bytes), sha256: await sha256Hex(preview.bytes) });

  // A confirmation of a file set travels with the run that reads those files (decision 6). It is built from the session before it gets
  // here (src/server/confirm-identity.js), and the engine records who confirmed, when, why and the exact files it covers.
  const r = runAudit({
    settlements: decoded.map((d) => ({ text: d.text, decode: d })),
    ...(Array.isArray(events) && events.length ? { events } : {}),
    generatedAt,
    ...(decodedPreview ? { feePreview: decodedPreview.text } : {}),
  });
  if (r?.ok === false) return refuse(String(r.error ?? 'RUN_FAILED'), String(r.message ?? 'The check did not finish, so nothing was stored.'), 422);

  const book = new SourceBook([
    ...decoded.map((d, i) => ({ source: 'settlement', fileName: `settlement-${i + 1}.txt`, text: d.text })),
    ...(decodedPreview ? [{ source: 'feePreview', fileName: 'fee-preview-1.txt', text: decodedPreview.text }] : []),
  ]);
  const range = r?.coverage?.dateRange ?? null;
  const periodId = range?.first && range?.last ? `${range.first}..${range.last}` : 'all rows in the file';
  const runId = 'run-' + (await sha256Hex(new TextEncoder().encode(inputs.map((i) => i.sha256).join(':') + '|' + generatedAt))).slice(0, 16);

  // The pack first: the stored report is the pack's own report.json, so what a person downloads and what the record holds are the
  // same bytes. A pack that cannot be built does not stop the record being written, and the record says so instead of implying one.
  let evidence = null; let evidenceNote = null; let report = null;
  try {
    const bundle = await buildBundle(r, { generatedAt, book, inputs });
    const rj = bundle.files.find((f) => f.name === 'report.json');
    if (!rj) throw new Error('the pack has no report.json');
    report = JSON.parse(text(rj.bytes));
    evidence = { zip: bundle.zip, sha256: await sha256Hex(bundle.zip), bytes: bundle.zip.length, files: bundle.files.map((f) => f.name) };
  } catch (e) {
    report = reportJson(r, { generatedAt, book, inputs });
    evidenceNote = `The evidence pack was not built: ${String(e?.message ?? e).slice(0, 300)} The findings and totals below are complete; there is no pack to download for this run.`;
  }

  const findings = Array.isArray(report?.findings) ? report.findings : [];
  // The version the record names is the tool version the export itself carries (the same number src/report writes into every export
  // and the office snapshot calls toolVersion). It is read back from the stored report, so the record and the pack agree.
  const ruleVersion = String(report?.tool?.version ?? TOOL.version);
  return {
    ok: true,
    runId,
    periodId,
    ruleVersion,
    report,
    evidence,
    evidenceNote,
    inputs,
    counts: { files: files.length, rows: Number(r?.coverage?.rowsRead ?? 0), bytes: pre.bytes, findings: findings.length, unchecked: Array.isArray(report?.unchecked) ? report.unchecked.length : 0, rulesRun: Array.isArray(r?.health?.rulesRun) ? r.health.rulesRun.length : 0 },
  };
}

/** The limit a check-run request body may reach: the declared total for one run, plus room for the form's own framing. */
export const CHECK_BODY_LIMIT = BUDGET.maxTotalBytes + 2_000_000;
