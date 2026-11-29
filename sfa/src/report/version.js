// Tool identity used in every export. package.json owns the version number; a test keeps these
// two in step, and nothing here reads a file at runtime (the page has no file access).
export const TOOL = { name: 'Settlement Fee Auditor', version: '0.0.1', format: 'sfa-evidence.v2' };
