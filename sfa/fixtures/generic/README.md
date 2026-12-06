# generic

A delimited file from a system this tool has no connector for: semicolons, European decimal commas, a currency column, and
three rows that are wrong on purpose. It is the fixture the neutral reader and the data page are proved on, because nothing
about it is Amazon-shaped and nothing in it is a fee.

`vendor-invoices-2026-11.csv` - 7 data rows, semicolon separated, UTF-8, EUR, dates as `YYYY-MM-DD`.

Measured, not estimated (`node tools/connector-demo.mjs`):

| Rows in the file | Read | Refused |
| --- | --- | --- |
| 7 | 5 | 2 |

- Row 5, amount `0,005`: more precision than EUR allows (2 decimal places), refused rather than rounded.
- Row 6, amount `1.2e3`: written in exponent notation, refused rather than interpreted.
- Row 7, amount empty: read, kept as unknown, never turned into a zero, and it contributes nothing to any total.
- The four rows with an amount add up to 1377431 minor units (EUR 13,774.31).
