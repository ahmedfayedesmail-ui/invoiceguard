// Public surface of the report module (workstream D). Everything here is a pure function of
// (report, sources, generatedAt): no network, no storage, no clock.
export { clean, csvCell, csvRow, csvTable } from './text.js';
export { parseCsv, parseCsvLine } from './csv.js';
export { SourceBook, refsOf, normaliseRef, lineAt, numOrNull } from './sources.js';
export { packCitationLines } from "./citation.js";
export { CLAIM_STATES, STATE_TEXT, claimStateOf, directionOf, directionClause, reasonCodesOf, FILING_STATES, filingStateOf, filingBlockersOf, filingBlockerCodes, CLAIM_LANGUAGE_RULES, claimLanguageAllowed } from './state.js';
export { toMinor, fromMinor, formatMinor, groupMinor, exponentOf } from './money.js';
export { deriveTotals, resolveTotals, totalsForExport } from './totals.js';
export { reproduceFinding } from './reproduce.js';
export { preflight, ExportIntegrityError } from './integrity.js';
export { nextStep } from './next-step.js';
export { submissionChecklist, submissionCsv, submissionSummary, classifyRequirement, SUBMISSION_HEADER, STATUS } from './submission.js';
export { claimChecklist, attachFor, missingReports, reimbursedCheck, windowConflict, RULE_TO_CHECKLIST, windowConflicts, windowSettled, windowHolds, windowReasonLine, windowStatusOf, statedWindow, duplicateClaimWarning, STATED_WINDOWS } from './claim-checklist.js';
export { CLAIM_CHECKLISTS, CLAIM_CHECKLISTS_ACCESSED_ON } from './claim-data.js';
export { findingsCsv } from './findings-csv.js';
export { nextStepsCsv } from './next-steps-csv.js';
export { reportMarkdown } from './report-md.js';
export { reportJson, EXPORT_FORMAT } from './report-json.js';
export { evidenceCsv, caseText, evidencePack } from './evidence.js';
export { manifestText } from './manifest.js';
export { buildBundle, bundleNames } from './bundle.js';
export { zipStore, readZip, crc32 } from './zip.js';
export { sha256Hex, sha256Bytes } from './sha256.js';
export { TOOL } from './version.js';
export { FORM_PACK, FORM_PACK_ID, FORM_SOURCE, FORM_RULES, NOT_STATED, READY_NO_DEADLINE, NO_DEADLINE } from './claim-form.js';
export { coverageStructure, coverageLines } from './coverage.js';
export { summaryOf } from './summary.js';
export { CONDITIONAL } from './claim-checklist.js';
