// ONE definition of a finding's identity in the engine.
//
// A rule does not format an id of its own and no consumer parses one. A rule hands this module the fields it
// groups by, in order, and gets back a structured value; the canonical string is produced here and nowhere else.
//
//   identity('D7', [desc, amountType, currency, why, firstDay]) -> { rule, parts, canonical }
//
// `canonical` is an INTERNAL join key. It never appears on a client-facing surface: the report, the csv, the
// markdown and the manifest name the thing in human terms. A client reference is a separate rendering built
// from the same fields and does not share this code path.
//
// Parts are joined with ':'. A part is the client's own text, so a part may itself contain ':' or '%'; both are
// percent-encoded inside the part before the join. Escaping, never refusing: a seller SKU with a colon in it is
// data, not an error, and it must not be able to change how the parts split. The structured value keeps the
// client's text exactly as it arrived; only the canonical string is escaped.
const escapePart = (s) => s.replace(/%/g, '%25').replace(/:/g, '%3A');

export function identity(rule, parts) {
  const p = parts.map((x) => (x === null || x === undefined ? '' : String(x)));
  const enc = p.map(escapePart);
  for (const e of enc) if (e.includes(':')) throw new Error('identity: a part still contains a raw colon after escaping');
  return Object.freeze({ rule, parts: Object.freeze(p), canonical: [rule, ...enc].join(':') });
}

/** The canonical internal id. The only place an engine id string is built. */
export const identityId = (rule, parts) => identity(rule, parts).canonical;

// The shape of a canonical id: a rule code, then a colon. Nothing else in this codebase puts a colon after a short rule code, and the
// parts of a canonical id cannot contain a raw colon (they are escaped above), so this test decides "is this an engine id" without
// having to know which rules exist. It is deliberately generous: a false positive costs a generated label, a false negative prints the
// engine's key to a client.
const ENGINE_ID = /^[A-Z]{1,3}\d{1,3}:/;
/** True when a string is in the engine's own id grammar. Client surfaces never print one (see the note at the top of this file). */
export const isEngineId = (raw) => ENGINE_ID.test(String(raw ?? ''));
