// Public API of the auditor. The web layer, runtime and tools import from here only.
// Wave 0: re-exports the v1 modules. Owners move code behind these names without changing them.
export { runAudit, DEFAULTS, NOT_PROVE, RunMedian } from './engine.js';
export { SETTLEMENT_COLUMNS, parseSettlement, parseFeePreview, decodeBytes, parseAmount, parseDate, LIMITS } from './parse.js';
export { findingsCsv, evidencePack, reportMarkdown, clean, csvCell } from './export.js';
export { validatePack, tierOf, safePattern } from './rulepack.js';
export * from './contracts/errors.js';
export { validateReport } from './contracts/validate-report.js';
export { CURRENCY_EXPONENT, exponentOf, toMinor, fromMinor, sumMinor } from './contracts/currency.js';
export { detectReportType, parseDeclared, validateDeclared, DECLARED_COLUMNS, DECLARED_LIMITS, DECLARED_MESSAGES, declaredMessage } from './ingest/index.js';
