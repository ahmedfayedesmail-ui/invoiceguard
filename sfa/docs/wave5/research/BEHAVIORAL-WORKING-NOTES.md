# Wave 5 Phase 1 working notes — behavioral & purchase research (tech lead leg)

Confidence rubric: HIGH = independent academic/large-n; MEDIUM = vendor survey, n>=250, method stated; LOW = vendor survey small n, or single article; SNIPPET = title/snippet only.

## R-B1. Time sinks (what accountants actually lose time to)
- 39% of accountants spend over half their day on manual tasks; 30% lack tools to automate. Dext survey, 300 UK accountants, 2023-03. MEDIUM. https://www.accountex.co.uk/insight/2023/03/01/dext-survey-reveals-39-of-accountants-spend-over-half-of-their-day-on-manual-tasks/
- ~70% of auditors spend over half their time in spreadsheets; 49% name time-consuming reconciliations as the biggest obstacle (>70% spend 5-20 h/week on it); 42% flag manual data-entry errors; 54% lose 5-10 h/week extracting data from unstructured PDFs; ~40% see review delays of 2+ weeks. Trullion "State of Audit Efficiency", n=41 US auditors, Nov 2024. LOW (small n, vendor) but specific. https://www.cpapracticeadvisor.com/2025/01/14/many-auditors-are-still-married-to-their-excel-spreadsheets-report-finds/154430/
- Young accountants lose 33 days/year to inefficiency. IRIS study, title-level so far. SNIPPET. https://www.iris.co.uk/news/young-accountants-seek-jobs-with-better-tech/

## R-B2. Fear and accuracy anxiety
- Only 1 in 4 "very confident" their last close was error-free; 3 in 4 re-open books after close to fix errors; 82% say the close harms them personally (60% stress). FloQast/Dimensional Research, n=259, Dec 2016 (dated; vendor-sponsored). MEDIUM. https://www.floqast.com/press-releases/survey-reveals-chaotic-month-end-close-process-robs-employees-work-life-balance-error-prone
- Accuracy is the #2 concern (48%) when firms consider AI, after client data privacy (54%). Intuit QuickBooks Growth & Marketing Maturity Benchmarking Report 2025, 460 AU practices (reported by Agile Market Intelligence, 2026-04-25). MEDIUM. https://agilemarketintelligence.com.au/news/accounting-firms-cite-cost-time-and-privacy-concerns-as-major-barriers-to-technology-adoption-and-ai-integration

## R-B3. Adoption barriers / why they refuse new software
- Cost (56%), time (56%), implementation time top barriers; high-growth firms add system integration (43%), limited expertise (28%), unclear ROI (28%). Same Intuit AU report. MEDIUM. Same URL as above.
- Client data privacy is the #1 AI concern (54%). Same report. (Design implication: local-first, no upload, is a direct answer to the top barrier.)
- Academic: accountants' resistance to moving beyond Excel studied formally (Horizons, DOI 10.2308/horizons-19-154); resistance to new AIS modelled empirically (DOI 10.1080/07366981.2026.2629671). Fetch pending. HIGH-ish (peer-reviewed) once read.

## R-B4. Purchase triggers (early)
- 43% say technology would make the accountant's job easier; 35% call automation tools critical to their practice's future (Dext 2023). MEDIUM.
- Firms adopting close software: 4/5 reduced time-to-close, >half gained a full staff-day per close week (FloQast 2016 — vendor, treat as directional). MEDIUM-LOW.
- Practice-management pricing models vary: flat vs per-client vs per-seat (TaxDome/Financial Cents guides, 2026). SNIPPET so far. Relevant to Part 9 pricing design.

