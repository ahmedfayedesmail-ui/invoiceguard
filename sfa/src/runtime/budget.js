// Declared performance budget for one audit run. These numbers are TESTED (test/c-runtime) and shown to the seller
// BEFORE a run, so a limit is never discovered by a crash. Measured on a 1-core / 2 GB reference box, see docs/ws/c/BUDGET.md.
export const BUDGET = {
  maxRows: 500_000,          // BACKSTOP for files of unusually short lines (the 60 MB limit is the declared one); data lines across all settlement files of one run
  provenSlowDeviceRows: 100_000, // verified on a simulated mid-range phone (6x slowdown: 11.6 s, no page block over 100 ms). Above this the page advises a desktop. NOT a measured phone number.
  // THE declared size limit, one number. Decided: 60 MB summed over ALL inputs of one run (settlements + Fee Preview + declared dimensions + rule pack).
  // Memory is about 7.5x the text (measured 546 MB min heap for 71 MB, F measured about 7.3x), so 60 MB needs about 470 MB (measured 463 MB min heap at 59 MB of text on the integrated tree, 7.8x). Page, docs and tests all read it from here.
  maxTotalBytes: 60e6,
  maxBytes: 60e6,            // settlement files together (same number: a single file over it is over the total too)
  maxFileBytes: 60e6,        // one file
  rowsAtLimitApprox: 330_000, // what 60 MB of real Flat File V2 rows is, about (shown to sellers as 'about')
  heapAtLimitMb: 470,        // memory the check needs at the limit, about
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
const NL = 10;
/** The one sentence a seller sees before uploading. Built from BUDGET so the page, the refusal messages and the docs cannot disagree. */
export function limitSentence(b = BUDGET) {
  return `You can check up to ${b.maxTotalBytes / 1e6} MB of files in one run (about ${b.rowsAtLimitApprox.toLocaleString('en-US')} settlement rows). Anything bigger is refused before it is read, because the whole check is held in your browser's memory, about 7 to 8 times the file size (roughly ${b.heapAtLimitMb} MB at the limit). For a bigger history, run the report in date ranges.`;
}
/** Counts line ends without decoding, the way the reader splits them (src/ingest/reader.js): LF is one, a run of CR then LF is one, a lone CR (or a run of CR not followed by LF) is one.
 *  A UTF-16 file has 2 bytes per char, so it is read per code unit. Counting LF only let a CR-only file of tiny rows read as one line here and as millions of records in the parser. */
export function countLines(bytes) {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes); let n = 0;
  const utf16 = u.length >= 2 && ((u[0] === 0xFF && u[1] === 0xFE) || (u[0] === 0xFE && u[1] === 0xFF));
  const step = utf16 ? 2 : 1; const le = utf16 && u[0] === 0xFF; const start = utf16 ? 2 : 0;
  const unit = (i) => (i + step > u.length ? -1 : !utf16 ? u[i] : le ? u[i] | (u[i + 1] << 8) : (u[i] << 8) | u[i + 1]);
  let last = -1;
  for (let i = start; i < u.length; i += step) {
    const c = unit(i); last = c;
    if (c === 10) n++;
    else if (c === 13) { const nx = unit(i + step); if (nx !== 13 && nx !== 10) n++; }
  }
  return n + (last !== -1 && last !== 10 && last !== 13 ? 1 : 0);
}
const size = (f) => (f ? f.bytes?.byteLength ?? f.bytes?.length ?? 0 : 0);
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
  for (const f of files) { const b = size(f); bytes += b; rows += Math.max(0, countLines(f.bytes) - 1); } // header line is not a data row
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
  const advisory = !inline && rows > budget.provenSlowDeviceRows ? `Your files have about ${rows.toLocaleString('en-US')} rows. This size is only verified on a desktop browser. A run needs about 7 to 8 times the file size in memory (about ${Math.round(total * 7.5 / 1e6)} MB for yours), so on a phone it may be slow or run out of memory. If it does, run it on a desktop.` : undefined;
  return { ok: true, rows, bytes: total, ...(advisory ? { advisory } : {}) };
}

/** Status (not an error) shown when a run has gone this long with no progress message. It states the clock only: no cause, no diagnosis, no time estimate. */
export const STALL_MS = 5 * 60 * 1000;
export const STALL_STATUS = 'This is taking longer than usual. It may still finish. You can wait, or cancel and run the report in smaller date ranges.';
