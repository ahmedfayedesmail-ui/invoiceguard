# CR contract tests: Client-Ready Report

Independent-review contract tests for the Client-Ready Report feature, written BEFORE any
builder code exists (Phase 1 of the review). Every test fails red until the adapter below is
wired to the builder's implementation. Nothing here imports the builder's code by name; the
only coupling is the adapter in `adapter.js`.

## The adapter contract

The builder produces a "client-ready report": one exported document (single file or a zip) an
accountant can hand to their client, built locally from a report plus client/firm branding.

When the builder's patch lands, edit `adapter.js` ONLY: wire `buildClientReport(input)` to the
builder's entry point and, if the document format needs it, adjust `textOf`, `allTextOf` and
`entryNames`. Tests themselves never change to accommodate the implementation.

### Canonical input (`fixture.js`)

```
{
  report,       // gate-shaped report object: schemaVersion 2, findings[], totals.byCurrency
  sources,      // [{ source, fileName, text }] synthetic source files
  clientName,   // string (hostile in CR6: bidi controls, markup, 5000 chars)
  firmName,     // accountant firm brand string for the branded header
  periodLabel,  // human period string, e.g. '1 Sep 2026 to 31 Oct 2026'
  period,       // { from: '2026-09-01', to: '2026-10-31' }
  generatedAt,  // ISO string; the document build must be a pure function of the input
}
```

### Adapter functions

- `buildClientReport(input)` -> `{ bytes: Uint8Array, mediaType }`.
  `mediaType` is 'application/zip' for a multi-file export, else the single file's type
  ('text/markdown', 'text/html', 'text/plain', ...).
- `textOf(doc)` -> string: every HUMAN-READABLE narrative surface, flattened with newlines
  (cover sheets, markdown/html/text documents; for a zip, the .md/.txt/.html entries except
  manifests). Machine-readable CSV/JSON entries are excluded here.
- `allTextOf(doc)` -> string: every UTF-8-decodable text in the document INCLUDING csv/json
  entries. Used for the summed-total scan and the hostile-name scan.
- `entryNames(doc)` -> string[] of zip entry names, or null for a single-file document.

Default implementations for zip/text formats are provided in `adapter.js` using the repo's own
`readZip`; override only if the builder's format needs something else.

## Contract points under test

- CR1: proven (claimable) and needs-review/estimate figures never appear as one summed total
  anywhere in the document (no pairwise or three-way bucket sum in any rendering).
- CR2: every estimate figure carries the word 'estimate' at every appearance, including on any
  line inside the firm-branded header.
- CR3: wording — no sentence accuses Amazon or says Amazon owes money for unproven items.
- CR4: every money figure repeats its currency, the period, and a confidence context on the
  same line.
- CR5: the exported document verifies on the existing verify page (web/verify,
  `inspectEvidenceFile`): status 'match' for a fresh export, never 'match' after a byte flip.
- CR6: hostile client names (bidi/control chars, markup, 5000 chars) render inert in the text
  and in zip entry names.

Fixture money is chosen so every legitimate figure and every forbidden bucket sum is a distinct
value within its currency; see `fixture.js`.
