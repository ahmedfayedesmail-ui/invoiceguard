# Enterprise Process-Mining Platforms: Celonis, Oracle, SAP Signavio, UiPath, Apromore

Research date: December 3, 2026. Public web sources only. Every claim carries a source and a confidence tag:

- **(official)** — vendor's own page or documentation, read in full, accessed 2026-12-03 unless a page date is shown
- **(press)** — independent press or analyst-style coverage, read in full
- **(aggregator)** — pricing/reseller benchmark sites; treat as directional, not vendor-confirmed
- **(snippet)** — search-result highlight only; the page was NOT read. Lowest confidence.

## One-paragraph answer

Celonis, SAP Signavio, UiPath Process Mining and Apromore are all full-spectrum process-mining platforms covering the ten capability areas asked about, differing mainly in ecosystem anchor, depth, and pricing mechanics. **Oracle is the outlier: there is no Oracle-branded, first-party process-mining platform on the public record.** Oracle's process-mining story is a partnership — since April 2026 the Celonis Process Intelligence Platform deploys on Oracle Cloud Infrastructure for Oracle Fusion customers (press, high confidence). Oracle's own "Process Automation" product on OCI is BPMN workflow automation, not process mining. Pricing is public in meaningful detail only for UiPath (row-based consumption); Celonis and Signavio are quote-only with aggregator benchmarks; Apromore is annual-subscription quote with a free research/education edition.

## Capability comparison (all five)

Legend: Y = present and documented on a source read in full; (plan) = gated to a higher plan; — = not found in sources read.

| Capability | Celonis | SAP Signavio | UiPath | Apromore | Oracle |
|---|---|---|---|---|---|
| Process discovery | Y | Y | Y | Y | no first-party tool |
| Conformance checking | Y | Y (Process Atoms) | Y | Y | — |
| Variant analysis | Y | Y | Y | Y | — |
| Bottleneck analysis | Y | Y | Y | Y | — |
| Root-cause analysis | Y | Y (AI-assisted) | Y | Y (AI-driven) | — |
| Rework detection | Y | partial (inefficiency/issue metrics; rework not named on the page read) | Y (loop gateways model rework paths) | Y (rework filters; named in listings) | — |
| Predictive monitoring | Y (specialized foundation models) | — (not found on pages read) | — (not found on pages read) | Y (predictive + prescriptive monitoring) | — |
| Simulation / what-if | Y | Y (data-driven, on event logs or BPMN) | Y (Enterprise plan only) | Y (roundtrip simulation from logs) | — |
| Event-log import | Y (prebuilt connectors, Data Core) | Y (SAP + non-SAP connectors, SAP BTP data management) | Y (CData Sync, Theobald Xtract, direct connection, DataUploader) | Y (connectors + ETL pipelines; CSV/XES upload) | — |
| Auto data mapping | Y (object-centric data model; Apollo AI assists builds) | Y ("automated, advanced process data extraction... typically within hours") | partial (app templates per source system; custom sources need transformation work) | Y (log importer auto-tags column types) | — |

Sources for the grid: Celonis platform and process-mining topic pages (official); Signavio Process Intelligence page (official); UiPath Process Mining docs: main use cases, process mining types, feature availability, unified pricing (official); Apromore product, key-features pages and documentation quickstart (official), AWS Marketplace listing (official vendor listing).

## Vendor findings

### Celonis (Process Intelligence Platform)

