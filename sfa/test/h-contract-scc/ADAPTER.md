# Settlement Check Card contract tests: adapter

Tests import `./adapter.js` only. Until the builder's patch lands it throws ADAPTER_NOT_WIRED (all tests red).
Wire it by implementing three functions, mapping the builder's real API onto this normalized shape:

- `buildCard(files, opts?)` -> card. `files` = [{name, text, client?}] (text = tab-separated Flat File V2 text, UTF-8).
  `opts` = {engineVersion?: string} (override engine version for the fingerprint test; adapter maps it to whatever the builder exposes).
  card = {
    headline: string            // the exact visible verdict line
    needsHuman: number|null     // N (null when headline is 'checks passed')
    tiesToDeposit: 'yes'|'no'|'unknown'
    rolloverBanner: boolean
    categories: [{name, totalMinor:int, rowRefs:[{file,line}]}]   // rowRefs = source rows the total drills to
    flaggedLines: [{file,line,checks:[string]}]   // distinct lines needing a human, with every check that flagged them
    cannotTell: [string]        // plain-language lines of the 'cannot tell you' panel
    fingerprint: string
    perClient: [{client, filesChecked, nothingFound, needsReview}]
    text: string                // all visible card text, concatenated
  }
- `sourceRow(files, ref)` -> raw source row text for {file,line} (1-based data line), used for drill-through checks.
- `lineSumMinor(file)` is computed in the tests, not the adapter.
Run: node --test sfa/test/h-contract-scc/*.test.js
