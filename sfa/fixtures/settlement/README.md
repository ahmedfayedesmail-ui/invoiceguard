# settlement

Synthetic settlement files in the shape the repository's settlement reader accepts: tab delimited, UTF-8, amounts with a
dot, ISO dates. Both are made up. Every id starts with `SYN-`, the generated file names its marketplace as synthetic, and
no seller's records appear in either file.

| File | What it is | Measured |
| --- | --- | --- |
| `settlement-synthetic-2026-01.txt` | 10 days, 3 SKUs, one settlement period, produced by `sfa/gen/generate.js` with seed 7 | 91 data lines, 90 rows read, 0 refused, 1 summary line, 0 duplicate rows collapsed, 30 orders |
| `settlement-days-2026-02.txt` | 3 orders, 9 rows, seven of them with `posted-date-time` empty so the reader gives them day precision | 9 data lines, 9 rows read, 0 refused, 3 orders, precision time 2 / day 7 |

| `settlement-distinct-instants-2026-03.txt` | Hand-authored, 6 orders, 18 rows, every row carrying its own `posted-date-time`, order i at minutes 3i to 3i+2 past ten | 19 data lines, 18 rows read, 0 refused, 6 orders, precision time 18 / day 0 |

The third file exists for one reason: in the generated files every row of an order carries the same instant, so the order
of an order's steps exists only in an event id, and the discovered graph for that type rests on a tie. No file, reader or
generator in this tree produces distinct instants for the rows of one order, so this file is invented to show the graph
that is carried by time, and to keep that apart from the same-instant file, which is kept as the negative case.

The second file exists for one reason: a wait that runs between a moment and a day must be refused, not reported as an
exact duration. Its order `SYN-D-002` has two timed rows and one day row, so it holds exactly one mixed wait.

Command that shows those numbers:

    node tools/ocel-from-settlement.mjs fixtures/settlement/settlement-days-2026-02.txt
    node tools/ocel-from-settlement.mjs fixtures/settlement/settlement-synthetic-2026-01.txt --no-settlement-objects

`expected/` holds the engine input and output of those runs, committed so a reader can see the real result without running
anything: `expected/orders-only/` and `expected/with-settlements/` are the two shapes the adapter can produce. A test
replays them byte for byte.

Never edit a fixture to make a test pass. Add a new file instead.