- **What it is:** Market-defining pure-play platform, now organized around the "Context Model" — a living, system-agnostic representation of the business — with an Analyze / Design / Operate toolchain and an AI assistant layer (Celonis Apollo) that builds context models and analyses from natural-language instructions (official).
- **Capabilities:** Full grid coverage, including object-centric process mining (analyzing one invoice across Oracle or SAP and its related objects), conformance, benchmarking, simulation, and an app marketplace of prebuilt connectors, analyses and automations (official).
- **Who it serves:** Large enterprises; "more than 1,400 companies" including Fortune 500s; named examples Deutsche Telekom (P2P) and Sysmex (AR) (official).
- **Specialist needs:** Steeper learning curve for nontechnical users than no-code rivals (press: TechTarget, 2025-11-20). Enterprise-wide licensing can be cost-prohibitive for smaller organizations (same source).
- **Pricing shape:** No public price list; own pricing page lists no prices; AWS Marketplace sells 12- and 36-month contracts via private offer (press: CIOPages, 2026-11-05). Aggregator benchmarks: list $150K–$250K/yr for one process domain, $800K–$2M for 5+ domains, negotiated discounts 30–48%; connectors reportedly $10K–$30K each per year (aggregator: isvcosell, 2026-09-13). Vendr's buyer-data median is $12,775/yr with a $6K–$130K range — a very different picture that likely reflects small/entry contracts; treat both as aggregator-sourced (aggregator: Vendr, 2025). These two aggregators disagree by an order of magnitude; the conflict is recorded, not averaged.
- **Corporate events:** May 12, 2026: launched Context Model and agreed to acquire Ikigai Labs (simulation/forecasting) (press: CIOPages citing Celonis press release). In antitrust litigation with SAP; trial scheduled September 13, 2027 per SAP's half-year report (press: CIOPages citing SAP 6-K, high confidence).

### Oracle (no first-party platform — partnership story)

- **Finding:** No Oracle-branded process-mining platform appears in Oracle's own documentation or news, in CIOPages' 8-vendor buyer guide (2026-03-26, press), or in CIOPages' 2026 market overview. Oracle's own searches return BPM/workflow products (OCI Process Automation, BPM Suite) which are process *execution*, not mining (official docs, snippet-level for BPM Suite pages).
- **What Oracle customers actually use:** Since April 2026, the Celonis Process Intelligence Platform deploys on Oracle Cloud Infrastructure, with an existing integration into Oracle Fusion Cloud Applications, aimed at Fusion customers and ERP migrations (press: ERP Today, 2026-04-16; corroborated by CIOPages citing the Celonis press release of April 10, 2026).
- **Contradictory evidence, flagged:** A consulting-partner blog (Forsys, 2026-08-19) refers to "Oracle's process mining tools" analyzing Fusion event logs (snippet). This is partner marketing, not an Oracle product page, and no Oracle first-party page corroborates it. Treat as unverified.
- **Pricing shape:** N/A for first-party. Celonis-on-OCI pricing follows Celonis's quote model above.
- **Confidence:** High that no generally available Oracle first-party process-mining product exists as of 2026-12-03; based on absence across Oracle's own domain plus two independent market surveys. Absence-of-evidence findings always carry residual risk of a niche or newly announced SKU.

### SAP Signavio (Process Intelligence, in the Process Transformation Suite)

