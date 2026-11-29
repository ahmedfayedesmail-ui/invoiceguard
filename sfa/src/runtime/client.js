// Page-side runner. Prefers the module Worker; falls back to the main thread with a smaller declared budget.
// start(input, { onProgress }) -> { promise, cancel }. promise resolves { ok:true, report, via } or { ok:false, code, message }.
import { MSG, transferList } from './protocol.js';
import { runJob } from './worker-core.js';
import { BUDGET } from './budget.js';

export function createRunner({ workerUrl, WorkerCtor = typeof Worker !== 'undefined' ? Worker : null } = {}) {
  let seq = 0;
  const tick = () => new Promise((r) => setTimeout(r, 0));
  function start(input, { onProgress = () => {}, onNotice = () => {}, forceInline = false } = {}) {
    const id = ++seq; let settled = false, cancel, finish;
    const promise = new Promise((resolve) => {
      finish = (v) => { if (!settled) { settled = true; resolve(v); } };
      const handle = (m) => {
        if (m.type === MSG.PROGRESS) { const { type, id: _i, ...detail } = m; onProgress(detail); } // stage, done, total and, when the engine reports them, rule, rulesDone, rulesTotal, rows
        else if (m.type === MSG.NOTICE) onNotice(m.message);
        else if (m.type === MSG.RESULT) finish({ ok: true, report: m.report, via: w ? 'worker' : 'inline' });
        else if (m.type === MSG.ERROR) finish({ ok: false, code: m.code, message: m.message });
      };
      let w = null;
      if (!forceInline && WorkerCtor && workerUrl) { try { w = new WorkerCtor(workerUrl, { type: 'module' }); } catch { w = null; } }
      if (w) {
        w.onmessage = (e) => handle(e.data);
        w.onerror = () => { finish({ ok: false, code: 'WORKER_FAILED', message: 'The background worker could not start in this browser, so nothing was checked. Reload the page, or use a current desktop browser.' }); try { w.terminate(); } catch {} };
        w.postMessage({ type: MSG.RUN, id, input }, transferList(input));
        cancel = () => { try { w.terminate(); } catch {} finish({ ok: false, code: 'CANCELLED', message: 'Cancelled.' }); }; // the audit is one synchronous block, so ending the worker is the only way to stop it
      } else {
        let cancelled = false; cancel = () => { cancelled = true; };
        runJob(id, input, handle, { inline: true, yieldFn: tick, isCancelled: () => cancelled });
      }
    });
    return { promise, cancel: () => cancel?.() };
  }
  return { start, budget: BUDGET };
}
