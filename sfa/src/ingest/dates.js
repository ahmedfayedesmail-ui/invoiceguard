// Date parsing. Amazon publishes no date format for settlement files. Formats handled are the documented-by-third-party ones
// (US ISO "2024-10-25 14:28:39 UTC", EU dotted "25.10.2024 14:28:39 UTC", docs/research/amazon-report-formats.md 2.4) plus ISO with T/offset.
// Anything else is BAD (counted), a day/month pair that cannot be told apart is AMBIGUOUS (counted). Nothing is guessed.
const TZ = '(?:\\s?(?:UTC|GMT|Z)|[+-]\\d{2}:?\\d{2})?';
const TIME = '(?:[T ](\\d{1,2}):(\\d{2})(?::(\\d{2}))?(?:\\.\\d+)?)?';
const RE_ISO = new RegExp('^(\\d{4})-(\\d{2})-(\\d{2})' + TIME + TZ + '$', 'i');
const RE_DOT = new RegExp('^(\\d{1,2})\\.(\\d{1,2})\\.(\\d{4})' + TIME.replace('[T ]', ' ') + TZ + '$', 'i');
const RE_SLASH = new RegExp('^(\\d{1,2})/(\\d{1,2})/(\\d{4})' + TIME.replace('[T ]', ' ') + TZ + '$', 'i');

/** -> { day:'YYYY-MM-DD'|null, t:number|null (ms, UTC), ambiguous:bool, bad?:true, hasTime:bool, tz:'utc'|'offset'|'none' } . An offset other than +00:00 is applied, so t is always UTC. */
export function parseDate(raw) {
  const s = String(raw ?? '').trim(); if (!s) return { day: null, t: null, ambiguous: false, hasTime: false, tz: 'none' };
  let m, y, mo, d, hh = 0, mi = 0, ss = 0, hasTime = false, amb = false;
  const tzm = s.match(/(?:\s?(UTC|GMT|Z)|([+-])(\d{2}):?(\d{2}))$/i);
  let offMin = 0, tz = 'none'; if (tzm) { if (tzm[1]) tz = 'utc'; else { tz = 'offset'; offMin = (tzm[2] === '-' ? -1 : 1) * (Number(tzm[3]) * 60 + Number(tzm[4])); } }
  const bad = () => ({ day: null, t: null, ambiguous: false, bad: true, hasTime: false, tz });
  if ((m = s.match(RE_ISO))) { [y, mo, d] = [+m[1], +m[2], +m[3]]; hasTime = m[4] != null; hh = +(m[4] || 0); mi = +(m[5] || 0); ss = +(m[6] || 0); }
  else if ((m = s.match(RE_DOT))) { [d, mo, y] = [+m[1], +m[2], +m[3]]; hasTime = m[4] != null; hh = +(m[4] || 0); mi = +(m[5] || 0); ss = +(m[6] || 0); }
  else if ((m = s.match(RE_SLASH))) {
    const a = +m[1], b = +m[2]; y = +m[3]; hasTime = m[4] != null; hh = +(m[4] || 0); mi = +(m[5] || 0); ss = +(m[6] || 0);
    if (a > 12) { d = a; mo = b; } else if (b > 12) { mo = a; d = b; } else if (a === b) { d = a; mo = b; } else return { day: null, t: null, ambiguous: true, hasTime, tz };
  } else return bad();
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || hh > 23 || mi > 59 || ss > 59) return bad();
  if (y < 2000 || y > 2100) return bad(); // absurd years are unreadable, not dates
  const t0 = Date.UTC(y, mo - 1, d, hh, mi, ss); const dt = new Date(t0);
  if (dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return bad();
  const t = t0 - offMin * 60000; // to UTC
  return { day: new Date(t).toISOString().slice(0, 10), t, ambiguous: amb, hasTime, tz };
}

/**
 * Pick the posting moment of a row. posted-date-time is preferred. If it is present but unreadable, posted-date is used as a DAY and the row says so:
 * { day, t, precision:'time'|'day'|'none', problem:null|'datetime_unreadable_day_used'|'datetime_unreadable'|'date_unreadable'|'ambiguous' }.
 * The caller COUNTS every non-null problem. A row never silently drops to day precision.
 */
export function pickPosted(dateTimeRaw, dateRaw) {
  const dt = String(dateTimeRaw ?? '').trim(), d = String(dateRaw ?? '').trim();
  const a = parseDate(dt);
  if (dt && a.day) return { day: a.day, t: a.t, precision: a.hasTime ? 'time' : 'day', problem: null };
  if (dt && a.ambiguous) return { day: null, t: null, precision: 'none', problem: 'ambiguous' };
  const b = parseDate(d);
  if (dt && !a.day) { // posted-date-time present but unreadable
    if (b.day) return { day: b.day, t: b.t, precision: 'day', problem: 'datetime_unreadable_day_used' };
    return { day: null, t: null, precision: 'none', problem: 'datetime_unreadable' };
  }
  if (b.day) return { day: b.day, t: b.t, precision: b.hasTime ? 'time' : 'day', problem: null };
  if (b.ambiguous) return { day: null, t: null, precision: 'none', problem: 'ambiguous' };
  if (d) return { day: null, t: null, precision: 'none', problem: 'date_unreadable' };
  return { day: null, t: null, precision: 'none', problem: null }; // both empty: nothing to count
}
