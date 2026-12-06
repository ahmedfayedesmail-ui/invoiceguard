// Scanning helpers shared by the CR contract tests. Pure text work, no builder imports.
import { formatMinor, groupMinor } from '../../src/report/money.js';
import { BUCKETS, CURRENCIES, CURRENCY_SYMBOLS, PERIOD_LABEL } from './fixture.js';

/** A money amount as printed: grouped or ungrouped, 2-3 decimals, not glued to other digits. */
export const MONEY_RE = /(?<![\d,.:])\d{1,3}(?:,\d{3})*\.\d{2}(?![\d,])/g;

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Boundary-aware matcher for one exact figure string, so '97.55' does not match inside '1,297.55'. */
export function figureRe(figureText) {
  return new RegExp(`(?<![\\d,])${esc(figureText)}(?![\\d,])`);
}

/** Every rendering of a minor-unit figure a human-facing document might use. */
export function renderingsOf(minor, currency) {
  const out = new Set([formatMinor(minor, currency), groupMinor(minor, currency)]);
  return [...out].filter(Boolean);
}

/** Lines of `text` that contain a match of `re`. */
export function linesMatching(text, re) {
  return String(text).split(/\r?\n/).filter((l) => re.test(l));
}

/** Lines of `text` that carry at least one money amount. */
export function figureLines(text) {
  return String(text).split(/\r?\n/).filter((l) => (MONEY_RE.lastIndex = 0, MONEY_RE.test(l)));
}

/** Confidence-context words accepted next to a figure (contract: figure repeats its confidence). */
export const CONFIDENCE_RE = /claimable|you can ask amazon about|proven|calculated on the cited rows|needs a person( to decide)?|needs[ -]review|not claimed|estimate|held|no claim route|past the window|not counted|unproven|listing only|advisory|not a claim|confidence|arithmetic on/i;

/** True when the line repeats a currency context for one of the fixture currencies. */
export function hasCurrencyContext(line) {
  return CURRENCIES.some((c) => new RegExp(`\\b${c}\\b`).test(line) || (CURRENCY_SYMBOLS[c] && line.includes(CURRENCY_SYMBOLS[c])));
}

/** True when the line repeats the period. */
export function hasPeriodContext(line) {
  return line.includes(PERIOD_LABEL);
}

/**
 * Every forbidden summed figure: any sum of two or three distinct buckets within one currency
 * where at least two addends are non-zero. Values (minor units) with their currency and label.
 */
export function forbiddenSums() {
  const out = [];
  for (const [cur, b] of Object.entries(BUCKETS)) {
    const parts = [['claimable', b.claimable.minor], ['needs-review', b.needsReview.minor], ['estimate', b.estimate.minor]];
    const combos = [
      [0, 1], [0, 2], [1, 2], [0, 1, 2],
    ];
    for (const ix of combos) {
      const chosen = ix.map((i) => parts[i]);
      const nonZero = chosen.filter(([, v]) => v !== 0);
      if (nonZero.length < 2) continue; // a sum with one non-zero addend is indistinguishable from a single bucket
      const minor = chosen.reduce((a, [, v]) => a + v, 0);
      out.push({ currency: cur, minor, label: chosen.map(([n]) => n).join('+') });
    }
  }
  return out;
}

/** Every legitimate single-bucket figure (minor, currency, bucket name). */
export function bucketFigures() {
  const out = [];
  for (const [cur, b] of Object.entries(BUCKETS)) {
    for (const name of ['claimable', 'needsReview', 'estimate']) {
      if (b[name].minor || b[name].count) out.push({ currency: cur, minor: b[name].minor, bucket: name });
    }
  }
  return out;
}

/** Control and bidi characters that must never survive into the document. */
export const CONTROL_RE = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u200E\u200F\u061C\u202A-\u202E\u2066-\u2069]/;

/** Rough sentence split for wording tests. */
export function sentencesOf(text) {
  return String(text).split(/(?<=[.!?])\s+|\r?\n/).map((s) => s.trim()).filter(Boolean);
}
