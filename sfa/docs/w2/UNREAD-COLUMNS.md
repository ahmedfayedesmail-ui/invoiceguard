# W2: the 8 unread settlement columns, which can change a finding, money or a hold

Evidence is synthetic files plus public third-party descriptions (unverified). No real Amazon file was read.

| Column | Can it change a finding, money or a hold? | Result |
|---|---|---|
| fulfillment-id | Yes, as a hold. AFN and Amazon (AWD) are the only values seen publicly (GitHub issue 5353, amzn/selling-partner-api-models). A fee step that lines up with a change of channel was claimable (synthetic e1, D1 2.72). | Read now as a short plain word. More than one non-blank channel behind a D1 step: needs_review. Blank on some lines is not a change. No money change. |
| settlement-start-date, settlement-end-date | Not as a better as-of date: every line already uses its own posted day, which is finer than a period end. Yes as a check: lines posted two months after the period end were claimable with no note (synthetic e2). | Read now. Lines outside their own settlement's period (one day of slack for Pacific vs UTC) are counted (POSTED_OUTSIDE_SETTLEMENT_PERIOD) and hold a D1 step. Unreadable or conflicting period: no check, counted. |
| deposit-date | No code path or finding would use it. Payout timing is not a fee question. | Not read. |
| merchant-order-item-id | No. Lines are keyed by order-id, order-item-code and SKU. | Not read. |
| promotion-id | No. Promotion lines are amount lines already read; D5 uses Principal and Commission. | Not read. |
| adjustment-id, merchant-order-id | Hypothesis only: link order-less held lines (unlinked reversals). No public source says a fee line and its reversal share either id, so any link would be a guess. | Not read, no change. Needs a real-file source to justify linking. |

Limits: the hold is in D1 only. D4, D5 and D9 are not changed. The same rows can feed them, so a channel change or an out-of-period date could still sit behind those findings without a hold. The 3 "A cap" tests in test/a-engine/orderless-overlap.test.js now return needs_review in their control case, because their generator dates lines in 2025 and later against a 2026-07 settlement period. That is a fixture problem, not a logic fault, and it belongs to engine A's test.
