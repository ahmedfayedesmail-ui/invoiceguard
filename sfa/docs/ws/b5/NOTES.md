# B5 packages-exports: working notes (base 36e7c5b)
Validation level of everything here: Synthetic Technical only. No real file, office or timing.

## Slice 1: excerpt-grade source + re-drop (commit: see git log)
- src/package/excerpt.js: makeExcerpt / excerptBook / verifyRedrop / validateExcerpt.
- Excerpt keeps per file: sha256, bytes, lineCount, header, every cited line, baselineRefs, and rows comparisonRows() shows beside cited rows (evidence quotes them).
- Finding: some figures (D1 quantity on another line, reversal rows) cannot be rebuilt from cited lines alone, so the excerpt records the reproduction status computed on the whole files. integrity.js uses it ONLY for an excerpt book. Patch: integrity.js (+5 lines), bundle.js (input hash/bytes from the excerpt's originals).
- Measured: bundle from excerpt is byte-identical to the whole-file bundle (all files + MANIFEST) on the fixture.

## Slice 2: package builder, accounting CSVs, client report
- src/package/build.js buildClientPackage; accounting-csv.js; client-report.js (md + inert html).
- Mutation spot check (5 hand mutations): hash compare removed -> 4 tests fail; excerpt-only reproduction guard removed -> 1; client-ref check removed -> 1; original hash removed -> 2; estimate-in-amount guard removed -> survived until the defence-in-depth test was added, then caught.
