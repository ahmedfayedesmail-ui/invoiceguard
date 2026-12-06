# What the SFA CI job enforces, and what it cannot

The job `sfa` in `.github/workflows/ci.yml` runs the full SFA gate (`sfa/tools/gate.mjs`) and then the floor check (`sfa/tools/gate-floor.mjs` against `sfa/tools/gate-floor.json`).
It has not run on GitHub yet: it exists on a local branch only.

## What it does
- Fails when any stage fails, when a stage is missing, or when the working tree is dirty.
- Fails when a stage runs fewer passing tests than its floor, or more deferred (todo) tests than allowed. A new test directory with no floor entry also fails.
- Runs on every pull request and on pushes to main, with no path filter, so a change outside `sfa/` cannot skip it.
- Uses `permissions: contents: read` for both jobs and `persist-credentials: false` on its checkout. The v1 job's steps are unchanged.

## What it cannot do (be exact about this)
- The floor file lives in the same repository as the code it checks. A pull request can lower its own floor, and CI will then pass. The floor makes a silent weakening visible in the diff; it does not stop one. What stops it is branch protection on main with required review, and CODEOWNERS on `.github/` and `sfa/tools/gate-floor.*`. Neither is set up: both are repository settings that only the repository owner can change, and a CODEOWNERS file needs the client's GitHub handle, which the repository's own no-personal-names test currently forbids in tracked files. That is a decision for the client.
- The floor counts passing tests per stage. It cannot see that one test was deleted and another added in the same stage (the count stays the same). The red-first rule and review cover that.
- Actions are referenced by tag (`actions/checkout@v4`, `actions/setup-node@v4`), not by commit SHA. Pinning needs the exact SHAs checked against GitHub, which was not possible offline. Until then a moved tag could change what runs.
- The mutation table (326 mutations) is not in CI; it takes hours. It is run by hand.
- Browser tests need Chrome on the runner. The job fails if Chrome is missing; it never skips.
