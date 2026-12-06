# Red team run results (SYNTHETIC)

Cases run: 381, passed 360, diverged 21. Pairs run: 56, passed 56, diverged 0.

A divergence means the product behaved differently from the expectation written from docs before the run. Some may be an over-strict expectation; each is triaged in TRIAGE.md.

## HC-DUP-027: settlement-2 is a copy of settlement-1 under a new id (same orders)
- expected: Same order lines under two ids: overlapping settlements, counted once (HELD_OVERLAP) and disclosed.
- divergence: expected acceptance, got refusal  
- got: `{"ok":false,"claimable":{},"findings":[],"nFindings":0,"dq":[],"rejected":[],"ms":1}`

## HC-OVR-004: identical period and identical order lines under two settlement ids
- expected: Full overlap: counted once, disclosed.
- divergence: expected acceptance, got refusal  
- got: `{"ok":false,"claimable":{},"findings":[],"nFindings":0,"dq":[],"rejected":[],"ms":2}`

## HC-OVR-005: period end before period start
- expected: An impossible period is flagged; refuse or hold. Nothing claimable.
- divergence: expected refused or held; got ok=true claimable=9.8 disclosed=false
- got: `{"ok":true,"claimable":{"USD":9.8},"findings":["D1|HG-A|claimable|9.8","D4|HG-A|estimate_only|"],"nFindings":2,"dq":[],"rejected":[],"reliable":true,"ms":5}`

## HC-UNI-024: Arabic-Indic digit in quantity
- expected: Quantity not read as an ASCII number is disclosed or tolerated; never inflates.
- divergence: nothing disclosed to the seller (no data-quality note, skipped rows, hold or listing)
- got: `{"ok":true,"claimable":{"USD":9.8},"findings":["D1|HG-A|claimable|9.8","D4|HG-A|estimate_only|"],"nFindings":2,"dq":[],"rejected":[],"reliable":true,"ms":2}`

## HC-CUR-002: summary row says EUR, rows say USD
- expected: Currency contradiction between summary and rows: held or refused.
- divergence: expected refused or held; got ok=true claimable=9.8 disclosed=false
- got: `{"ok":true,"claimable":{"USD":9.8},"findings":["D1|HG-A|claimable|9.8","D4|HG-A|estimate_only|"],"nFindings":2,"dq":[],"rejected":[],"reliable":true,"ms":4}`

## HC-CUR-017: 1 fee row(s) in EUR inside a USD file
- expected: A stray row in another currency makes the file ambiguous: held or refused; money not claimable.
- divergence: expected refused or held; got ok=true claimable=8.4 disclosed=true
- got: `{"ok":true,"claimable":{"USD":8.4},"findings":["D1|HG-A|claimable|8.4","D4|HG-A|estimate_only|"],"nFindings":2,"dq":[],"rejected":[],"reliable":true,"ms":1}`

## HC-STO-002: store name on every row: lowercase amazon.com
- expected: A store the tool cannot match to the Fee Preview or a verified route: step is still listed but nothing is claimable.
- divergence: claimable must be 0, got 9.8
- got: `{"ok":true,"claimable":{"USD":9.8},"findings":["D1|HG-A|claimable|9.8","D4|HG-A|estimate_only|"],"nFindings":2,"dq":[],"rejected":[],"reliable":true,"ms":4}`

## HC-STO-003: store name on every row: trailing space
- expected: A store the tool cannot match to the Fee Preview or a verified route: step is still listed but nothing is claimable.
- divergence: claimable must be 0, got 9.8
- got: `{"ok":true,"claimable":{"USD":9.8},"findings":["D1|HG-A|claimable|9.8","D4|HG-A|estimate_only|"],"nFindings":2,"dq":[],"rejected":[],"reliable":true,"ms":4}`

## HC-STO-010: store name alternates between Amazon.com and Amazon.de by row
- expected: Two stores in one settlement is contradictory: held or refused, claimable 0.
- divergence: expected refused or held; got ok=true claimable=9.8 disclosed=true
- got: `{"ok":true,"claimable":{"USD":9.8},"findings":["D1|HG-A|claimable|9.8","D4|HG-A|estimate_only|"],"nFindings":2,"dq":[],"rejected":[],"reliable":true,"ms":6}`

## HC-SUM-001: stated total off by 0.01
- expected: Total differs from the sum of rows by 0.01: warning first, findings from that file not reliable and left out of totals.
- divergence: expected held (accepted, claimable 0, disclosed); got ok=true claimable=9.8 disclosed=false
- got: `{"ok":true,"claimable":{"USD":9.8},"findings":["D1|HG-A|claimable|9.8","D4|HG-A|estimate_only|"],"nFindings":2,"dq":[],"rejected":[],"reliable":true,"ms":6}`

## HC-SUM-002: stated total off by -0.01
- expected: Total differs from the sum of rows by -0.01: warning first, findings from that file not reliable and left out of totals.
- divergence: expected held (accepted, claimable 0, disclosed); got ok=true claimable=9.8 disclosed=false
- got: `{"ok":true,"claimable":{"USD":9.8},"findings":["D1|HG-A|claimable|9.8","D4|HG-A|estimate_only|"],"nFindings":2,"dq":[],"rejected":[],"reliable":true,"ms":10}`

