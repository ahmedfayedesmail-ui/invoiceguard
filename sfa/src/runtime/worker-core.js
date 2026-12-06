// The audit job itself, independent of where it runs (Worker or main-thread fallback). Easy to unit test in Node.
import * as api from '../index.js';
import { preflight } from './budget.js';
import { looksLikeZip, zipClaimedSize, expandArchives } from '../ingest/archive.js';
import { MSG, normalizeProgress } from './protocol.js';

const bytesOf = (f) => (f.bytes instanceof Uint8Array ? f.bytes : new Uint8Array(f.bytes));
/** Runs one audit. post(msg) receives progress/result/error. yieldFn lets the fallback hand the thread back between steps. */
export async function runJob(id, input, post, { inline = false, yieldFn = async () => {}, isCancelled = () => false, deps = api } = {}) {
  const { decodeBytes, runAudit } = deps; // deps is injectable so tests can prove what the engine receives
  let lastPost = 0, lastRule = null; const prog = (stage, done, total, force) => { const n = Date.now(); if (force || n - lastPost >= 100) { lastPost = n; post({ type: MSG.PROGRESS, id, stage, done, total }); } };
  // Engine progress (stage, rule id, rules done/total, rows) is forwarded as is. A hook that is absent, partial or throwing degrades to stage-only; it can never fail the run.
  const engineProgress = (...a) => { try { const d = normalizeProgress(...a); if (!d.stage) d.stage = 'rules'; const n = Date.now(); if (d.rule !== lastRule || n - lastPost >= 100) { lastRule = d.rule ?? lastRule; lastPost = n; post({ type: MSG.PROGRESS, id, ...d }); } } catch { /* progress is advisory */ } };
  try {
    let files = input.settlements ?? [];
    prog('read', 0, files.length, true);
    // A zip is budgeted at the size it unpacks to, BEFORE anything is inflated and before any budget is spent. Same refusal, same words, as the same reports uploaded directly.
    if (files.some((f) => looksLikeZip(bytesOf(f)))) {
      const stub = files.map((f) => { const u = bytesOf(f); const c = looksLikeZip(u) ? zipClaimedSize(u) : null; return c == null ? f : { name: f.name, unpackedBytes: c }; });
      const pre = preflight(stub, { inline, extras: { feePreview: input.feePreview, declared: input.declared, rulePack: input.rulePack } });
      if (!pre.ok) { post({ type: MSG.ERROR, id, code: pre.code ?? 'OVER_BUDGET', message: pre.reason }); return; }
      const ex = await expandArchives(files.map((f) => ({ ...f, bytes: bytesOf(f) })));
      if (!ex.ok) { post({ type: MSG.ERROR, id, code: ex.error, message: ex.message }); return; }
      files = ex.files;
    }
    const pf = preflight(files, { inline, extras: { feePreview: input.feePreview, declared: input.declared, rulePack: input.rulePack } });
    if (!pf.ok) { post({ type: MSG.ERROR, id, code: pf.code ?? 'OVER_BUDGET', message: pf.reason }); return; }
    if (pf.advisory) post({ type: MSG.NOTICE, id, message: pf.advisory });
    const texts = [];
    for (let i = 0; i < files.length; i++) {
      if (isCancelled()) { post({ type: MSG.ERROR, id, code: 'CANCELLED', message: 'Cancelled.' }); return; }
      prog('decode', i, files.length, true); await yieldFn();
      const dec = decodeBytes(bytesOf(files[i])); files[i].bytes = null; // keep the WHOLE decode result (encoding, guessed, issues), not just the text, and drop the bytes
      // Interim guard until the parser takes the decode result everywhere: a file the decoder says may be Shift_JIS / mojibake is refused, never audited as garbled text.
      const bad = (dec.issues ?? []).find((x) => x.code === 'ENCODING_MAYBE_SHIFT_JIS' || x.code === 'MOJIBAKE_SUSPECT');
      if (bad && deps.SETTLEMENT_INPUT_OBJECTS !== true) { post({ type: MSG.ERROR, id, code: 'ENCODING', message: `The file "${String(files[i].name ?? '').slice(0, 80)}" looks like it was saved in a different text encoding (for example Japanese Shift_JIS), so SKUs and descriptions would be read wrongly. Save it as UTF-8 text and add it again. Nothing was checked.` }); return; }
      // A file whose decode carried a note (guessed encoding, BOM, replacement characters) goes to the engine WITH the decode result, so the report can say so (S3.17). A clean file stays bare text, as before.
      const noted = deps.SETTLEMENT_INPUT_OBJECTS === true || (dec.issues ?? []).length > 0 || dec.guessed === true;
      texts.push(noted ? { name: String(files[i].name ?? ''), text: dec.text, decode: dec } : dec.text);
    }
    const side = (f) => (f ? decodeBytes(bytesOf(f)).text : undefined);
    const api = deps;
    // The engine takes PARSED declared rows, never raw text (raw text silently skipped D3/D9 once). A declared file that cannot be read holds the whole run with the parser's own reason.
    let declared, declaredNote = '';
    if (input.declared) {
      if (typeof api.validateDeclared !== 'function') { post({ type: MSG.ERROR, id, code: 'DECLARED_HELD', message: 'Your declared-dimensions file could not be read by this version, so size-tier checks cannot run. Nothing was checked. Remove the file to run the other checks.' }); return; }
      const d = api.validateDeclared(side(input.declared), { fileName: String(input.declared.name ?? '').slice(0, 80) });
      if (!d.ok) { post({ type: MSG.ERROR, id, code: 'DECLARED_HELD', message: d.message + ' Nothing was checked. Fix the file or remove it to run the other checks.' }); return; }
      declared = d.rows; declaredNote = d.message || '';
    }
    const run = { settlements: texts, feePreview: side(input.feePreview), declared, rulePack: side(input.rulePack), surcharge: input.surcharge, claimWindow: input.claimWindow };
    prog('rules', 0, 1, true); await yieldFn();
    if (isCancelled()) { post({ type: MSG.ERROR, id, code: 'CANCELLED', message: 'Cancelled.' }); return; }
    const report = runAudit(run, { ...(input.params ?? {}) }, { onProgress: engineProgress }); // the hook is the THIRD argument, never in params: the report embeds params and a function in it cannot cross postMessage (R1)
    if (declaredNote && report && Array.isArray(report.dataQuality)) report.dataQuality.push(declaredNote); // partial use of the declared file is stated, never silent
    prog('gate', 1, 1, true);
    post({ type: MSG.RESULT, id, report });
  } catch (e) { post({ type: MSG.ERROR, id, code: 'FAILED', message: 'The check could not run: ' + String(e?.message ?? e).slice(0, 200) }); }
}
