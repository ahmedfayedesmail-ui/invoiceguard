// Referral-category statement for D5 (R: seller-facing-strings.json, referralCategory*). The wording is R's, read from
// SELLER_STRINGS and never retyped. The status is read from the engine's finding.referralCategoryStatus and never
// derived. Reachable today: 'not_determinable' (the engine has no category map). The other statuses are
// specified and render here if they ever arrive. Any status this code does not know renders the default
// "could not check", never a computed fee. The Fee Preview's own category value is shown verbatim, escaped, and never
// matched by similarity.
import { SELLER_STRINGS } from './eu-data.js';
import { dataText, plainLabel } from './text.js';

export const REFERRAL_DEFAULT = 'We could not check this referral fee.';
const en = (k) => SELLER_STRINGS?.[k]?.en;

export function referralStatement(finding, market) {
  if (finding?.rule !== 'D5') return null;
  const st = finding.referralCategoryStatus;
  const store = String(market ?? finding.marketplace ?? '').toUpperCase();
  if (st === 'not_determinable' || st === 'no_fee_preview' || st === 'no_category_column') return en('referralCategoryUnknown') ?? REFERRAL_DEFAULT;
  if (st === 'store_not_read') return store && en('referralCategoryStoreNotRead') ? en('referralCategoryStoreNotRead').replace('{store}', dataText(store, 20)) : REFERRAL_DEFAULT;
  if (st === 'not_matched' && typeof finding.referralCategory === 'string' && finding.referralCategory.trim() !== '' && en('referralCategoryNotMatched')) return en('referralCategoryNotMatched').replace('{category}', plainLabel(finding.referralCategory) ?? '[a category name that is not shown here, see your Fee Preview file]');
  return REFERRAL_DEFAULT;
}
