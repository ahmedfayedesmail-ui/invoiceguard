# C2 workspace challenger notes (synthetic data only, Synthetic Technical level)
Measured on 36e7c5b + B2 patches (head 3e2585e content, applied as f0b415f) + C2 tests.
- zip-attack.test.js: 16 attacks on readZip. Green after B2's strict reader (16/16).
- workspace-attack.test.js: 21 attacks on src/workspace/workspace.js. 9 pass, 12 fail on that base (findings, red on purpose).
- Not run: B2 UI tests and any UI race test (puppeteer-core not installed in this sandbox).
- Static read of web/workspace/app.js runImport: it calls the global `ws` when the check finishes, so opening or creating another workspace mid-check lands the period in whichever workspace is current (or errors NO_CLIENT). Needs a browser test.
- Out of reach by design: manifest is not signed, so a self-consistent rewrite passes verify().
