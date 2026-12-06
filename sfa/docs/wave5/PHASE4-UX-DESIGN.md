# Wave 5 — Phase 4: UX Design (2026-12-03)

Grounded in Phase 1 evidence (setup pain is the #1 complaint and rises with firm size; silent abandonment happens before the first real result; 71% would reject what they cannot explain) and in the surfaces that already exist: `sfa/web/office/` (office, attention, portfolio, queue, signoff pages, each split screen/view/page), the check card, and the client report packet.

## 4.1 Principles (each traced to evidence, not taste)

1. First real, cited result before any setup depth. (R-B10: the documented failure modes are all pre-first-result.)
2. Every number opens its evidence: source lines, the file it came from, and what could not be checked. (R-B11: explainability is the purchase gate.)
3. Plain accounting words, never mining jargon: "what happened to this settlement", not "conformance deviation". (R-B12: complexity is the top negative driver.)
4. Say when there is not enough data. A withheld number is more trustworthy than a made-up one. (R-B11 + the product's existing "not checked" discipline.)
5. Nothing hidden as a security measure; nothing shown that is not computed from the user's own data. (Mandate Parts 6-7.)

## 4.2 Screen inventory for this wave

| Screen | Job | States that must exist |
| --- | --- | --- |
| Process lens (new, `process.html`) | Show what actually happens to settlements and cases: stages, how long each takes, what came back | empty (no periods yet), too-few-cases (below minimum), normal, partial-data (some periods unreadable), error |
| Attention inbox (exists) | One item per real issue | unchanged; lens links into items, never duplicates them |
| Case detail (exists) | One case, its state, evidence, next action | unchanged |
| Portfolio (exists) | All clients, per-period status | unchanged |
| Client report (exists) | What the client receives | unchanged; lens numbers never enter the client report this wave |

The lens is an additional page, not a redesign of pages that already pass their contract tests. That keeps the wave's risk bounded and its evidence clean.

## 4.3 The process lens page, concretely

Layout, mobile-first (390 px first, then 1280):
1. One sentence at the top: what this page shows and over which periods, with the period selector beside it.
2. "Where the time went": a plain list of stages (received -> checked -> waiting on client -> decided -> closed), each with the median wait and the number of cases behind it. No chart until the minimum is met.
3. "What came back": cases that reopened, with the reason in words ("the evidence changed", "a new period"), each linking to the case.
4. "What we could not compute": an explicit list (for example "3 periods had no readable log"). This block is never hidden, even when empty it says "everything in this workspace was readable".
5. Footer: the file the numbers came from and when it was last written.

Stage map: a simple horizontal sequence of boxes with arrows, built in HTML/CSS (no library, no canvas), each box showing the stage name and case count. It must survive 390 px by wrapping, not by shrinking text below readable size.

## 4.4 Interaction rules

- Period selector: local periods only, plain labels ("November 2026"), never ISO strings in the UI.
- Every number is a link to its cases. A number nobody can open is a number nobody should trust.
- No sorting by urgency unless a real date supports it (standing rule).
- Empty and too-few states carry an action: "Open a workspace file" or "Add another period".
- Keyboard: the stage boxes are a list, so arrow keys and tab work without custom code; focus is visible.

## 4.5 Accessibility and responsive rules

- Contrast and focus styles follow the existing pages' patterns (they already pass their browser assertions).
- Touch targets at least 44 px on the 390 px layout.
- No information carried by colour alone: waits show text ("4 days"), reopen reasons show words.
- Tested by browser assertions at both widths plus a pixel screenshot review; no a11y linter is installed, so hand-written assertions stand in (stated honestly in the final report).

## 4.6 What is deliberately not designed this wave

- Natural-language question interface (Part 7's "why did reviews go up this month"): it needs a query layer over the same events; designing a chat box that cannot answer is worse than not having one. Recorded as the next milestone's first UX item.
- Guided onboarding wizard: the product's current entry (open a file, no account) already beats every documented failure mode; a wizard would add the setup depth the evidence warns about. Instead, the lens page's empty state carries the guidance.
- Custom roles UI: Phase 3 defines the model; the UI waits for the engine.

## 4.7 Verification plan for this design

- Browser assertions: lens renders at 390 and 1280 with no horizontal overflow, every number opens its case list, the "could not compute" block is present in all four data states.
- A walkthrough script in the style of /tmp/walk.mjs with screenshots reviewed as pixels, not DOM.
- A red-first test per behaviour that could silently mislead: a number shown below the minimum case count, a reopened case missing its reason, a period silently dropped.
