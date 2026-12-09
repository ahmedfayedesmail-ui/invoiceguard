import EN_MESSAGES from './en.js';
import ES_MESSAGES from './es.js';
import AR_MESSAGES from './ar.js';
import {
  listMissingWorkbenchKeys,
  mergeRecoveryWorkbenchKeys,
  RECOVERY_WORKBENCH_MESSAGES,
} from './recovery-workbench-keys.js';
import {
  GESTORIA_PORTFOLIO_MESSAGES,
  listMissingGestoriaPortfolioKeys,
  mergeGestoriaPortfolioKeys,
} from './gestoria-portfolio-keys.js';

const WITH_RECOVERY_WORKBENCH = mergeRecoveryWorkbenchKeys({
  en: EN_MESSAGES,
  es: ES_MESSAGES,
  ar: AR_MESSAGES,
});

export const MESSAGES = mergeGestoriaPortfolioKeys(
  WITH_RECOVERY_WORKBENCH,
);

export const FINANCIAL_RECOVERY_LOCALES = Object.freeze(['en', 'es', 'ar']);

export function normalizeFinancialRecoveryLocale(locale) {
  const raw = String(locale || 'en').trim().toLowerCase();
  const base = raw.split(/[-_]/)[0];
  return FINANCIAL_RECOVERY_LOCALES.includes(base) ? base : 'en';
}

export function isRtlFinancialRecoveryLocale(locale) {
  return normalizeFinancialRecoveryLocale(locale) === 'ar';
}

export function createFinancialRecoveryTranslator(locale = 'en') {
  const normalized = normalizeFinancialRecoveryLocale(locale);
  const bundle = MESSAGES[normalized] || MESSAGES.en || {};
  const fallback = MESSAGES.en || {};

  return function translate(key, variables = {}) {
    const template =
      bundle[key] ??
      fallback[key] ??
      String(key ?? '');
    return String(template).replace(/\{([^}]+)\}/g, (_, token) =>
      Object.prototype.hasOwnProperty.call(variables, token)
        ? String(variables[token])
        : `{${token}}`,
    );
  };
}

export {
  GESTORIA_PORTFOLIO_MESSAGES,
  listMissingGestoriaPortfolioKeys,
  listMissingWorkbenchKeys,
  mergeGestoriaPortfolioKeys,
  mergeRecoveryWorkbenchKeys,
  RECOVERY_WORKBENCH_MESSAGES,
};
