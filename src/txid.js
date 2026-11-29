// The id classifier moved into the sfa tree so the quality gate can run the correction path as a real test.
// This file stays as the v1 app's import path; there is one implementation, in sfa/src/ingest/txid.js.
export { classifyTransactionId } from '../sfa/src/ingest/txid.js';
