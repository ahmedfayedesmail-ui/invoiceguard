# Merge procedure (Integration Lead)

1. Fetch the branch head by `git ls-remote`, merge `--no-ff` into feat/sfa-v2 locally. Nothing is pushed yet.
2. Before the push, run the whole suite per directory (no SFA_SKIP_UI) on the merged tree. A directory that was green before the merge must be green after, or the merge is not pushed. A red that was already red is listed, not hidden.
3. A red that appears only after a merge is caused by the merge (order dependence or a missing sibling branch). It is bisected to the merge and reported with that merge's sha.
4. A conflict in a generated artefact (golden.json, any expected-output file) is never resolved by taking a side. Regenerate from the merged engine, diff against the previous file, explain each changed line, and state whether money moved. Money moved in 0 of 24 is the standard; otherwise stop and report.
5. Test-only branches (QA gate, F) are merged into the integration branch; the integration branch is never merged into them.
6. Frozen v1 tests are changed only by the Integration Lead, with the reason in the commit.
