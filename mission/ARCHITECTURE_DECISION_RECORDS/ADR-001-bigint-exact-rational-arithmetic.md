# ADR-001: BigInt Exact Rational Arithmetic & Ley 46/1998 Half-Up Rounding

- **Status:** Implemented (`PHASE_1_ACTIVE`); Legal Convention Lock `DEC-03` & `DEC-05` `BLOCKED_PENDING_LEGAL_DECISION`
- **Date:** `2026-12-09`
- **Module:** [src/entitlement/rational.js](file:///home/antigravity/ahmedfayedesmail-ui/invoiceguard/src/entitlement/rational.js)

## Context
Spanish statutory commercial late-payment interest spans semi-annual *BOE* rates (`10.15%`, `10.40%`), partial payments, and leap-year boundaries (`365` vs `366`). IEEE-754 binary floating-point arithmetic (`Number`) introduces representation drift at multi-million euro scale and creates penny-discrepancy ambiguities when rounding individual segments versus summing exact fractions per invoice.

## Decision
Represent every segment interest calculation strictly as an exact reduced `BigInt` fraction (`{ num, den }`):
$$\text{seg\_cents} = \frac{\text{principal\_cents} \times \text{rate\_micros} \times \text{days}}{1{,}000{,}000 \times \text{year\_basis}}$$
Sum exact rational fractions across all periods of an invoice first, apply `ROUND_HALF_UP` to the invoice total (*Ley 46/1998 Art. 11*, `roundHalfUpToBigInt`), emit both 6-decimal EUR audit verification string (`formatEur6dpFromCentsRational`) and reduced exact rational fraction (`formatRational`), and track `rounding_residual_cents` against per-segment display rounding. Reject ambiguous monetary strings such as `'1.234'` at intake (`REJ_AMBIGUOUS_DECIMAL_SEPARATOR`).

## Consequences
- Zero IEEE-754 precision loss up to arbitrary principals (verified on €12.5M `GT-053` and `.5` cent ties `GT-055`).
- Full mathematical auditability by third-party legal counsel.
- Requires `BigInt`-aware JSON serialization in dossier manifest export (`serializeBigIntJson`).
