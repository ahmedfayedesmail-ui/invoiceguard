// Spanish Ley 3/2004 Rule Pack loader & verified statutory rate registry.

import esPackJson from '../../rules/entitlement/ES-LEY-3-2004.json' with { type: 'json' };
import { addUtcDays, cmpIsoDate, parseIsoDateStrict, yearDayBasis } from './dates.js';

export const ES_RULE_PACK = esPackJson;

const REQUIRED_RATE_FIELDS = [
  'rate_id',
  'jurisdiction',
  'rate_type',
  'annual_percentage',
  'rate_scaled_micros',
  'effective_start_date',
  'effective_end_date',
  'publication_reference',
  'publication_date',
  'source_evidence',
  'verification_status',
  'rule_pack_version',
];

export function validateRulePack(pack = ES_RULE_PACK) {
  if (!pack || !Array.isArray(pack.statutory_rates) || pack.statutory_rates.length === 0) {
    return { ok: false, error: 'EMPTY_STATUTORY_RATES' };
  }
  const sorted = [...pack.statutory_rates].sort((a, b) =>
    cmpIsoDate(a.effective_start_date, b.effective_start_date)
  );
  for (let i = 0; i < sorted.length; i++) {
    const r = sorted[i];
    for (const f of REQUIRED_RATE_FIELDS) {
      if (r[f] === undefined || r[f] === null || r[f] === '') {
        return { ok: false, error: `MISSING_RATE_FIELD_${f}`, rate_id: r.rate_id };
      }
    }
    if (r.verification_status !== 'VERIFIED_PRIMARY_BOE') {
      return { ok: false, error: 'UNVERIFIED_RATE_RECORD', rate_id: r.rate_id };
    }
    const s = parseIsoDateStrict(r.effective_start_date);
    const e = parseIsoDateStrict(r.effective_end_date);
    if (!s.ok || !e.ok || cmpIsoDate(s.iso, e.iso) > 0) {
      return { ok: false, error: 'INVALID_RATE_PERIOD', rate_id: r.rate_id };
    }
    if (i > 0 && cmpIsoDate(sorted[i - 1].effective_end_date, r.effective_start_date) >= 0) {
      return { ok: false, error: 'OVERLAPPING_RATE_PERIOD', rate_id: r.rate_id };
    }
  }
  return { ok: true, count: sorted.length };
}

export function findStatutoryRateForDate(isoDate, pack = ES_RULE_PACK) {
  for (const r of pack.statutory_rates) {
    if (r.verification_status !== 'VERIFIED_PRIMARY_BOE') continue;
    if (cmpIsoDate(r.effective_start_date, isoDate) <= 0 && cmpIsoDate(isoDate, r.effective_end_date) <= 0) {
      return r;
    }
  }
  return null;
}

// Resolve contiguous statutory BOE rate & calendar-year intervals for [startIso, endIso] inclusive.
// Never infers future unpublished BOE rates (returns CALCULATION_BLOCKED on missing days).
export function resolveStatutoryIntervals(startIso, endIso, pack = ES_RULE_PACK) {
  if (cmpIsoDate(startIso, endIso) > 0) return { ok: true, intervals: [] };
  const intervals = [];
  let cursor = startIso;
  while (cmpIsoDate(cursor, endIso) <= 0) {
    const rate = findStatutoryRateForDate(cursor, pack);
    if (!rate) {
      return {
        ok: false,
        error: 'ERR_MISSING_OFFICIAL_STATUTORY_RATE_FOR_PERIOD',
        missingDate: cursor,
      };
    }
    const year = parseIsoDateStrict(cursor).year;
    const yearEnd = `${year}-12-31`;
    let segEnd = endIso;
    if (cmpIsoDate(rate.effective_end_date, segEnd) < 0) segEnd = rate.effective_end_date;
    if (cmpIsoDate(yearEnd, segEnd) < 0) segEnd = yearEnd;
    intervals.push({
      start_date: cursor,
      end_date: segEnd,
      year_basis: yearDayBasis(year),
      rate_record: rate,
    });
    if (cmpIsoDate(segEnd, endIso) === 0) break;
    cursor = addUtcDays(segEnd, 1);
  }
  return { ok: true, intervals };
}
