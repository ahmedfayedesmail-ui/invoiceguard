// The line id: a stable name for one line of a document, so a link made today still resolves tomorrow.
//
// It is a digest over the line's meaning, not its position and not its formatting: the date as a day, the amount in minor
// units of its own currency, the currency code, and the reference and counterparty as written (trimmed, whitespace collapsed).
// Re-exporting the same document with another delimiter, another row order or another date format therefore gives the same id,
// which is what these systems do to files between one export and the next.
//
// Scope: the id is per line ACROSS documents, not per document. The case that decides it is the same invoice arriving twice:
// the product must call that a duplicate, and it can only do so if both copies carry the same id. The document a line came
// from is carried beside the id, never inside it, so one id with two documents is a duplicate and one id with one document is
// a single line. A line repeated twice inside one document is reported as a repeated line rather than merged silently.
import { sha256Bytes } from '../report/sha256.js'; // returns the digest as 64 hex characters

const norm = (v) => String(v ?? '').trim().replace(/\s+/g, ' ');

/** lineId({ day, amountMinor, currency, reference, counterparty }) -> hex digest. A line with no amount still has an id. */
export function lineId(v) {
  const parts = [
    norm(v?.day),
    v?.amountMinor == null ? '' : String(v.amountMinor),
    norm(v?.currency).toUpperCase(),
    norm(v?.reference),
    norm(v?.counterparty),
  ];
  return sha256Bytes(new TextEncoder().encode(parts.join('\u001f')));
}

/** A short form for showing beside a row, long enough not to collide in practice. */
export const shortLineId = (id) => String(id ?? '').slice(0, 12);
