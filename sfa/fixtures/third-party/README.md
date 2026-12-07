# Third-party fixtures

Nothing in this directory is product data, and nothing in it may ship. It exists so a comparison can be re-run without
depending on a file outside the repository.

## `peer-fixtures/`

A fixture package authored by another agent against a different contract, received 2026-12-07 as a gzip archive,
sha256 `ea8ce6593ec2125bb2bbcef91bd5d7dedc558aed9776d1f7670b04a65854999d`, 18615 bytes, 84 files: 28 scenario
directories, each with `entities.json`, `events.json` and `manifest.json`.

- **What it is for:** comparison input only. `src/process/ocel/from-peer-fixtures.js` adapts it and `tools/ocel-peer.mjs`
  runs it, so our engine can be pointed at a package that was not authored to make it look right.
- **What it is not:** not our data, not synthetic data we authored, and not evidence that any source in this tree carries
  the object types it uses. Its Payment, Payout, BankTransaction, Claim and SettlementLine objects are invented by that
  package, and the adapter's provenance says so in every result.
- **Licence:** none was granted with the package and none is asserted here. Treat it as a third party's file that we were
  given for a comparison, and do not redistribute it, publish it, or ship it in a build.
- **Only two files per scenario are read:** `entities.json` and `events.json`. `manifest.json` is not opened by any code
  here, because two of the 28 manifests carry prose about what the other side's expected answers record, and a comparison
  that has seen the answer measures nothing. Do not open them to satisfy curiosity either.
- **If a scenario is ever promoted to a product test, re-author it** in our own fixtures rather than inheriting it. A
  third-party file that quietly becomes part of our test suite is a dependency nobody approved.

## Not blind

`s01_partial_payment` and `s18_conflicting_status` are **NOT BLIND**. Prose in their manifests refers to what the other
side's expected answers record, so a comparison on those two cannot be called blind on our side. Any conclusion drawn from
them is weaker than the rest, and anything we publish should say so beside the result.

## Variants

Two variant sets of the same 28 scenarios were received on the same day: `duplicates` and `missing_references`, each
extracting to 85 files. They are third-party files on the same terms as the package above and are not committed here; the
comparison they produced is, at `peer-fixtures-variant-comparison.md`, and `tools/ocel-peer-variants.mjs` reproduces it
when the extracted directories are passed in.
