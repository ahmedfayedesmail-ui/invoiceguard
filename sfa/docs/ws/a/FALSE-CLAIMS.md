# Specified but unreachable

Each entry says what a spec describes, the file Main named as the spec, and what the tree shows today. Checked by grep over src/ on feat/sfa-v2-a at the time of writing. "No code reaches it" means no reference exists in src/ outside generated data files.

Note on sources: the three spec files below were named to me by Main from R's reports. I could not find them in any ref I have fetched (feat/sfa-v2-rules at 8fe15ad has no file by these names), so I have not read them. The entries rest on the grep, not on the specs.

1. EU oversize lookup, status `computed`. Spec: eu-oversize-lookup-spec.md. No reference in src/. Not reachable.
2. EU oversize lookup, status `held_conflict`. Spec: eu-oversize-lookup-spec.md. grep finds no `held_conflict` in src/. Not reachable.
3. EU oversize lookup, status `not_auditable`. Spec: eu-oversize-lookup-spec.md. grep finds no `not_auditable` in src/. Not reachable.
4. The R1 over-360 girth hold. Spec: named by Main as specified; grep for "girth" and "over-360" finds nothing in src/. Not reachable.
5. Referral states other than HELD_REFERRAL_CATEGORY. Spec: referral-category-spec.md. The only referral state in src/ is HELD_REFERRAL_CATEGORY (src/gate/apply.js, D5). Every other state in that spec is not reachable.

Until each has code and a test that reaches it, none of these may be described to a seller as checked.
