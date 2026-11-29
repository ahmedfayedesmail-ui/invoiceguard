// derive/pack: validate the seller's rule pack against the files. Feeds D3 and D9.
import { validatePack } from '../../rulepack.js';

export function derivePack(c) {
  const { input, health, all, files, curs, mkts } = c;
  let packV = null; const tierCross = [];
  if (input.rulePack != null && input.rulePack !== '') { const asOfDay = input.asOf || all.map((x) => x.day).filter(Boolean).sort().pop(); packV = validatePack(input.rulePack, asOfDay, mkts); if (packV.ok && packV.pack.currency && curs.length && !curs.includes(packV.pack.currency)) packV = { ok: false, reason: 'The rule pack is in a different currency than the settlement files. Tier fees are not compared across currencies. It is held.' }; if (!packV.ok) health.rulesNotRun.push({ rules: ['D9'], whatWouldUnlockIt: 'Correct the rule pack as described and load it again, or load a pack that covers the period of these files.', reason: packV.reason }); }
  else health.rulesNotRun.push({ rules: ['D9'], whatWouldUnlockIt: 'Load a dated, sourced size-tier table for this marketplace.', reason: 'No dated, sourced size-tier table was loaded. No tier table is built in because none has been verified, so a tier change is not checked.' });
  return { packV, tierCross };
}
