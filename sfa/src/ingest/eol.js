// The ONE line-end rule, used by the reader (src/ingest/reader.js) and by the preflight row count (src/runtime/budget.js countLines).
// Two copies of this rule disagreed once (a CR-only file read as one line at preflight and as millions of records in the parser), so there is no second copy.
// Rule: LF is one line end. A run of CR followed by LF is ONE line end (CR CR LF is what a CRLF file converted twice looks like). Every CR in a run that is NOT followed by LF is its own line end.
// Linear: the end of a CR run is remembered, so a long run of lone CRs is scanned once, not once per CR.
/** unitAt(i) returns the code unit at i (or NaN past the end). Returns eolLen(i, n): 0 when i is not at a line end, else how many units the line end takes. */
export function eolScanner(unitAt) {
  let runStart = -1, runEnd = -1, runLF = false;
  return function eolLen(i, n) {
    const c = unitAt(i); if (c === 10) return 1; if (c !== 13) return 0;
    if (!(i >= runStart && i < runEnd)) { let j = i; while (j < n && unitAt(j) === 13) j++; runStart = i; runEnd = j; runLF = j < n && unitAt(j) === 10; }
    return runLF ? runEnd - i + 1 : 1;
  };
}
/** Number of physical lines in n code units starting at unit `from`: line ends, plus one when text follows the last line end. */
export function countPhysicalLines(unitAt, from, n) {
  const eol = eolScanner(unitAt); let ends = 0, i = from, last = -1;
  while (i < n) { const L = eol(i, n); if (L) { ends++; i += L; last = -1; } else { last = unitAt(i); i++; } }
  return ends + (last !== -1 ? 1 : 0);
}
