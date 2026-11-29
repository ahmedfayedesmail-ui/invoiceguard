// Set WORKER_URL to 'worker/audit.worker.js' when workstream C delivers it. While it is null the page runs the audit on the main thread
// and says so. It is not probed, because a probe for a missing file would be a network request.
export const WORKER_URL = null;
