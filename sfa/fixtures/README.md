# Fixtures

Files that prove a connector, a reader or a page handles a real-world shape. Synthetic only: no real customer, account,
order, invoice, card, address, tax id, phone number or person's name appears in any file here.

## Conventions

- **One directory per source family**: `fixtures/<family>/`. `generic` means a delimited file from a system this tool has no
  connector for; add a family only when a connector for it exists or is being built.
- **Name**: `<kind>-<period>.<ext>`, lower case, no spaces. Example: `vendor-invoices-2026-11.csv`.
- **A family has a `README.md`** that says what each file is for, its delimiter, encoding, currency and date format, the exact
  number of rows read and refused, and the command that shows those numbers. A number in a fixture README is measured, never
  estimated.
- **Never edit a fixture to make a test pass.** A fixture is the shape of someone's file; changing it changes the evidence.
  Add a new file instead.
- Keep a fixture small enough to read in full: the point is a shape, not a volume.

## Families

| Family | What it is | Files |
| --- | --- | --- |
| `generic` | A delimited file from a system this tool does not know, with the columns a person must map by hand | `vendor-invoices-2026-11.csv` |
