# RN1 independent review of N1 slice 1 (test-only)
Level: Synthetic Technical + Financial Logic. No real file. Not Commercial Readiness, not Real-world.
Measured on: base 01f3721c + N1 slice-1 mbox applied with git am (local tip cfdcf86; builder's tip ad4291e). Commands: `node tools/run-tests.mjs test/rn1-timeline` (default: controls pass, defects are node todo); `RN1_STRICT=1 node tools/run-tests.mjs test/rn1-timeline` (defects fail for real). Screenshots: RN1_SHOT=/path prefix.
No product code touched. Defects are red-first against the reviewed head: the tests were written to the correct behaviour and fail there.
