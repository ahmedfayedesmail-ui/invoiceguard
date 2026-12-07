# Experimental: object-centric process intelligence

The existing process engine (`sfa/src/process/`) forces every event into one case id (an order). This module does not:
an event lists every object it touched and the role each played, so an invoice, a payment and a settlement can share
one event, and one payment can settle two invoices.

Nothing in `src/` or `sfa/src/` imports this directory. It changes no production behaviour, adds no dependency and
needs no package.json change.

    node --test --no-warnings sfa/test/process/ocel/analyze-ocel.test.js   # the twelve required behaviours, the contract, the sample replay
    node sfa/tools/ocel-demo.mjs                                            # run the sample datasets and print what it found
    node sfa/tools/ocel-demo.mjs --write-expected                           # regenerate sfa/fixtures/ocel/expected/

`from-log.js` adapts the existing case-centric log into this engine's input, and `sfa/tools/ocel-from-settlement.mjs` runs
the repository's own settlement reader through it:

    node sfa/tools/ocel-from-settlement.mjs sfa/fixtures/settlement/settlement-days-2026-02.txt
    node sfa/tools/ocel-from-settlement.mjs sfa/fixtures/settlement/settlement-synthetic-2026-01.txt --no-settlement-objects

Input and output are documented in `index.js`. Sample datasets are in `sfa/fixtures/ocel/` and `sfa/fixtures/settlement/`.
