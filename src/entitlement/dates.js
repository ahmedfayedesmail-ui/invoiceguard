// Strict UTC YYYY-MM-DD calendar-day utilities (zero local timezone / DST drift).

const MS_PER_DAY = 86400000;

export function isLeapYear(year) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year, month) {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  if (month === 4 || month === 6 || month === 9 || month === 11) return 30;
  return 31;
}

export function yearDayBasis(year) {
  return isLeapYear(year) ? 366 : 365;
}

export function parseIsoDateStrict(iso) {
  if (typeof iso !== 'string') return { ok: false, error: 'REJ_INVALID_CALENDAR_DATE' };
  const s = iso.trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return { ok: false, error: 'REJ_INVALID_CALENDAR_DATE', raw: iso };
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
    return { ok: false, error: 'REJ_INVALID_CALENDAR_DATE', raw: iso };
  }
  const epochDays = Math.floor(Date.UTC(year, month - 1, day) / MS_PER_DAY);
  return { ok: true, iso: s, year, month, day, epochDays };
}

export function formatEpochDaysUtc(epochDays) {
  const d = new Date(epochDays * MS_PER_DAY);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addUtcDays(iso, deltaDays) {
  const p = parseIsoDateStrict(iso);
  if (!p.ok) throw new RangeError(`Invalid ISO date: ${iso}`);
  return formatEpochDaysUtc(p.epochDays + deltaDays);
}

export function diffUtcDays(startIso, endIso) {
  const s = parseIsoDateStrict(startIso);
  const e = parseIsoDateStrict(endIso);
  if (!s.ok || !e.ok) throw new RangeError(`Invalid ISO date diff: ${startIso} .. ${endIso}`);
  return e.epochDays - s.epochDays;
}

export function cmpIsoDate(a, b) {
  const d = diffUtcDays(b, a);
  return d < 0 ? -1 : d > 0 ? 1 : 0;
}

export function minIsoDate(a, b) {
  return cmpIsoDate(a, b) <= 0 ? a : b;
}

export function maxIsoDate(a, b) {
  return cmpIsoDate(a, b) >= 0 ? a : b;
}
