import { pathToFileURL } from 'node:url';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const dflt = fileURLToPath(new URL('./adapter.builder.js', import.meta.url));
export async function A() {
  const p = process.env.INBOX_ADAPTER || dflt;
  if (!existsSync(p)) throw new Error('ADAPTER_MISSING: ' + p + ' (builder patch not applied yet)');
  const m = await import(pathToFileURL(p).href);
  return m.default ?? m;
}
export const T0 = '2026-03-01T10:00:00.000Z';
export const T1 = '2026-03-02T10:00:00.000Z';
export const T2 = '2026-03-03T10:00:00.000Z';
export async function seeded(a, specs, now = T0) {
  const inbox = await a.newInbox({ now });
  const rs = specs.map((s) => a.makeResult({ client: 'Client A', period: '2026-02', confirmed: true, currency: 'EUR', amount: '10.00', ...s }));
  await a.ingest(inbox, rs, { now });
  return { inbox, rs };
}
export const byKey = (items, key, client) => items.find((i) => i.key === key && (!client || i.client === client));
export async function rejects(fn) { try { await fn(); } catch { return true; } return false; }
export const FORBIDDEN_TEAM = /\b(team|assign(ed|ee|ment)?|multi-?staff|colleague|co-?worker|staff member|owner:|delegate)\b/i;
export const FORBIDDEN_URGENCY = /\b(overdue|past due|late|urgent|hurry|act now|asap|expires? in|days? left|countdown|running out|don'?t miss|immediately|critical|alert)\b|⚠|🔴|🚨/i;
export const VERDICT = /\b(fraud|guilty|wrongdoing|illegal|violation|non-?compliant|compliant|approved|passed|failed|safe|all clear|clean bill)\b/i;
