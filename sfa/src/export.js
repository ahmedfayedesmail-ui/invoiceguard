// Legacy facade (workstream D): re-export only. The implementation lives in src/report/.
// Kept so v1 importers (web/app.js, the frozen v1 tests) keep working until Wave 4.
export { clean, csvCell, csvRow } from './report/text.js';
export { findingsCsv } from './report/findings-csv.js';
export { reportMarkdown } from './report/report-md.js';
export { evidencePack } from './report/evidence.js';
