# Change requests from workstream G (QA) to other workstreams

Each bug has a failing test in `test/g-quality/property/open-bugs.open.js` (test id = B-number) and an entry in `test/g-quality/harness/bugs.json`. When fixed, move the test into a `*.test.js` file in the same commit and flip the entry to `fixed`. The full test run stays red until the registry has no open bugs. Replay a seed with `SFA_SEED=<seed>`.

| Bug | Owner | Severity | Seed | Request |
|---|---|---|---|---|
| B1 | A | high | 1000.. | D4 is labelled estimate-based but is claimable and summed in totals. Make it estimate_only / needs_review, no money in the claimable total. |
| B2 | A | high | 1000 | Multi-file finding cites every row with the first row's file (`refList(rows, rows[0].file)`). 43 of 62 refs of one D1 finding point at the wrong file. Carry the real file per row. |
| B3 | A | medium | 1004 | Uploading the same files in another order changes finding ids and D6 first dates. Ids must be stable under reorder. |
| B4 | B | high | (see test) | With CRLF plus BOM, row line numbers are not physical (117 instead of 59). |
| B5 | B (column detection) and A (reliable/claimable coupling) | high, worst | 1000 | A file missing `transaction-type` or `order-id` is treated as reliable and the claimable total goes UP (860.82 to 899.84). A file that cannot be read correctly must never increase the claimable total. |
| B6 | D | medium | (see test) | `evidencePack` prints "Calculated difference" for non-claimable findings (D7, D4, D9, held files). |
| B7 (no test yet) | D | low | n/a | An `ok:false` report has no `totalsByCurrency` key. |

Other note: `test/eval.test.js` line 9 has `|| true` (never fails). Frozen legacy file, listed in `known-theatre.json`. Owner of that file should replace it with a real assertion.
