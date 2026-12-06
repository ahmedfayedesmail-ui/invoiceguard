// .ics reminder file (RFC 5545 subset), built locally. Pure: the caller supplies the clock (`at`). No network, no storage.
// One all-day event per verified claim-by date. Identity (UID) comes from client, period, finding key and date only, so a re-download updates the same reminder.
import { hashText } from './canon.js';
import { dayNumber, isHttps } from './claim-clock.js';

const ENC = new TextEncoder();
const CTRL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
/** TEXT value escaping. CR, LF and CRLF become the two characters \n; other control characters are dropped. */
export const icsEscape = (s) => String(s ?? '').replace(/\r\n|\r|\n/g, '\uE000').replace(CTRL, '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\uE000/g, '\\n');
/** Fold a content line to at most 75 octets per physical line, never inside a UTF-8 character. */
export function icsFold(line) {
  const out = []; let cur = '', bytes = 0, limit = 75;
  for (const ch of line) { const b = ENC.encode(ch).length; if (bytes + b > limit) { out.push(cur); cur = ' '; bytes = 1; limit = 75; } cur += ch; bytes += b; }
  out.push(cur); return out.join('\r\n');
}
export const reminderUid = (e) => hashText(['sfa-claim-by', e.clientId, e.periodId, e.findingKey, e.deadlineDay].join('\u001f')).slice(0, 32) + '@sfa.invalid';
const compact = (day) => day.replace(/-/g, '');
const stamp = (at) => { const d = new Date(at); if (typeof at !== 'string' || Number.isNaN(d.getTime())) throw new TypeError('ics: at must be an ISO timestamp supplied by the caller'); return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''); };

/** events: [{ clientId, clientLabel?, periodId, findingKey, sku?, deadlineDay, windowSource }]. -> { text, count, skipped:[{findingKey, reason}] } */
export function buildIcs({ events, at, alarmDaysBefore = 7 }) {
  const dtstamp = stamp(at);
  if (!Number.isInteger(alarmDaysBefore) || alarmDaysBefore < 0 || alarmDaysBefore > 365) throw new TypeError('ics: alarmDaysBefore must be a whole number of days from 0 to 365');
  const skipped = [], body = [];
  for (const e of events ?? []) {
    const n = dayNumber(e.deadlineDay); if (n === null) { skipped.push({ findingKey: e.findingKey, reason: 'no_deadline' }); continue; }
    if (!isHttps(e.windowSource)) { skipped.push({ findingKey: e.findingKey, reason: 'no_source' }); continue; }
    const next = new Date((n + 1) * 86400000).toISOString().slice(0, 10);
    const who = [e.clientId, e.clientLabel].filter(Boolean).join(' ');
    const L = ['BEGIN:VEVENT', 'UID:' + reminderUid(e), 'DTSTAMP:' + dtstamp, 'DTSTART;VALUE=DATE:' + compact(e.deadlineDay), 'DTEND;VALUE=DATE:' + compact(next), 'TRANSP:TRANSPARENT',
      'SUMMARY:' + icsEscape(`Claim-by date: ${who}${e.sku ? ', ' + e.sku : ''}`),
      'DESCRIPTION:' + icsEscape(`Reminder only. Period ${e.periodId}. The date is the supplied window (source: ${e.windowSource}) counted from the item's start date. Check the item in the office queue.`)];
    if (alarmDaysBefore > 0) L.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Claim-by date approaching', `TRIGGER:-P${alarmDaysBefore}D`, 'END:VALARM');
    L.push('END:VEVENT'); body.push(...L);
  }
  if (!body.length) return { text: '', count: 0, skipped };
  const all = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//InvoiceGuard Core//office reminders//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', ...body, 'END:VCALENDAR'];
  return { text: all.map(icsFold).join('\r\n') + '\r\n', count: body.filter((x) => x === 'BEGIN:VEVENT').length, skipped };
}
