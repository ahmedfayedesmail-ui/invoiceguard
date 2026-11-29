// Declared performance budget for one audit run. These numbers are TESTED (test/c-runtime) and shown to the seller
// BEFORE a run, so a limit is never discovered by a crash. Measured on a 1-core / 2 GB reference box, see docs/ws/c/BUDGET.md.
export const BUDGET = {
  maxRows: 500_000,          // data lines across all settlement files of one run
  provenSlowDeviceRows: 100_000, // verified on a simulated mid-range phone (6x slowdown: 11.6 s, no page block over 100 ms). Above this the page advises a desktop. NOT a measured phone number.
  maxBytes: 100e6,           // bytes across all settlement files of one run (500k rows is ~71 MB of V2 text)
  maxFileBytes: 100e6,       // one file
  maxTotalBytes: 100e6,      // ALL inputs of one run together: settlements + Fee Preview + declared dimensions + rule pack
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
/** Counts newline bytes without decoding. A UTF-16 file has 2 bytes per char, so its newline count is read per code unit. */
export function countLines(bytes) {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes); let n = 0;
  const utf16 = u.length >= 2 && ((u[0] === 0xFF && u[1] === 0xFE) || (u[0] === 0xFE && u[1] === 0xFF));
  if (!utf16) { for (let i = 0; i < u.length; i++) if (u[i] === NL) n++; return n + (u.length && u[u.length - 1] !== NL ? 1 : 0); }
  const le = u[0] === 0xFF; for (let i = 2; i + 1 < u.length; i += 2) if ((le ? u[i] === NL && u[i + 1] === 0 : u[i] === 0 && u[i + 1] === NL)) n++;
  return n + 1;
}
/**
 * Checks files against the declared budget BEFORE any decoding. files: [{name, bytes}]. Returns { ok, rows, bytes, reason? }.
 * reason is a plain sentence for the seller that names the limit and what to do.
 */
export function preflight(files, { inline = false, budget = BUDGET, extras = {} } = {}) {
  let rows = 0, bytes = 0; const maxRows = inline ? budget.inlineMaxRows : budget.maxRows, maxBytes = inline ? budget.inlineMaxBytes : budget.maxBytes;
  for (const f of files) { const b = f.bytes.byteLength ?? f.bytes.length; bytes += b; if (b > budget.maxFileBytes) return { ok: false, rows, bytes, reason: `The file "${String(f.name ?? '').slice(0, 80)}" is ${(b / 1e6).toFixed(0)} MB. This page reads at most ${budget.maxFileBytes / 1e6} MB per file. Nothing was checked.` }; rows += Math.max(0, countLines(f.bytes) - 1); } // header line is not a data row
  if (bytes > maxBytes || rows > maxRows) return { ok: false, rows, bytes, reason: inline
    ? `This browser cannot run the check in the background, so it is limited to about ${maxRows.toLocaleString('en-US')} rows (${maxBytes / 1e6} MB) to keep the page from freezing. Your files have about ${rows.toLocaleString('en-US')} rows. Use a current desktop browser, or split the file. Nothing was checked.`
    : `Your files have about ${rows.toLocaleString('en-US')} rows (${(bytes / 1e6).toFixed(0)} MB). One run is limited to ${maxRows.toLocaleString('en-US')} rows or ${maxBytes / 1e6} MB, because the whole check is held in this tab's memory. Split the report by date range and run it in parts. Nothing was checked, and nothing was cut off silently.` };
  // Optional inputs: each has its own declared cap, and every byte counts toward the total cap, so many small files plus extras cannot slip past.
  const size = (f) => (f ? f.bytes?.byteLength ?? f.bytes?.length ?? 0 : 0); const lbl = { feePreview: 'Fee Preview file', declared: 'declared-dimensions file', rulePack: 'rule pack file' };
  const caps = { feePreview: budget.maxPreviewBytes, declared: budget.maxDeclaredBytes, rulePack: budget.maxRulePackBytes }; let total = bytes;
  for (const k of ['feePreview', 'declared', 'rulePack']) { const b = size(extras[k]); total += b; if (b > caps[k]) return { ok: false, rows, bytes: total, reason: `The ${lbl[k]} is ${(b / 1e6).toFixed(1)} MB. The limit for it is ${caps[k] / 1e6} MB. Nothing was checked.` }; }
  if (extras.feePreview) { const pr = Math.max(0, countLines(extras.feePreview.bytes) - 1); if (pr > budget.maxPreviewRows) return { ok: false, rows, bytes: total, reason: `The Fee Preview file has about ${pr.toLocaleString('en-US')} rows. The limit is ${budget.maxPreviewRows.toLocaleString('en-US')}. Nothing was checked.` }; }
  if (extras.declared) { const dr = Math.max(0, countLines(extras.declared.bytes) - 1); if (dr > budget.maxDeclaredRows) return { ok: false, rows, bytes: total, reason: `The declared-dimensions file has more than ${budget.maxDeclaredRows.toLocaleString('en-US')} lines. It was not read. Split it or remove SKUs you do not need. Nothing was checked.` }; }
  if (total > budget.maxTotalBytes) return { ok: false, rows, bytes: total, reason: `Your files add up to ${(total / 1e6).toFixed(0)} MB. One run is limited to ${budget.maxTotalBytes / 1e6} MB across all files together. Split the work into several runs. Nothing was checked, and no file was half-processed.` };
  const advisory = !inline && rows > budget.provenSlowDeviceRows ? `Your files have about ${rows.toLocaleString('en-US')} rows. This size is only verified on a desktop browser. On a phone it may be slow or run out of memory. If it does, run it on a desktop.` : undefined;
  return { ok: true, rows, bytes: total, ...(advisory ? { advisory } : {}) };
}
