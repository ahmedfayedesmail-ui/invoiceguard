# R1 review of W1 (test-only)
Base 5dd28dd7 + W1 patch (head 94d1ec3). Tests: test/b8-portfolio/repost-r1.test.js, repost-r1.ui.test.js, r1-gen.js (fresh generator).
`todo` tests assert correct behaviour and fail today (defects D1-D7). Passing tests pin what was attacked and held.
Defects: D1 no real caller (imported .sfaws has no rows); D2 UI silent about periods not compared / unusable rows; D3 same file hash in two periods groups;
D4 zero-money group; D5 string amount identity; D6 null row throws whole queue; D7 currency null drops lane but total line shows.
Limit (not a defect, measured): blank shipment id + item code split orders group (R1-5c).

## R1 on W1b (head 15511e1)
Tests: test/b2-workspace/fp-r1.test.js (+ r1-fp-helper.js), test/b8-portfolio/r1-fresh-measure.mjs (run: node test/b8-portfolio/r1-fresh-measure.mjs).
Open todo: D8 weak flag read from first occurrence only (low); D9 adapter drops an unreadable client silently.
