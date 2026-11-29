# Slow-device measurements (workstream C)

Method: `tools/bench/slow.sh <factor> <rows> '<opts json>'` runs the real Chrome test page (same CSP as the site) while factor-1 busy processes share the single core, so every thread (page and Worker) gets about 1/factor of the CPU. CDP `Emulation.setCPUThrottlingRate` was tried first: Chrome refuses it on a Worker target (and throttling only the page would hide the Worker cost), so it is not used. Baseline box: 1 core, 2 GB. These are emulations, not a real phone: phone memory pressure, thermal throttling and background-tab suspension are NOT covered.

| slowdown | rows | where | end to end | longest page-thread block seen | notes |
|---|---|---|---|---|---|
| 1x | 100k | Worker | 1.5 s | 2 ms | |
| 4x | 100k | Worker | 6.2 s | 6 ms | |
| 6x | 100k | Worker | 11.6 s | 9 ms | |
| 1x | 490k | Worker | 11.5 s | 7 ms | |
| 4x | 490k | Worker | 51 s | 20 ms | |
| 6x | 490k | Worker | 82 s | 47 ms | usable only with a progress/cancel UI |
| 6x | 100k | Worker, cancel at 600 ms | cancel returned at once (under 1 s) | 43 ms | page stays live while cancelling |
| 4x | 49k | main-thread fallback | 2.8 s | about 2.8 s (the whole run) | page frozen |
| 6x | 49k | main-thread fallback | 4.7 s | about 4.7 s | page frozen |

## Findings
1. With the Worker, the page thread never blocks more than 50 ms even at 6x slowdown and 490k rows. Cancel lands at once. Progress arrives as stage events only; there is no percentage inside the audit until R1 lands, so the 82 s case would show "checking the rules" for about a minute. Say that in the UI, do not fake a bar.
2. A mid-range phone is about 3x to 6x slower than this core: 500k rows takes 35 to 80 seconds there. It finishes, but only if memory allows (about 1.1 GB, next point). That is why the declared Worker cap stays at 500k and the UI must show the estimate before the run.
3. NOT measured, and it matters: low memory. `--js-flags=--max-old-space-size=256/512` did not restrict the Worker (490k still finished), so that flag is not a valid emulation, and I could not make Chrome refuse memory on this box. What the page does when a phone kills the tab at about 1.1 GB is unknown. The client reports WORKER_FAILED if the Worker dies alone; a killed tab cannot report anything. Until R2 to R4 cut memory, the 500k cap is a desktop figure. Test it on a real phone.
4. The main-thread fallback froze the page 2.8 s (4x) to 4.7 s (6x) at its old 50,000-row cap. That is not acceptable, so its declared cap is now 10,000 rows and 1.5 MB (about 0.6 s at 6x). Above it, the page refuses with a sentence naming the limit.
