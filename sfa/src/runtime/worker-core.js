// The audit job itself, independent of where it runs (Worker or main-thread fallback). Easy to unit test in Node.
import * as api from '../index.js';
const { decodeBytes, runAudit } = api;
import { preflight } from './budget.js';
import { MSG } from './protocol.js';

const bytesOf = (f) => (f.bytes instanceof Uint8Array ? f.bytes : new Uint8Array(f.bytes));
/** Runs one audit. post(msg) receives progress/result/error. yieldFn lets the fallback hand the thread back between steps. */
export async function runJob(id, input, post, { inline = false, yieldFn = async () => {}, isCancelled = () => false } = {}) {
  let lastPost = 0; const prog = (stage, done, total, force) => { const n = Date.now(); if (force || n - lastPost >= 100) { lastPost = n; post({ type: MSG.PROGRESS, id, stage, done, total }); } };
  try {
    const files = input.settlements ?? [];
    prog('read', 0, files.length, true);
    const pf = preflight(files, { inline, extras: { feePreview: input.feePreview, declared: input.declared, rulePack: input.rulePack } });
    if (!pf.ok) { post({ type: MSG.ERROR, id, code: 'OVER_BUDGET', message: pf.reason }); return; }
    const texts = [];
    for (let i = 0; i < files.length; i++) {
      if (isCancelled()) { post({ type: MSG.ERROR, id, code: 'CANCELLED', message: 'Cancelled.' }); return; }
      prog('decode', i, files.length, true); await yieldFn();
      texts.push(decodeBytes(bytesOf(files[i])).text); files[i].bytes = null; // drop the bytes as soon as the text exists
    }
    const side = (f) => (f ? decodeBytes(bytesOf(f)).text : undefined);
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
    const report = runAudit(run, { ...(input.params ?? {}) }); // no in-engine progress hook yet: see docs/ws/c/REQUESTS.md R1 (the report embeds params, so a function there cannot cross the boundary)
    if (declaredNote && report && Array.isArray(report.dataQuality)) report.dataQuality.push(declaredNote); // partial use of the declared file is stated, never silent
    prog('gate', 1, 1, true);
    post({ type: MSG.RESULT, id, report });
  } catch (e) { post({ type: MSG.ERROR, id, code: 'FAILED', message: 'The check could not run: ' + String(e?.message ?? e).slice(0, 200) }); }
}
