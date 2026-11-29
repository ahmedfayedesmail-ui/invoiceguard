// A value that came out of the seller's file never lands inside a sentence we build, unless it is a plain token (same rule and same pattern as src/report/text.js PLAIN_TOKEN).
// Anything else is shown by position ("value 2"), never by content.
export const PLAIN_TOKEN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,59}$/;
export const isPlain = (v) => typeof v === 'string' && PLAIN_TOKEN.test(v);
/** Print `v` if it is a plain token, otherwise "<noun> <n>" (n is 1-based, the position in the list being shown). */
export const shown = (v, n, noun = 'value') => (isPlain(v) ? v : `${noun} ${n}`);
/** Comma/semicolon list of at most `max` items, each plain or positional. */
export const shownList = (vs, noun = 'value', max = 8, sep = ', ') => (vs ?? []).slice(0, max).map((v, i) => shown(v, i + 1, noun)).join(sep);
