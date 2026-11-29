# S-18 (E, web/app.js 163-166): real file names reach the evidence bundle

Found by S2.2 on the merged tree (A + D + E + F). evidence-N.csv has a `file_name` column holding
"1-<the seller's own file name>.txt". Seller file names can carry the company or account name, and the
evidence files are what the seller attaches to a case. Earlier builds used neutral names; the switch to
`render from src/report` passes `state.names[i]` into SourceBook.

Fix (web/app.js, build of `sources`): pass neutral names, keep the real name only for the on-screen chooser.

    const sources = state.settlements.map((f, i) => ({ source: 'settlement', fileName: `settlement-${i + 1}.txt`, text: texts[i] }));
    if (state.feePreview) sources.push({ source: 'fee_preview', fileName: 'fee-preview.txt', text: ... });
    if (state.declared)   sources.push({ source: 'declared',    fileName: 'declared.txt', text: ... });
    if (state.packText)   sources.push({ source: 'rulepack',    fileName: 'rulepack.json', text: state.packText });

Line 248 (`state.names[r.file]` in the on-screen row detail) is on screen only and is fine as long as it goes
through `clean()`. Test: browser-egress S2.2 (already catches it).
