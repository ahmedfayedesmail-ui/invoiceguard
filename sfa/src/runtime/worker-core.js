// The audit job itself, independent of where it runs (Worker or main-thread fallback). Easy to unit test in Node.
import { decodeBytes } from '../parse.js';
import { runAudit } from '../engine.js'; // switch to '../index.js' once the facade lands (see docs/ws/c/REQUESTS.md)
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
    const run = { settlements: texts, feePreview: side(input.feePreview), declared: input.declared ? side(input.declared) : undefined, rulePack: side(input.rulePack), surcharge: input.surcharge, claimWindow: input.claimWindow };
    prog('rules', 0, 1, true); await yieldFn();
    if (isCancelled()) { post({ type: MSG.ERROR, id, code: 'CANCELLED', message: 'Cancelled.' }); return; }
    const report = runAudit(run, { ...(input.params ?? {}) }); // no in-engine progress hook yet: see docs/ws/c/REQUESTS.md R1 (the report embeds params, so a function there cannot cross the boundary)
    prog('gate', 1, 1, true);
    post({ type: MSG.RESULT, id, report });
  } catch (e) { post({ type: MSG.ERROR, id, code: 'FAILED', message: 'The check could not run: ' + String(e?.message ?? e).slice(0, 200) }); }
}
