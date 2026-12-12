// Legacy facade (kept until Wave 4). The implementation lives in src/ingest/. Re-export only.
// The legacy engine expects over-cap files to be truncated and flagged, so this facade passes overCap:'truncate'. ingest/index.js REFUSES by default.
import { parseSettlement as ps } from './ingest/index.js';
export { SETTLEMENT_COLUMNS, LIMITS, decodeBytes, parseAmount, parseLoose, detectConvention, parseDate, parseFeePreview, FEE_PREVIEW_COLUMNS } from './ingest/index.js';
export const parseSettlement = (text, opts = {}) => ps(text, { overCap: 'truncate', ...opts });
