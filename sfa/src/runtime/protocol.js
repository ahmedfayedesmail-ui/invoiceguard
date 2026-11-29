// Worker protocol. Plain JSON-safe messages plus transferable ArrayBuffers (bytes cross the boundary, never parsed rows).
//   page -> worker: { type:'run', id, input }  | { type:'cancel', id }
//   worker -> page: { type:'progress', id, stage, done, total } | { type:'notice', id, message } (advice shown before the run, e.g. size only verified on desktop) | { type:'result', id, report } | { type:'error', id, message, code? }
// input = { settlements:[{name, bytes:ArrayBuffer}], feePreview?:{name,bytes}, declared?:{name,bytes}, rulePack?:{name,bytes}, surcharge?, claimWindow?, params? }
export const STAGES = ['read', 'decode', 'parse', 'rules', 'gate'];
export const MSG = { RUN: 'run', CANCEL: 'cancel', PROGRESS: 'progress', RESULT: 'result', ERROR: 'error', NOTICE: 'notice' };
/** Collects the transferable buffers of an input so postMessage moves them instead of copying (the page keeps no second copy). */
export function transferList(input) {
  const out = []; const add = (f) => { if (f && f.bytes && f.bytes.byteLength && !out.includes(f.bytes)) out.push(f.bytes); };
  (input.settlements ?? []).forEach(add); add(input.feePreview); add(input.declared); add(input.rulePack); return out;
}
