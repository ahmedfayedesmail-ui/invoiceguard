// Same-origin module worker. Started with new Worker(url, { type: 'module' }); never a blob URL (the CSP allows 'self' only).
import { runJob } from '../../src/runtime/worker-core.js';
import { MSG } from '../../src/runtime/protocol.js';
self.onmessage = (e) => { const m = e.data; if (m?.type === MSG.RUN) runJob(m.id, m.input, (x) => self.postMessage(x)); }; // cancel is a terminate() from the page: the audit is one synchronous block
self.postMessage({ type: 'ready' });
