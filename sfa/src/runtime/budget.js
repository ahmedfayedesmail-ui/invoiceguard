// Declared performance budget for one audit run. These numbers are TESTED (test/c-runtime) and shown to the seller
// BEFORE a run, so a limit is never discovered by a crash. Measured on a 1-core / 2 GB reference box, see docs/ws/c/BUDGET.md.
export const BUDGET = {
  maxRows: 500_000,          // BACKSTOP for files of unusually short lines (the 60 MB limit is the declared one); data lines across all settlement files of one run
  provenSlowDeviceRows: 100_000, // verified on a simulated mid-range phone (6x slowdown: 11.6 s, no page block over 100 ms). Above this the page advises a desktop. NOT a measured phone number.
  // THE declared size limit, one number. Decided: 60 MB summed over ALL inputs of one run (settlements + Fee Preview + declared dimensions + rule pack).
  // Memory per byte of text depends on the shape. On narrower files it measured about 7 to 8 times (463 MB min heap at 59 MB of text, 546 MB at 71 MB);
  // on the widest shape we test (300,000 unique SKUs, 54.7 MB) the measured floor is 650 MB declared, 11.9 times, and the enforced pre-flight estimate
  // asks about 19 times (400 B per row + 17 B per text byte). The published figure is the widest shape's, because the check refuses below the estimate:
  // promising 470 MB at the limit was a promise the product refused below (parent ruling, 02:33; 7 to 8 times and 470 MB withdrawn as the at-limit figure).
  // Page, docs and tests all read it from here.
  maxTotalBytes: 60e6,
  maxBytes: 60e6,            // settlement files together (same number: a single file over it is over the total too)
  maxFileBytes: 60e6,        // one file
  rowsAtLimitApprox: 330_000, // what 60 MB of real Flat File V2 rows is, about (shown to sellers as 'about')
  heapAtLimitMb: 1_150,      // memory the check needs at the limit, about: 330,000 rows x 400 B + 60 MB x 17 B = 1,152 MB on the widest shape tested
  maxPreviewRows: 100_000,   // Fee Preview rows (one per SKU in a real file)
  maxPreviewBytes: 30e6,
  maxDeclaredBytes: 5e6,     // declared dimensions: same figure as the parser (src/ingest/declared.js DECLARED_LIMITS), so a seller never sees two different caps
  maxDeclaredRows: 50_000,
  maxRulePackBytes: 1e6,
  inlineMaxRows: 10_000,     // main-thread fallback (no Worker): blocks the page. 49k rows blocked 2.8 s at 4x and 4.7 s at 6x slowdown, so it is held to a small run
  inlineMaxBytes: 1.5e6,
  progressEveryMs: 250,
  cancelWithinMs: 1000,
};
import { countPhysicalLines } from '../ingest/eol.js';
const NL = 10;
/** The one sentence a seller sees before uploading. Built from BUDGET so the page, the refusal messages and the docs cannot disagree. */
export function limitSentence(b = BUDGET) {
  return `You can check up to ${b.maxTotalBytes / 1e6} MB of files in one run (about ${b.rowsAtLimitApprox.toLocaleString('en-US')} settlement rows). Anything bigger is refused before it is read, because the whole check is held in your browser's memory, about 19 times the file size on the widest kind of file we test (roughly ${b.heapAtLimitMb.toLocaleString('en-US')} MB at the limit). For a bigger history, run the report in date ranges.`;
}
/** Counts physical lines without decoding, with the SAME rule as the reader (src/ingest/eol.js is the one copy: LF; a CR run then LF is one; every CR of a run not followed by LF is one).
 *  A UTF-16 file has 2 bytes per char, so it is read per code unit. */
export function countLines(bytes) {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const utf16 = u.length >= 2 && ((u[0] === 0xFF && u[1] === 0xFE) || (u[0] === 0xFE && u[1] === 0xFF));
  if (!utf16) return countPhysicalLines((i) => u[i], 0, u.length);
  const le = u[0] === 0xFF; const n = Math.floor((u.length - 2) / 2);
  return countPhysicalLines((i) => (i < n ? (le ? u[2 + 2 * i] | (u[3 + 2 * i] << 8) : (u[2 + 2 * i] << 8) | u[3 + 2 * i]) : NaN), 0, n);
}
const size = (f) => (f ? f.unpackedBytes ?? f.bytes?.byteLength ?? f.bytes?.length ?? 0 : 0); // unpackedBytes: a zip is budgeted at what it unpacks to, never at its compressed size
const mb = (b) => (b / 1e6).toFixed(b < 1e6 ? 2 : 0);
/**
 * Checks ALL inputs against the declared budget BEFORE any decoding. files: [{name, bytes}], extras: { feePreview, declared, rulePack } (same shape).
 * Returns { ok, rows, bytes, advisory? } or { ok:false, code, reason, rows, bytes }. code is TOO_LARGE for size (the same code as the single-file parser error) or OVER_BUDGET for rows/other caps.
 * reason is a plain sentence for the seller. Nothing is decoded or parsed when it refuses, so a refused run cannot run out of memory first.
 */
