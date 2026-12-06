# The line id: one stable name for one line

A process finding has to link to the money line it touches, and a link made today has to resolve after the file is exported
again. The id is the join between the two halves of the product, so it is a first-class concept, not an integration detail.

## What it is

`src/contracts/line-id.js`: a SHA-256 digest over the line's **meaning**, not its position and not its formatting:

    day | amountMinor | currency (upper case) | reference | counterparty

each part trimmed and whitespace-collapsed. A row's id is attached by the reader (`src/connectors/tabular.js`) the moment a
record is read, so every surface that shows a row can show its id, and the evidence file prints it beside the row.

## What it survives, and what it does not

- Survives: a re-export with another delimiter, another row order, another date format, different whitespace, a different
  case for the currency code. Tested in `test/contracts/line-id.test.js`.
- Does not survive: a changed amount, a changed reference, a changed counterparty, or a changed day. That is intended: those
  are different lines.
- A row whose amount could not be read keeps an id, and it is not the id of a row whose amount is zero. Unknown and zero
  must never share a name.

## The decision: per line across documents, not per document

The case that decides it is the same invoice arriving twice. The product must call that a **duplicate**, and it can only do
so if both copies carry the same id. So the document a line came from is carried **beside** the id and never inside it:

- one id, two documents -> the same line arrived twice: a duplicate to show, not two lines to add;
- one id, one document -> a single line.

The alternative, folding the document identity into the digest, would make every duplicate look like two separate lines and
every total double-count. That is the failure the id exists to prevent.

## The limit worth stating on screen

The id identifies the line, not the charge. Two genuinely different charges that agree on day, amount, currency, reference
and counterparty would share one id. Where that matters, the count of lines behind an id is shown rather than assuming one,
and a repeated line inside a single document is reported as repeated rather than silently merged.