## To probe next
- Amazon-specific accountant pain (seller forums, r/bookkeeping threads on Amazon settlement reconciliation).
- Multi-client / multi-staff management pain (handoffs, review delays — Trullion's 40% 2-week review delay is a start).
- Purchase psychology: switching costs, trust in numbers shown by a tool (evidence traceability).
- The two DOI papers (resistance models) — fetchable?

## R-B5. Amazon-specific accountant pain (primary, full thread)
- r/Bookkeeping "Amazon is driving me nuts!" (2024-07-17, full thread fetched): bookkeeper manually matches 1000+ sales receipts to each biweekly Amazon deposit — "an all day event", "going batty". Employer refuses any bank sync, so everything is manual. Replies: journal the settlement report instead of per-receipt entry; pivot the unified summary by settlement ID; third-party tools named by practitioners: A2X (3 mentions), Bookkeep.com, Blue Onion. Second bookkeeper: "Amazon transactions have always been a nightmare for me... 3 different bookkeeping clients." HIGH as qualitative evidence (practitioners in their own words). https://www.reddit.com/r/Bookkeeping/comments/1e5uqku/amazon_is_driving_me_nuts/
- Design implication: the pain is (1) understanding the settlement report itself, (2) matching it to the deposit, (3) doing it manually at volume, (4) no option to connect anything (offline constraint is real for some firms). InvoiceGuard's check card + local-only model answers 1, 2, 4 directly.

## R-B6. Review bottlenecks and ownership (feeds Part 4 bottleneck intelligence + Part 6 review/approve roles)
- CPA Practice Advisor, 2026-06-01 (practitioner op-ed, nearshore staffing founder — trade press, directional): friction starts at REVIEW, not transactional work; the expensive loop is preparer -> email -> client partial answer -> follow-up -> review pushed days; firms that scale define ownership of reconciliations/reviews/escalations/approvals early; adding headcount alone does not fix it. LOW-MEDIUM (opinion, but practitioner-written and consistent with Trullion's 40% two-week review delays). https://www.cpapracticeadvisor.com/2026/06/01/why-review-delays-are-becoming-a-bigger-problem-for-cpa-firms/184275/
- Peer recommendation is a real purchase channel: in the r/Bookkeeping thread, every tool suggestion is a peer naming a product ("You need a2x software"), not a vendor claim. Corroborates community-led adoption for this segment.

## R-B7. Switching costs and lock-in fear
- 42% of finance decision-makers reluctant to change accounting systems for fear of losing historical data (up from 23% in 2023); 12% were charged to access their own historical data. iplicit research reported by AIA, 2024-11-19. MEDIUM (vendor research, but the trend is the point). https://www.aiaworldwide.com/news/accounting-and-finance-news/fear-of-data-loss-deterring-firms-from-upgrading-software/
- Design implication: the workspace file the user saves and owns (.sfaws), opening without any account, and exportable evidence is a direct counter to lock-in fear. State it in UX, never as a dark pattern ("your data is yours" must stay literally true).

## R-B8. Academic anchor for resistance and purchase psychology
- Schmidt, Riley & Church (2020), Accounting Horizons (peer-reviewed, abstract fetched): Status Quo Bias explains resistance — switching COSTS directly increase resistance; switching benefits and perceived value act as one factor reducing it. HIGH (peer-reviewed). Design implication: minimise switching cost (open files, no migration, no account needed to try) at least as much as adding benefits. https://bearworks.missouristate.edu/articles-cob/798/ (DOI 10.2308/horizons-19-154, full text paywalled)

## R-B9. Bottlenecks are symptoms; root cause sits at intake (key for Part 4 root-cause analysis)
- Wolters Kluwer expert insight, CPA-authored, 2026-08-04: review delays originate long before review — poor intake quality (incomplete, inconsistent client documents), disconnected systems, unclear handoffs, work moving before it is ready; "people are still manually holding the workflows together" (Mark McAndrew). MEDIUM (vendor expert content, practitioner-authored). https://www.wolterskluwer.com/en/expert-insights/accounting-firm-workflow-bottlenecks
- Design implication: a process-intelligence layer that only watches the visible queue will mislead; intake quality (exactly what the check card and intake notice measure) is the leading indicator. This is a genuine differentiation hook for InvoiceGuard: intake quality is already instrumented.

## R-E1. Local groundwork for Phase 2/5 (verified in the repo, 2026-12-03)
- The root app ALREADY keeps a real event log: `events` table (src/db.js) with ~40+ distinct event types written via logEvent across the invoice loop: report_uploaded, detected, repair_proposed, repair_issued, rejected, rejected_upload_retried, confirmed_uploaded, feed_result, feed_conflict, held, hold_released, stale_proposal_held, issued_manual, exported... (grep of logEvent call sites). Process discovery for the invoice-repair journey does NOT need invented events: the observed-facts layer exists.
- The loop's seller-event model (src/loop/events.js) is append-only, projections read events as evidence, and declarations are allowlisted per problem family (RESOLUTION_DECLARED only for UNMATCHED_DOCUMENT/BOOKS_GAP/DATA_MISMATCH; Amazon-state problems can never be declared away, only a newer file changes them). This is exactly the observed/derived separation Part 5 demands — already enforced in code.
- sfa office layer has its own append-only trails: log.jsonl, decisions.jsonl, signoffs.jsonl per client (workspace format), case-state/audit-trail modules. Sources for multi-client operations analysis (Part 5 #7).

## R-B10. Onboarding and trial behaviour (feeds Part 7 guided onboarding)
- Capterra analysis of 1,700+ verified reviews (8,000+ sentiment points, 2026-04-01): ease of use is the most-discussed topic in accounting software reviews — ahead of features, support, price; setup is the #1 pain point and dissatisfaction with it GROWS with company size (38% negative solo -> 50% established SMB); top-rated tools share clean dashboards, plain-language labels, guided setup, contextual help. MEDIUM-HIGH (large review corpus, method stated). https://www.capterra.com/resources/simple-accounting-software/
- ProfitBooks practitioner piece (2026-04-09, vendor blog): trial abandonment is silent ("people don't cancel, they abandon"); cited figures — 85% abandonment in complex SMB software, 67% quit over too many steps, median trial-to-paid 16% for Finance & Accounting SaaS vs 25% average — are vendor-quoted industry numbers, treat as directional. Recurring failure scenarios: dashboard freeze (12 menu items on first run), opening-balance fear (user does not know the numbers and fears breaking things), tax-setup wall. LOW-MEDIUM. https://profitbooks.net/why-small-business-owners-drop-off-during-accounting-software-trials/
- Design implication: guided onboarding must (1) not require knowledge the user may not have (opening balances, exact figures), (2) deliver a first real result before asking for setup depth, (3) use plain accounting language, contextual help. InvoiceGuard already opens a file with no account at all — that is a structural onboarding advantage over every cited failure mode.

## R-B11. Trust = show your workings (the strongest signal for InvoiceGuard's design)
- AccountingWEB interview with Sage CEO Steve Hare (2026-05-06): adoption lives or dies on whether finance teams can inspect, verify and trust outputs; "you can't outsource your personal accountability"; cited conference research: 71% of finance leaders would reject an AI system that cannot explain its outputs even at 99% accuracy; useful AI is "boring" (PO matching, payment checks, reconciliations, close); pricing expectation: predictable subscription, not pure consumption. MEDIUM (trade press interview; the 71% is vendor conference research, treat the number as directional, the stance as well-evidenced). https://www.accountingweb.co.uk/tech/accounting-software/sage-ceo-accountants-wont-trust-black-box-ai
- Design implication: every number must trace to a cited source line (already the product's core rule) — this is not a nice-to-have, it is the purchase criterion for the exact target users. Recommendations must carry their evidence and limits (Part 5's observed/derived/prediction/recommendation split matches this demand exactly).

## R-B12. What drives selection and daily satisfaction (retention)
- Agile Market Intelligence 2025 Accounting Tech Review (700+ AU accountants/bookkeepers surveyed, 400+ open-text comments analysed, 2025-04..08, reported 2025-09-27): features/functionality 47% of feedback, pricing/value 27%, UX 12%; functionality drives selection even over price; complex interfaces and unintuitive workflows dominate negative feedback and are linked to training costs and user resistance; clear error messaging and guided workflows are explicitly requested improvements. MEDIUM (survey house, method stated, AU-only). https://agilemarketintelligence.com.au/news/accountants-demand-better-pricing-reliable-functionality-and-intuitive-user-experience-from-tech-platforms