- **What it is:** SAP's process-mining layer, sold standalone and bundled into RISE with SAP; positions as "#1 for SAP and non-SAP systems" with same-day insights after connecting an SAP system (official).
- **Capabilities:** Instant analysis with preconfigured metrics and "1,000+ typical issues" detection; AI-assisted root cause; drill-down benchmarking against industry peers; cross-process dependency detection; data-driven simulation on event logs or BPMN models; conformance via reusable "Process Atoms" business rules; actions via SAP Build Process Automation or third-party RPA; object-based data models linking events across objects (official page; object-based models also in SAP's Feature Scope Description, 2026-09-28, cited by CIOPages, press). Predictive monitoring was not found on the pages read.
- **Who it serves:** SAP-centric enterprises running or moving to S/4HANA; also non-SAP landscapes. Named customers on the page: Bosch Rexroth, Hochland, Hilti (official).
- **Specialist needs:** Tailored analyses use SAP Signavio's SIGNAL query language (official) — a specialist skill. Typically requires a high level of technical expertise; higher implementation and subscription costs rule it out for many smaller organizations (press: TechTarget, 2025-11-20). A tiered entry ("base capabilities" for quick insights vs "advanced capabilities") eases first contact (official).
- **Pricing shape:** Quote-only, 30-day free trial (official pricing page). Packaging: included in RISE with SAP; SAP also sells a cheaper RISE package without Signavio (press: CIOPages citing Bundeskartellamt findings, 2026-07-30, high confidence). Aggregator benchmarks: Process Intelligence $75K–$150K/yr starting for SAP customers; full suite $100K–$300K mid-enterprise, $300K–$800K large deployments; 30–60% discounts via SAP EA/RISE bundling (aggregator: isvcosell, 2026-09-13).
- **Corporate events:** Named Gartner Magic Quadrant Leader for the 4th year in the 2026 MQ for Process Intelligence Platforms (official page claim; the MQ itself not read). Celonis's antitrust suit against SAP concerns Signavio's sale and SAP data access (press, above).

### UiPath (Process Mining / Process Intelligence in Automation Cloud, with Maestro)

- **What it is:** Process mining inside an automation platform: mining identifies opportunities, UiPath RPA/agentic orchestration (Maestro, GA 2025-04-30) acts on them. Sold as "Process Intelligence" combining Process Mining + Task Mining (official).
- **Capabilities:** Discovery via directly-follows graphs, Discover models (parallel/XOR/loop semantics — loops explicitly model rework paths), or imported BPMN 2.0 models; root-cause analysis; KPI and conformance monitoring; bottleneck/inefficiency detection; simulation ("test process changes before implementation", Enterprise plan only); task mining combined with process data in one app; automation-opportunity scoring with ROI measurement (official docs + product page). Predictive monitoring not found on pages read.
- **Who it serves:** Automation-focused enterprises, especially existing UiPath RPA customers; native extraction for SAP, Oracle, Salesforce, ServiceNow and Workday (press: CIOPages buyer guide quoting UiPath). Everest Group PEAK Matrix Leader 5 years running (press: TechTarget, 2025-11-20).
- **Specialist needs:** Loading external data via extractors (CData, Theobald Xtract Universal, Integration Service) is Enterprise-plan only (official unified-pricing page). Custom sources need data-transformation work; real-time capabilities rated slightly below other products, and the platform suits automation-centric buyers more than standalone mining (press: TechTarget). Per UiPath's own use-case docs, the headline scenarios all presume UiPath automation in the loop.
- **Pricing shape (most transparent of the five):** Row-based consumption. Unified Pricing: first load charges 1,600 Platform Units for 1 million rows over 12 months, then adjusted to peak capacity; requires Standard or Enterprise platform plan; not on the Community plan; Maestro-generated data is free up to 10K rows when combined with external data (official unified-pricing page, high confidence). Flex plan alternative: 8,000 AI Units for 1M rows with minimum license floors (press: CIOPages citing UiPath docs). Aggregator benchmarks: standalone $50K–$200K/yr; 50–70% bundling discounts for large UiPath customers (aggregator: isvcosell).
- **Note:** UiPath also publishes a Flex licensing page; only the Unified Pricing page was read in full. The Flex figures are via CIOPages (press) citing that page.

### Apromore

- **What it is:** No-code process intelligence platform built on an open-source engine with academic roots (University of Melbourne / University of Tartu research lineage). Salesforce announced its acquisition on 2025-10-09 and completed it 2025-11-03; Salesforce framed it as accelerating agentic process automation (press: CIOPages citing Salesforce press release, high confidence).
- **Capabilities:** The broadest checkbox coverage relative to size: discovery to process maps and BPMN models with dynamic view switching; performance overlays (frequency/duration/cost); visual no-code filtering incl. rework-degree and variant filters; KPI + AI-driven root-cause analysis; conformance checking against BPMN models; Compliance Center (controls linked to logs, automated control testing); task mining; roundtrip simulation (auto-discover BPMN + simulation parameters from a log) and what-if scenarios; predictive and prescriptive monitoring; Copilot conversational assistant; connectors + ETL pipelines; log importer auto-tags column types (official pages and documentation; predictive/prescriptive monitoring confirmed on the AWS Marketplace listing, official vendor listing).
- **Who it serves:** Business analysts and managers directly (no-code positioning); mid-size organizations; also a free edition for research and education (official product page). Named Gartner MQ Leader three consecutive years (press: TechTarget, 2025-11-20).
- **Specialist needs:** Lowest specialist barrier of the five by design. Caution: open-source origins mean a thinner enterprise-consulting ecosystem, and could be a concern for stringent-compliance industries (press: TechTarget). Post-acquisition, roadmap and packaging changes under Salesforce are a watch item.
- **Pricing shape:** Annual subscription, quote-based; fully maintained SaaS Enterprise Edition; free research/education version (official subscription and product pages). Aggregator benchmark: $30K–$80K/yr starting, lower discount headroom (aggregator: isvcosell). AWS Marketplace listing exists but shows no public dollar figure (official listing, read).

## Cross-cutting facts worth keeping

- Event-log minimum: case ID, activity name, timestamp per event; many application tables hold only current state, so extraction/joining work is the real deployment cost. Near-real-time large-volume extraction from ERPs is a genuine technical challenge (press: CIOPages citing Microsoft Learn and the Bundeskartellamt, high confidence).
- Standards: XES is IEEE 1849-2023; OCEL 2.0 (object-centric event logs, SQLite/XML/JSON) published March 2024 (press: CIOPages citing IEEE and arXiv, high confidence).
- Task mining of employees can trigger works-council co-determination rights (German Works Constitution Act §87 example) — legal/privacy review before recording (press: CIOPages citing the statute).
- Practical advice from the pricing benchmarks: model cost at year-three data volume, run the proof of value on your own data, and negotiate connector inclusion rather than per-connector fees (aggregator/press).

## Caveats and unknowns

- Oracle's "no first-party platform" conclusion is an absence-of-evidence finding across Oracle's domain and two independent surveys; a niche SKU could exist. The one contrary claim found is snippet-level partner marketing.
- All dollar figures for Celonis, Signavio, UiPath standalone, and Apromore are aggregator-sourced except UiPath's Platform Unit mechanics (official). Vendr and isvcosell disagree sharply on Celonis ($12.8K median vs $150K+ entry); likely different deal-size populations.
- Predictive monitoring for Signavio and UiPath is marked "not found on pages read", not "absent" — both vendors ship AI features that may include it under other names.
- Vendor Gartner/Everest claims are vendor-reported; the analyst reports themselves were not read.
- Dates: official pages carry no publication dates; all were accessed 2026-12-03.

## Sources

1. Celonis Platform page — https://www.celonis.com/platform (official, accessed 2026-12-03)
2. Celonis process-mining topic page — https://www.celonis.com/insights/topics/process-mining (official, accessed 2026-12-03)
3. SAP Signavio Process Intelligence — https://www.signavio.com/products/process-intelligence/ (official, accessed 2026-12-03)
4. SAP Signavio pricing (quote form) — https://www.signavio.com/pricing/ (official, accessed 2026-12-03)
5. UiPath Process Mining docs: main use cases, process mining types, feature availability, unified pricing — https://docs.uipath.com/process-mining/automation-cloud/latest/user-guide/ (official, accessed 2026-12-03)
6. UiPath Process Intelligence product page — https://www.uipath.com/product/maestro/process-intelligence (official, accessed 2026-12-03)
7. Apromore product and key-features pages — https://apromore.com/product, https://apromore.com/key-features (official, accessed 2026-12-03)
8. Apromore documentation quickstart — https://documentation.apromore.org/quickstart/ (official, accessed 2026-12-03)
9. Apromore subscription page — https://apromore.com/subscription (official, accessed 2026-12-03)
10. AWS Marketplace: Apromore — https://aws.amazon.com/marketplace/pp/prodview-er74ksgda7fxi (official vendor listing, accessed 2026-12-03)
11. CIOPages, "State of Play 2026: Process Mining" — https://www.ciopages.com/state-of-play/process-mining/2026 (press, published 2026-11-05; itself sourced to Salesforce, Celonis, SAP 6-K, Bundeskartellamt, IEEE, Microsoft Learn, UiPath docs)
12. CIOPages, "Process Mining & Process Intelligence Platforms: 8 Vendors Compared" — https://www.ciopages.com/buyer-guides/process-mining (press, published 2026-03-26)
13. TechTarget, "Process mining software comparison: What CIOs should look at" — https://www.techtarget.com/news/Process-mining-software-comparison-What-CIOs-should-look-at/848759/ (press, published 2025-11-20)
14. ERP Today, "Celonis Expands Oracle Partnership with OCI Deployment" — https://erp.today/celonis-expands-oracle-partnership-with-oci-deployment/ (press, published 2026-04-16)
15. Vendr Celonis marketplace page — https://www.vendr.com/marketplace/celonis (aggregator, 2025)
16. isvcosell, "Process Mining Pricing 2026" — https://www.isvcosell.com/benchmarks/blog/process-mining-platform-pricing-benchmark (aggregator, published 2026-09-13)
17. Forsys blog (Oracle automation; snippet-level only, page not read) — https://www.forsysinc.com/blog/oracle-business-process-automation-with-ai-studio/ (snippet, 2026-08-19)
