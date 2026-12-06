// ONE FORMATTER FOR A DURATION. The same quantity printed as "1.6 days" on one surface and "38 hours" on another is the
// same defect as two denominators: a reader cannot tell that the two numbers are the same number. No surface and no
// sentence formats milliseconds itself; they call this.
//
// The rule, settled with the owner:
//   zero is "0 min"
//   under an hour is whole minutes, "27 min"
//   under a day is hours and minutes, "6h 24m", and the minutes are dropped when they are zero, "6h"
//   a day or more is days to one decimal up to ten days, "1.6 days", and whole days above that, "12 days"
// A duration under a minute but above zero reads "1 min": rounding it to "0 min" would say nothing happened.

const DAY = 86400000, HOUR = 3600000, MIN = 60000;

export function formatDuration(ms) {
  if (ms == null || !Number.isFinite(ms)) return '\u2014';
  if (ms <= 0) return '0 min';
  if (ms < HOUR) { const m = Math.round(ms / MIN); return (m >= 60 ? '1h' : Math.max(1, m) + ' min'); }
  if (ms < DAY) {
    let h = Math.floor(ms / HOUR);
    let m = Math.round((ms - h * HOUR) / MIN);
    if (m === 60) { h += 1; m = 0; }
    return m ? h + 'h ' + m + 'm' : h + 'h';
  }
  const days = ms / DAY;
  if (days < 10) {
    const one = Math.round(days * 10) / 10;
    if (Number.isInteger(one)) return one + (one === 1 ? ' day' : ' days');
    return one + ' days';
  }
  const whole = Math.round(days);
  return whole + (whole === 1 ? ' day' : ' days');
}
