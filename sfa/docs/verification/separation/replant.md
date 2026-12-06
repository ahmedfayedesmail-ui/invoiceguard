# Re-planted samples after the wait definition fix

The previous expectations for the sample processes were only satisfiable under the non-adjacent wait definition. A fixture that
yields a finding only when the wait is measured wrongly tests the defect. Under the adjacent-pair wait (finding.js stepWaits):

- order-fulfilment lost two separation findings, "Return received > Refund approved" 57/900 and "In transit > Out for delivery" 8/751.
  Neither was a planted fault: the first was the 57 returned cases, whose wait spanned the intervening edges, and the second a
  non-adjacent pair. The sample planted no minority at all. The earlier "duplicate" (57 of 900 under two step pairs) was one set
  of cases counted over non-adjacent pairs.
- The minorities planted in the samples were mostly not detectable by the rule: factor 9 or 10 on a base of 0.3 to 1.7 times the
  usual wait gives a lowest-above/highest-below ratio of about 1.6, under G = 3. The rule needs complete separation.

Changes (web/app/model/process-library.js):
- order-fulfilment: minority at "Pick list created", share 0.12, factor 30. Result: separation Pick list created > Packed, 92 of 732, separation 5.50.
- expense-management: minority factor 9 -> 30. Result: separation Coding verified > Reimbursement approved, 63 of 300, separation 5.75.

Expected findings were derived from the re-planted data, not edited to match output. Factor 30 was chosen so the planted group clears G = 3
given the generator's range; it is a statement about what the rule can see, not a measured capability.

Test change: FG-6 shifted only the B timestamp for three cases, which moved B past C and changed the case order; under adjacent waits that
is a different test. It now shifts B and C together so only the A-to-B wait grows. Assertions are unchanged.
