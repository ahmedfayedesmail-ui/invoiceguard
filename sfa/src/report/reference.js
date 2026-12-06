// One reference per finding in one report: "finding N", 1-based, a position in this report's own list (owner-approved format, 5 December).
//
// A reference is a POSITION, not an identity. It is unique inside one report because positions are; it is the same string in report.md,
// findings.csv, next-steps.csv and report.json because all four number the same list in the same order; and it can change when a finding is
// added or removed, so every report that prints one says so once (REFERENCE_NOTE). It never carries the internal id, a rule code, a composite
// key, a field name or a state name, so a client can read it and it cannot leak how the engine names things.
//
// Why not the internal id: it is the engine's key (rule:sku:fee:currency:marketplace:day). It names the engine's own parts, it can be long,
// and it is the thing the dedupe and the office decisions use. A client reference must not be any of those.

export const REFERENCE_NOTE = 'A reference in this report is a position in this report, not an identity: adding or removing a finding can change which number a finding has.';

/** The reference string for a 1-based position. Anything that is not a whole position gets no reference, never a made-up one. */
export function referenceOf(rank) {
  if (!Number.isInteger(rank) || rank < 1) return '';
  return `finding ${rank}`;
}

/** Every finding's reference, in the report's own order. */
export const referencesOf = (findings) => (Array.isArray(findings) ? findings : []).map((_, i) => referenceOf(i + 1));

/** A reference read back to its position, or null. "finding 0", "finding 01", "Finding 1", "finding 1 " and "1" are not references. */
export function positionOf(text) {
  const m = /^finding ([1-9]\d*)$/.exec(String(text ?? ''));
  return m ? Number(m[1]) : null;
}

/** The finding a reference points at in this report's list, or null when it points at nothing here. */
export function resolveReference(findings, text) {
  const n = positionOf(text);
  if (n == null) return null;
  return Array.isArray(findings) && n <= findings.length ? findings[n - 1] : null;
}

/** References in prose, with the plural at 2 and never a "finding 0": [] -> '', [1] -> 'finding 1', [1,2] -> 'findings 1 and 2'. */
export function referencesText(ranks) {
  const list = (Array.isArray(ranks) ? ranks : []).filter((r) => Number.isInteger(r) && r >= 1);
  if (!list.length) return '';
  if (list.length === 1) return `finding ${list[0]}`;
  const head = list.slice(0, -1).map((r) => String(r)).join(', ');
  return `findings ${head} and ${list[list.length - 1]}`;
}
