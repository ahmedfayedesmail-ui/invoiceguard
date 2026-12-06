# B5 package study results

Measured on commit bfc453d (plus this file, uncommitted at run time). Level: Synthetic Technical only. Synthetic data from gen/generate.js, seed 41. Machine: linux, node v22.23.5. Run duration is machine time of generating the package. It is not accountant time. No real file, office or user was involved. Nothing here supports a claim of minutes or percent saved.

## 1. Inputs the few-step path needs (per client and period)

1. drop the settlement file(s)
2. type the client reference
3. type the period label
4. press Build package
5. press Download

Total: 5 user inputs. Checked by running prepareClientPackage with only these inputs (drop = sources, reference, period); the build and the checks that follow need nothing else. The excerpt for the workspace comes from the same call. For N clients the count is 5N (no batching exists).

## 2. The manual path today (a model, not observed)

Parameters: {"perFinding":4,"perCurrencyTotals":6,"fixedSetup":8,"perEvidenceFile":2}. perFinding: select row, copy, switch window, paste into the client document. perCurrencyTotals: read and retype the totals. fixedSetup: open bundle, unzip, open report.md, open a template, save, name, attach. perEvidenceFile: find and attach one file. These are assumptions of this script. A real accountant may need fewer or more.

| size | lines | findings | currencies | few-step path inputs | manual model actions |
|---|---|---|---|---|---|
| small | 994 | 5 | 1 | 5 | 44 |
| ordersPerDay=10 | 6250 | 5 | 1 | 5 | 44 |

The few-step path does not grow with the number of findings. The manual model does by construction, because that is how it was written.

## 3. Machine time and sizes (median of 3 runs, single process)

| size | file bytes | prepare (excerpt + full package) ms | excerpt-grade package ms | re-drop verify + full package ms | excerpt JSON bytes | package zip bytes | files in zip |
|---|---|---|---|---|---|---|---|
| small | 182168 | 27 | 12 | 16 | 34315 | 231069 | 23 |
| ordersPerDay=10 | 1153778 | 73 | 46 | 46 | 167008 | 424881 | 23 |

Excerpt JSON bytes against file bytes is the size model for the workspace (ACCOUNTING-WORKFLOW 2.1): small: 18.8% of the source bytes; ordersPerDay=10: 14.5% of the source bytes. One synthetic shape only; the real ratio depends on how many rows findings cite.

## Not measured

- Time for a person. Needs real accountants and real files (Real-world level).
- Memory, or a 100 MB input (the existing perf harness owns that).
- Browser behaviour: there is no UI for this yet.
