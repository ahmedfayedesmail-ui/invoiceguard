// Which rate table applies to one row: chosen per row from its own posted day and its own marketplace, never once for the whole run.
// A table applies only when validatePack accepts it for that day and store. No table is a held row (code PACK_NONE). Two tables of the same
// feeType that both apply is a conflict (code PACK_CONFLICT) and nothing is chosen: the engine does not pick between them.
import { validatePack } from '../rulepack.js';
import { plainToken } from './shared.js';

export const PACK_SELECT_CODES = Object.freeze({ PACK_NONE: 'PACK_NONE', PACK_CONFLICT: 'PACK_CONFLICT', PACK_NO_DAY: 'PACK_NO_DAY', PACK_NO_STORE: 'PACK_NO_STORE' });

export function selectPack(packs, row) {
  const day = row?.day, store = String(row?.marketplace ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(day ?? ''))) return { ok: false, code: PACK_SELECT_CODES.PACK_NO_DAY };
  if (!store) return { ok: false, code: PACK_SELECT_CODES.PACK_NO_STORE };
  const hits = [];
  for (const p of Array.isArray(packs) ? packs : []) { const v = validatePack(p, day, [store]); if (v.ok) hits.push(v.pack); }
  if (!hits.length) return { ok: false, code: PACK_SELECT_CODES.PACK_NONE };
  const byType = new Map(); for (const h of hits) { const k = String(h.feeType ?? ''); byType.set(k, [...(byType.get(k) ?? []), h]); }
  const clash = [...byType.values()].find((a) => a.length > 1);
  if (clash) return { ok: false, code: PACK_SELECT_CODES.PACK_CONFLICT, ids: clash.map((h, i) => plainToken(h.id, `fee table ${i + 1}`)) };
  return { ok: true, pack: hits[0], others: hits.slice(1).map((h) => h.id) };
}
