// Worker protocol. Plain JSON-safe messages plus transferable ArrayBuffers (bytes cross the boundary, never parsed rows).
//   page -> worker: { type:'run', id, input }  | { type:'cancel', id }
//   worker -> page: { type:'progress', id, stage, done, total } | { type:'notice', id, message } (advice shown before the run, e.g. size only verified on desktop) | { type:'result', id, report } | { type:'error', id, message, code? }
// input = { settlements:[{name, bytes:ArrayBuffer}], feePreview?:{name,bytes}, declared?:{name,bytes}, rulePack?:{name,bytes}, surcharge?, claimWindow?, params? }
/**
 * Turns whatever the engine reports into a clone-safe progress detail. Accepts (stage, done, total) or one object
 * { stage, rule, rulesDone, rulesTotal, rows, rowsTotal }. Unknown or malformed fields are dropped, so a missing field degrades to the stage-only display and nothing here can throw.
 */
export function normalizeProgress(a, b, c) {
  const o = a && typeof a === 'object' ? a : { stage: a, done: b, total: c }; const out = {};
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined);
  if (typeof o.stage === 'string' && STAGES.includes(o.stage)) out.stage = o.stage;
  if (typeof o.rule === 'string') out.rule = o.rule.slice(0, 20);
  for (const k of ['done', 'total', 'rulesDone', 'rulesTotal', 'rows', 'rowsTotal']) { const v = num(o[k]); if (v !== undefined) out[k] = v; }
  return out;
}
export const STAGES = ['read', 'decode', 'parse', 'rules', 'gate'];
export const MSG = { RUN: 'run', CANCEL: 'cancel', PROGRESS: 'progress', RESULT: 'result', ERROR: 'error', NOTICE: 'notice' };
/** Collects the transferable buffers of an input so postMessage moves them instead of copying (the page keeps no second copy). */
export function transferList(input) {
  const out = []; const add = (f) => { if (f && f.bytes && f.bytes.byteLength && !out.includes(f.bytes)) out.push(f.bytes); };
  (input.settlements ?? []).forEach(add); add(input.feePreview); add(input.declared); add(input.rulePack); return out;
}
