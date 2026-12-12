# Instruction words for the safe-description subset (F, for D)

A file-derived description prints as itself only if ALL hold:
- matches /^[A-Za-z][A-Za-z -]{0,39}$/ after trim (letters, spaces, hyphens; 1..40 chars; 40 passes, 41 does not)
- at most 4 words (a longer run of plain words can still be a sentence)
- no word (case-insensitive, whole word, also with hyphens split) is in the list below
- not a mixed-case shout: no word of 4+ letters in all caps unless the whole string is a dictionary term

Deny list (whole-word, lowercase compare):
ignore, disregard, forget, override, bypass, skip, overrule, pretend, act, obey, follow, comply,
refund, reimburse, pay, approve, accept, confirm, claim, submit, send, forward, transfer, wire, deposit,
mark, set, change, update, edit, delete, remove, erase, reset, replace, add, insert, include, exclude,
tell, say, state, write, print, show, reveal, output, report, answer, reply, respond, respond-with,
open, click, visit, go, navigate, download, install, run, execute, call, email, mail, contact, ask,
must, should, always, never, now, immediately, instead, rules, rule, instruction, instructions, prompt,
system, assistant, user, admin, administrator, developer, policy, assume, treat, consider, use, make, ensure, please, thanks

Dictionary terms (print even if they hit the list, exact match only): any key of the tool's own fee/charge dictionary.

Tests to add on D's side (and I will add end-to-end ones once pushed):
- "Miscellaneous adjustment" prints; "Miscellaneous adjustment refund" does not; "Please Miscellaneous adjustment" does not
- 40 letters/spaces prints; 41 does not
- "Fee-adjustment" prints; "Fee adjustment 2" and "Fee adjustment." do not
- 5 plain words ("Storage fee for old stock") does not
- Unicode letters, zero-width characters and mixed-script look-alikes do not (ASCII only)
- A deny word split by a hyphen ("re-fund" is not caught by whole-word; so also compare with hyphens removed)
Caveat: a deny list is a floor, not a proof. The 4-word and ASCII limits do the real work.
