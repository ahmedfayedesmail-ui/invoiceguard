// Page-side runner. Prefers the module Worker; falls back to the main thread with a smaller declared budget.
// start(input, { onProgress }) -> { promise, cancel }. promise resolves { ok:true, report, via } or { ok:false, code, message }.
import { MSG, transferList } from './protocol.js';
import { runJob } from './worker-core.js';
import { BUDGET, STALL_MS, STALL_STATUS } from './budget.js';

/**
 * The Worker script must come from this page's own origin over http(s). Relative URLs resolve against the page. blob:, data:, javascript:, file:,
 * other origins and URLs with credentials are refused, so the no-egress claim does not depend on the CSP alone. Throws on refusal (a wiring bug, never user input).
 */
export function assertSameOriginWorkerUrl(workerUrl, { base = globalThis.location?.href ?? 'http://page.invalid/', origin = globalThis.location?.origin ?? new URL(base).origin } = {}) {
  let u; try { u = new URL(String(workerUrl), base); } catch { u = null; }
  const bad = !u || !['http:', 'https:'].includes(u.protocol) || u.origin !== origin || u.username || u.password;
  if (bad) { const e = new Error('WORKER_URL_REFUSED: the audit worker must be loaded from this page\'s own origin.'); e.code = 'WORKER_URL_REFUSED'; throw e; }
  return u.href;
}

export function createRunner({ workerUrl, WorkerCtor = typeof Worker !== 'undefined' ? Worker : null, originOverride, stallMs = STALL_MS } = {}) {
  if (workerUrl) workerUrl = assertSameOriginWorkerUrl(workerUrl, originOverride ? { origin: originOverride.origin, base: originOverride.base } : undefined);
  let seq = 0;
  const tick = () => new Promise((r) => setTimeout(r, 0));
  function start(input, { onProgress = () => {}, onNotice = () => {}, onStatus = () => {}, forceInline = false } = {}) {
    const id = ++seq; let settled = false, cancel, finish, stallTimer = null;
    // Watchdog: a status, never an error and never a stop. Any worker message counts as progress and re-arms it. Cancel keeps working throughout.
    const arm = () => { clearTimeout(stallTimer); if (!settled) stallTimer = setTimeout(() => { if (!settled) onStatus(STALL_STATUS); }, stallMs); };
    const promise = new Promise((resolve) => {
      finish = (v) => { if (!settled) { settled = true; clearTimeout(stallTimer); resolve(v); } };
      const handle = (m) => {
        arm();
        if (m.type === MSG.PROGRESS) { const { type, id: _i, ...detail } = m; onProgress(detail); } // stage, done, total and, when the engine reports them, rule, rulesDone, rulesTotal, rows
        else if (m.type === MSG.NOTICE) onNotice(m.message);
        else if (m.type === MSG.RESULT) finish({ ok: true, report: m.report, via: w ? 'worker' : 'inline' });
        else if (m.type === MSG.ERROR) finish({ ok: false, code: m.code, message: m.message });
      };
      let w = null;
      if (!forceInline && WorkerCtor && workerUrl) { try { w = new WorkerCtor(workerUrl, { type: 'module' }); } catch { w = null; } }
      if (w) {
        let started = false; const handleStarted = (m) => { started = true; handle(m); };
        w.onmessage = (e) => handleStarted(e.data);
        // A worker that dies after it started is almost always the browser running out of memory. Say so and say no report exists: never a partial one.
        const died = () => { finish(started ? { ok: false, code: 'WORKER_DIED', message: 'The check stopped before it finished, most likely because this browser ran out of memory. Nothing was checked and no report was produced. Close other tabs and try again, or run the report in smaller date ranges.' } : { ok: false, code: 'WORKER_FAILED', message: 'The background worker could not start in this browser, so nothing was checked. Reload the page, or use a current desktop browser.' }); try { w.terminate(); } catch {} };
        w.onerror = died; w.onmessageerror = died;
        arm(); w.postMessage({ type: MSG.RUN, id, input }, transferList(input));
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