export function preflight(files, { inline = false, budget = BUDGET, extras = {} } = {}) {
  const sum = (inline ? budget.inlineMaxBytes : budget.maxTotalBytes);
  const refuse = (code, reason, rows, bytes) => ({ ok: false, code, reason, rows, bytes });
  let rows = 0, bytes = 0;
  for (const f of files) { const b = size(f); bytes += b; if (f.unpackedBytes == null) rows += Math.max(0, countLines(f.bytes) - 1); } // header line is not a data row
  const optional = ['feePreview', 'declared', 'rulePack']; let total = bytes; for (const k of optional) total += size(extras[k]);
  const caps = { feePreview: budget.maxPreviewBytes, declared: budget.maxDeclaredBytes, rulePack: budget.maxRulePackBytes };
  const lbl = { feePreview: 'Fee Preview file', declared: 'declared-dimensions file', rulePack: 'rule pack file' };
  if (inline) { if (total > sum || rows > budget.inlineMaxRows) return refuse('OVER_BUDGET', `This browser cannot run the check in the background, so it is limited to about ${budget.inlineMaxRows.toLocaleString('en-US')} rows (${sum / 1e6} MB) to keep the page from freezing. Your files have about ${rows.toLocaleString('en-US')} rows. Use a current desktop browser, or split the file. Nothing was checked.`, rows, total); }
  for (const f of files) if (size(f) > budget.maxFileBytes) return refuse('TOO_LARGE', `The file "${String(f.name ?? '').slice(0, 80)}" is ${mb(size(f))} MB, over the limit. ${limitSentence(budget)} Nothing was checked.`, rows, total);
  if (total > budget.maxTotalBytes) return refuse('TOO_LARGE', `Your files add up to ${mb(total)} MB, over the limit. ${limitSentence(budget)} Nothing was checked, and no file was half-processed.`, rows, total);
  for (const k of optional) if (size(extras[k]) > caps[k]) return refuse('TOO_LARGE', `The ${lbl[k]} is ${mb(size(extras[k]))} MB. The limit for it is ${caps[k] / 1e6} MB. Nothing was checked.`, rows, total);
  if (rows > budget.maxRows) return refuse('OVER_BUDGET', `Your files have about ${rows.toLocaleString('en-US')} rows, more than the ${budget.maxRows.toLocaleString('en-US')} one run can hold even when the lines are short. ${limitSentence(budget)} Nothing was checked, and nothing was cut off silently.`, rows, total);
  if (extras.feePreview) { const pr = Math.max(0, countLines(extras.feePreview.bytes) - 1); if (pr > budget.maxPreviewRows) return refuse('OVER_BUDGET', `The Fee Preview file has about ${pr.toLocaleString('en-US')} rows. The limit is ${budget.maxPreviewRows.toLocaleString('en-US')}. Nothing was checked.`, rows, total); }
  if (extras.declared) { const dr = Math.max(0, countLines(extras.declared.bytes) - 1); if (dr > budget.maxDeclaredRows) return refuse('OVER_BUDGET', `The declared-dimensions file has more than ${budget.maxDeclaredRows.toLocaleString('en-US')} lines. It was not read. Split it or remove SKUs you do not need. Nothing was checked.`, rows, total); }
  const advisory = !inline && rows > budget.provenSlowDeviceRows ? `Your files have about ${rows.toLocaleString('en-US')} rows. This size is only verified on a desktop browser. A run needs memory in proportion to the file size, up to about 19 times it on the widest files we test (about ${Math.round(total * 19 / 1e6)} MB for yours at that rate), so on a phone it may be slow or run out of memory. If it does, run it on a desktop.` : undefined;
  return { ok: true, rows, bytes: total, ...(advisory ? { advisory } : {}) };
}

/** Status (not an error) shown when a run has gone this long with no progress message. It states the clock only: no cause, no diagnosis, no time estimate. */
export const STALL_MS = 5 * 60 * 1000;
export const STALL_STATUS = 'This is taking longer than usual. It may still finish. You can wait, or cancel and run the report in smaller date ranges.';
