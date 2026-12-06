// Closed vocabularies shared by every module. Add a value only through Integration (docs/ARCHITECTURE-V2.md).
export const SCHEMA_VERSION = 2;
export const ERR_CODES = Object.freeze(['EMPTY', 'TOO_LARGE', 'ENCODING', 'OLD_FORMAT_XML', 'OLD_FORMAT_V1', 'NOT_TSV', 'MISSING_COLUMNS', 'DUPLICATE_COLUMN', 'BLANK_HEADER', 'NO_ROWS', 'NO_INPUT']);
export const REPORT_TYPES = Object.freeze(['settlement_v2', 'fee_preview', 'declared_dimensions', 'rulepack_json', 'settlement_v1_removed', 'settlement_xml_removed', 'unknown']);
export const DETECT_CONFIDENCE = Object.freeze(['certain', 'probable', 'none']);
export const CLAIM_STATES = Object.freeze(['claimable', 'needs_review', 'held_missing_key', 'estimate_only', 'unreliable_file', 'unverified_file', 'listing_only', 'advisory']);
export const REASON_CODES = Object.freeze(['BASELINE_NEAR_ZERO', 'SERIES_RENAMED', 'LOW_CONFIDENCE', 'AMBIGUOUS_MATCH', 'FILE_MISMATCH', 'NO_SUMMARY', 'NEEDS_TABLE', 'WINDOW_PASSED', 'NO_MONEY_BY_DESIGN']);
export const REF_SOURCES = Object.freeze(['settlement', 'fee_preview', 'declared', 'rulepack']);
export const EVIDENCE_CLASSES = Object.freeze(['arithmetic', 'estimate']);
