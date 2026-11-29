# Final independent review probes (256e34d)

Independent reviewer's repro scripts, synthetic data only. Not part of the product or its gate.
Run from this directory: `node probe/mk.mjs`, `node probe/probe2.mjs`, `node probe/probe3.mjs`, `node probe/probe4.mjs`.

- mk.mjs: clean D1 (expects EUR 14.00), duplicate-line inflation (returns 28.00), decimal comma, total mismatch, two currencies, formula/proto SKU.
- probe2.mjs: parse/health detail for the rejected and malformed cases.
- probe3.mjs: parseAmount behaviour, CSV escaping, prototype pollution, 300k rows, 5000-column header.
- probe4.mjs: formula-injection SKU through findingsCsv with a file that adds up.
