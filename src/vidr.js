// The VAT invoice report parser moved into the sfa tree so the quality gate can run the correction path as a real test.
// This file stays as the v1 app's import path; there is one implementation, in sfa/src/ingest/vidr.js.
export { parseTsv, parseVidr, needsInvoice, vidrChannelStats } from '../sfa/src/ingest/vidr.js';
