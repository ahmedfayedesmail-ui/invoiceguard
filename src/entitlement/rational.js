// Exact BigInt rational arithmetic for InvoiceGuard Phase 1 (zero binary float math).

export function absBigInt(v) {
  return v < 0n ? -v : v;
}

export function gcdBigInt(a, b) {
  let x = absBigInt(a);
  let y = absBigInt(b);
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x === 0n ? 1n : x;
}

export function makeRational(num, den = 1n) {
  const n = BigInt(num);
  const d = BigInt(den);
  if (d === 0n) throw new RangeError('Division by zero in rational');
  if (n === 0n) return { num: 0n, den: 1n };
  const sign = d < 0n ? -1n : 1n;
  const sn = n * sign;
  const sd = d * sign;
  const g = gcdBigInt(sn, sd);
  return { num: sn / g, den: sd / g };
}

export const ZERO_RATIONAL = { num: 0n, den: 1n };

export function addRational(a, b) {
  return makeRational(a.num * b.den + b.num * a.den, a.den * b.den);
}

export function subRational(a, b) {
  return makeRational(a.num * b.den - b.num * a.den, a.den * b.den);
}

export function mulRational(a, b) {
  return makeRational(a.num * b.num, a.den * b.den);
}

export function cmpRational(a, b) {
  const diff = a.num * b.den - b.num * a.den;
  return diff < 0n ? -1 : diff > 0n ? 1 : 0;
}

export function formatRational(r) {
  if (r.num === 0n) return '0';
  return r.den === 1n ? String(r.num) : `${r.num}/${r.den}`;
}

// Ley 46/1998 Art. 11 EUR ROUND_HALF_UP for non-negative values (and symmetric away from zero if negative).
export function roundHalfUpToBigInt(r) {
  if (r.num === 0n) return 0n;
  if (r.num < 0n) {
    return -roundHalfUpToBigInt({ num: -r.num, den: r.den });
  }
  return (2n * r.num + r.den) / (2n * r.den);
}

// Convert exact rational EUR cents to 6-decimal EUR audit string (e.g. "21.028932").
export function formatEur6dpFromCentsRational(r) {
  if (r.num < 0n) {
    return '-' + formatEur6dpFromCentsRational({ num: -r.num, den: r.den });
  }
  // r represents EUR cents; EUR = (r.num / (r.den * 100)); 1e6 micro-EUR = (r.num * 10000) / r.den
  const microEur = roundHalfUpToBigInt(makeRational(r.num * 10000n, r.den));
  const whole = microEur / 1000000n;
  const frac = (microEur % 1000000n).toString().padStart(6, '0');
  return `${whole}.${frac}`;
}

export function formatCentsToEur(cents) {
  const c = BigInt(cents);
  const neg = c < 0n;
  const absC = neg ? -c : c;
  const whole = absC / 100n;
  const dec = (absC % 100n).toString().padStart(2, '0');
  return `${neg ? '-' : ''}${whole}.${dec}`;
}

// Convert percentage string like "10.40" or "5.5" to scaled micros (10.40% -> 104000n; 100% -> 1000000n).
export function parseRatePctToMicros(raw) {
  if (raw === null || raw === undefined) return { ok: false, error: 'MISSING_RATE' };
  const s = String(raw).trim();
  const m = /^(\d+)(?:\.(\d{1,4}))?$/.exec(s);
  if (!m) return { ok: false, error: 'INVALID_RATE_FORMAT', raw: s };
  const whole = BigInt(m[1]);
  const frac = (m[2] || '').padEnd(4, '0');
  return { ok: true, micros: whole * 10000n + BigInt(frac), normalized: `${whole}.${(m[2] || '').padEnd(2, '0').slice(0, Math.max(2, (m[2] || '').length))}` };
}

// Strict monetary string parser: refuses ambiguous '1.234' (3 decimal dot) unless explicit thousands profile confirms it.
export function parseStrictMonetaryToCents(raw, decimalProfile = 'STRICT_ISO_DOT') {
  if (typeof raw === 'bigint') {
    return { ok: true, cents: raw };
  }
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || !Number.isInteger(raw)) {
      return { ok: false, error: 'NON_INTEGER_JS_NUMBER_FORBIDDEN' };
    }
    return { ok: true, cents: BigInt(raw) };
  }
  if (raw === null || raw === undefined) {
    return { ok: false, error: 'MISSING_AMOUNT' };
  }
  const trimmed = String(raw).trim().replace(/\s+/g, '').replace(/€|EUR$/i, '').replace(/^€/, '');
  if (!trimmed) return { ok: false, error: 'EMPTY_AMOUNT' };

  if (decimalProfile === 'STRICT_SPANISH_COMMA') {
    // Must either have no dots/commas (integer EUR), comma decimal with 1-2 digits, or valid d.ddd,dd
    if (/^-?\d+$/.test(trimmed)) return { ok: true, cents: BigInt(trimmed) * 100n };
    if (/^-?\d{1,3}(?:\.\d{3})*,\d{1,2}$/.test(trimmed) || /^-?\d+,\d{1,2}$/.test(trimmed)) {
      const neg = trimmed.startsWith('-');
      const unsigned = (neg ? trimmed.slice(1) : trimmed).replace(/\./g, '');
      const [w, f = ''] = unsigned.split(',');
      const cents = BigInt(w) * 100n + BigInt(f.padEnd(2, '0'));
      return { ok: true, cents: neg ? -cents : cents };
    }
    return { ok: false, error: 'REJ_AMBIGUOUS_DECIMAL_SEPARATOR', raw: trimmed };
  }

  // STRICT_ISO_DOT (default): refuses '1.234' (3 digits after single dot) and mixed separators without ES profile
  if (/^-?\d+$/.test(trimmed)) {
    return { ok: true, cents: BigInt(trimmed) * 100n };
  }
  const isoDot = /^(-?)(\d+)\.(\d{1,2})$/.exec(trimmed);
  if (isoDot) {
    const cents = BigInt(isoDot[2]) * 100n + BigInt(isoDot[3].padEnd(2, '0'));
    return { ok: true, cents: isoDot[1] ? -cents : cents };
  }
  return { ok: false, error: 'REJ_AMBIGUOUS_DECIMAL_SEPARATOR', raw: trimmed };
}

export function computeSegmentExactCentsRational({ principalCents, rateScaledMicros, days, yearBasis }) {
  // I = P * r * d / Y, where rateScaledMicros = 10000 * pct = 1000000 * r
  return makeRational(
    BigInt(principalCents) * BigInt(rateScaledMicros) * BigInt(days),
    1000000n * BigInt(yearBasis)
  );
}