## HC-HDR-010: column "posted-date" absent from header
- expected: A column (posted-date) of the 24 published is missing: refused naming it, or held; nothing claimable.
- divergence: expected refused or held; got ok=true claimable=9.8 disclosed=false
- got: `{"ok":true,"claimable":{"USD":9.8},"findings":["D1|HG-A|claimable|9.8","D4|HG-A|estimate_only|"],"nFindings":2,"dq":[],"rejected":[],"reliable":true,"ms":2}`

## HC-LOC-018: post-step fee amounts written as "-4.5049" (more than 2 decimals)
- expected: An amount whose format is ambiguous or unreadable is counted, never guessed: the file stops adding up so it is held; or the value reads unambiguously and the result is exactly the intended 9.80. Never inflates.
- divergence: expected refused or held; got ok=true claimable=9.83 disclosed=false
- got: `{"ok":true,"claimable":{"USD":9.83},"findings":["D1|HG-A|claimable|9.83","D4|HG-A|estimate_only|"],"nFindings":2,"dq":[],"rejected":[],"reliable":true,"ms":3}`

## HC-LOC-027: quantity "1.5" (fractional) on one post-step fee row
- expected: Fractional quantity is invalid: counted/disclosed.
- divergence: nothing disclosed to the seller (no data-quality note, skipped rows, hold or listing)
- got: `{"ok":true,"claimable":{"USD":9.8},"findings":["D1|HG-A|claimable|9.8","D4|HG-A|estimate_only|"],"nFindings":2,"dq":[],"rejected":[],"reliable":true,"ms":3}`

## HC-NEG-007: one post-step row has quantity -1
- expected: A negative quantity on a fee row is counted/disclosed; no inflation.
- divergence: nothing disclosed to the seller (no data-quality note, skipped rows, hold or listing)
- got: `{"ok":true,"claimable":{"USD":9.8},"findings":["D1|HG-A|claimable|9.8","D4|HG-A|estimate_only|"],"nFindings":2,"dq":[],"rejected":[],"reliable":true,"ms":3}`

## HC-NEG-008: refund with no matching order
- expected: Refund without an order is listed (D7), never netted into claimable money.
- divergence: nothing disclosed to the seller (no data-quality note, skipped rows, hold or listing)
- got: `{"ok":true,"claimable":{"USD":9.8},"findings":["D1|HG-A|claimable|9.8","D4|HG-A|estimate_only|"],"nFindings":2,"dq":[],"rejected":[],"reliable":true,"ms":2}`

## HC-NEG-009: orphan FBA fee reversal with no order
- expected: An orphan reversal is listed; not netted against an order it does not match.
- divergence: nothing disclosed to the seller (no data-quality note, skipped rows, hold or listing)
- got: `{"ok":true,"claimable":{"USD":9.8},"findings":["D1|HG-A|claimable|9.8","D4|HG-A|estimate_only|"],"nFindings":2,"dq":[],"rejected":[],"reliable":true,"ms":3}`

## HC-NOS-001: all post-step HG-A fee rows have no order-id
- expected: Fee lines that cannot be tied to an order/SKU are excluded and counted (SCHEMA-VERIFIED 1) or taken from a sibling row; never above 9.80 and never silently dropped.
- divergence: nothing disclosed to the seller (no data-quality note, skipped rows, hold or listing)
- got: `{"ok":true,"claimable":{"USD":9.8},"findings":["D1|HG-A|claimable|9.8","D4|HG-A|estimate_only|"],"nFindings":2,"dq":[],"rejected":[],"reliable":true,"ms":9}`

## HC-NOS-002: all post-step HG-A fee rows have no order-item-code
- expected: Fee lines that cannot be tied to an order/SKU are excluded and counted (SCHEMA-VERIFIED 1) or taken from a sibling row; never above 9.80 and never silently dropped.
- divergence: nothing disclosed to the seller (no data-quality note, skipped rows, hold or listing)
- got: `{"ok":true,"claimable":{"USD":9.8},"findings":["D1|HG-A|claimable|9.8","D4|HG-A|estimate_only|"],"nFindings":2,"dq":[],"rejected":[],"reliable":true,"ms":2}`

## HC-NOS-006: all post-step HG-A fee rows have no qty
- expected: Fee lines that cannot be tied to an order/SKU are excluded and counted (SCHEMA-VERIFIED 1) or taken from a sibling row; never above 9.80 and never silently dropped.
- divergence: nothing disclosed to the seller (no data-quality note, skipped rows, hold or listing)
- got: `{"ok":true,"claimable":{"USD":9.8},"findings":["D1|HG-A|claimable|9.8","D4|HG-A|estimate_only|"],"nFindings":2,"dq":[],"rejected":[],"reliable":true,"ms":1}`

## HC-NOS-007: all post-step HG-A fee rows have no transaction-type
- expected: Fee lines that cannot be tied to an order/SKU are excluded and counted (SCHEMA-VERIFIED 1) or taken from a sibling row; never above 9.80 and never silently dropped.
- divergence: nothing disclosed to the seller (no data-quality note, skipped rows, hold or listing)
- got: `{"ok":true,"claimable":{"USD":9.8},"findings":["D1|HG-A|claimable|9.8","D4|HG-A|estimate_only|"],"nFindings":2,"dq":[],"rejected":[],"reliable":true,"ms":1}`

