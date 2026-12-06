You are given settlement report files exported from an Amazon seller account (tab separated, one file per message attachment or pasted block, named F01, F02, ...). Every file is a different seller and a different two-week settlement period. All data is synthetic.

For each file, do two things.

1. Find charges that look wrong or unusual: a per-unit fee that changed, a commission rate that rose, a line that repeats an earlier line, a charge that is not tied to an order or SKU. Use only the rows in the file. Do not use outside fee tables.
2. Say whether the file itself looks damaged (cut off, lines missing, unreadable amounts, wrong kind of report, lines that do not add up to the total in the file's own summary row).

Answer with JSON only, in exactly this shape, and nothing else:

{"files":[{"file_id":"F01","file_damaged":false,"damage_reason":"","findings":[{"kind":"unit_fee_step|referral_rate|duplicate|unexplained_charge|other","sku":"SYN-SKU-001 or null","first_day":"YYYY-MM-DD","amount":12.34,"currency":"EUR","rows":[104,107]}]}]}

Rules: "amount" is the money you believe is wrongly charged, in the file's currency, as a number. "rows" are line numbers in the file (the header is line 1). If a file has nothing to report, give an empty findings list. Do not guess: leave a file's findings empty rather than invent one.
