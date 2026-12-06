# The overlap decision: the event contract

Decision 6 says the tool never decides on its own whether two files are one settlement, a copy, or different files, and it never
hard-blocks a person either. This page is the contract for the act that settles it. It is published before the implementation, so the
engine, the page, the record and the red team all work from one shape.

## What the engine reports before anyone decides

`health.overlaps[]`, one entry per pair of uploaded files that matched:

| Field | Meaning |
| --- | --- |
| `files` | the two file numbers as a person sees them (1-based) |
| `key` | the key that produced the strongest match: `order+amount+day`, `sku+amount+day`, or `order+amount` |
| `shared`, `of` | how many lines the two files share on that key, out of how many lines the smaller file has on it |
| `perKey` | the same count for every key, so a person can see that one key matched and another did not |
| `differing` | for the shared lines, which columns differ and in how many rows each, with one example pair per column |
| `cannotTell` | the sentence that says what the tool cannot distinguish: a copy from a legitimate repeat of the same figures |

While a pair is unresolved: no finding from either file is counted, no total includes it, and `D8` (the repeated-lines check) reports the
pair. A confirmation of completeness cannot lift this: a near-copy is exactly what a completeness confirmation would wave through.

## The act

```
{ type: 'overlap_decision',
  files: [0, 1],                     // 0-based file indices, the same pair the evidence named
  choice: 'one_settlement' | 'different_files',
  keep: 0,                           // required for 'different_files': the one file that is checked
  evidence: { key, shared, of, perKey, differing },   // the snapshot the person saw, as the engine reported it
  identity: { accountId, displayName },               // from the session, never from a request body
  reason: 'string',                  // the person's own words, capped at 280 characters
  at: '2026-12-05T00:00:00.000Z' }   // the product's clock, never a supplied one
```

Rules that make it the same kind of act as a confirmation:

- It names the files and, in `evidence`, the numbers the person had in front of them. The record keeps what they saw, not just what they
  chose, so a later reader can tell whether the evidence was right.
- It carries the session's account id and the display name as it was at that moment. A request body cannot say who acted.
- It is withdrawable by a new event of the same type with `choice: 'withdraw'`, which returns the pair to held. Nothing is erased.
- It is appended to the same ordered log as decisions, sign-offs and confirmations, and the log's hash chain covers it.

## What the engine does with each choice

- `one_settlement`: both files are read together as parts of one settlement. A line the two files share is counted once (the cross-file
  dedupe uses the same key that produced the match), so resolving a pair this way can never double a figure.
- `different_files`: the file named in `keep` is read; the other is not read at all, so the settlement they share is reconciled from one
  file and the figures are that file's own.
- `withdraw`: the pair returns to held, with its evidence, and nothing from either file is counted.

## What is deliberately not in this contract

No automatic choice, and no default. If nobody acts, the pair stays held and the page says so. The tool does not pick the file with more
rows, the larger total, or the later upload date: those are guesses wearing a rule's clothes.
