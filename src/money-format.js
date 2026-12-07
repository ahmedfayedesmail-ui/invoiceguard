// One money formatter for the whole product.
// - The currency's own scale decides the printed decimals: EUR 2, KWD/BHD/OMR/JOD/TND 3, JPY 0.
// - VAT rates are stored as percentages everywhere (21, 10, 4, 0), so the printed rate is the stored
//   rate and the two upload paths cannot disagree about scale.
// - The unit price column carries as many decimals as it takes for qty x unit to round back to the
//   printed base. The base never moves to meet the unit.
export const CURRENCY_EXPONENT = Object.freeze({ JPY: 0, KRW: 0, ISK: 0, CLP: 0, VND: 0, KWD: 3, BHD: 3, OMR: 3, JOD: 3, TND: 3, LYD: 3, IQD: 3 });
const code = (currency) => String(currency ?? 'EUR').trim().toUpperCase() || 'EUR';
export const exponentOf = (currency) => CURRENCY_EXPONENT[code(currency)] ?? 2;
const symbol = (currency) => (code(currency) === 'EUR' ? '€' : code(currency));

// Decimal round, half away from zero, with the exponent shifted through the string so a value like
// 2000.005 does not drift by a fil.
export function roundDec(n, d) {
  const x = Number(n); if (!Number.isFinite(x)) return x;
  const sign = x < 0 ? -1 : 1, a = Math.abs(x), r = Number(`${Math.round(Number(`${a}e${d}`))}e-${d}`);
  return sign * r;
}

// The historical two-decimal rounder, kept exactly for two-decimal currencies so nothing that is
// correct today moves by a cent. Other currencies round at their own scale.
export const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
export const roundMoney = (n, currency = 'EUR') => { const e = exponentOf(currency); return e === 2 ? r2(Number(n)) : roundDec(Number(n), e); };

export const moneyText = (n, currency = 'EUR') => {
  const e = exponentOf(currency), v = roundMoney(n, currency);
  if (!Number.isFinite(v)) return `— ${symbol(currency)}`;
  return `${v.toLocaleString('es-ES', { minimumFractionDigits: e, maximumFractionDigits: e })} ${symbol(currency)}`;
};

// The stored VAT scale is the FRACTION (0.21), the scale src/invoice.js's edit path already enforces and
// Amazon's own report already carries. The page prints the percent. One written rule reads the value, so
// no consumer has to guess:
//   value > 1    already a percent (a record the old percent bug wrote holds 21)
//   value <= 1   a fraction, multiplied by 100 (exactly 1.0 therefore means 100%, and is refused below)
// A percent outside 0-30 is not a rate this product accepts anywhere - manual.js already holds anything
// above 30 at upload - so it is refused rather than drawn onto a document as if it were a rate.
export const MAX_RATE_PERCENT = 30;
export const rateText = (v) => {
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error(`VAT rate is not a number: ${String(v)}`);
  const p = roundDec(Math.abs(n) > 1 ? n : n * 100, 4);
  if (!(Math.abs(p) <= MAX_RATE_PERCENT)) throw new Error(`VAT rate is outside the 0-${MAX_RATE_PERCENT}% range this product accepts: ${p}`);
  return `${p}%`;
};

export function unitText(base, qty, currency = 'EUR') {
  const e = exponentOf(currency), b = roundMoney(base, currency), q = Number(qty);
  if (!Number.isFinite(q) || q <= 0) return moneyText(b, currency);
  const exact = b / q;
  for (let d = e; d <= e + 8; d++) {
    const u = roundDec(exact, d);
    if (roundMoney(u * q, currency) === b) return `${u.toLocaleString('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d })} ${symbol(currency)}`;
  }
  return `${exact.toLocaleString('es-ES', { maximumFractionDigits: 8 })} ${symbol(currency)}`;
}
