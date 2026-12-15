# CaptiveStack — Autonomous Feasibility & Durable Orchestration Architecture

**Milestone:** Autonomous Actuarial Analysis & Prospective Feasibility Modelling  
**Migration:** `drizzle/0008_autonomous_actuarial_feasibility.sql`  
**Core Modules:** `src/lib/server/workflow/durable-runner.ts`, `src/routes/api/engagements/[engagementId]/feasibility/{start,status}/+server.ts`

---

## 1. Durable Background Execution (Cloudflare + SvelteKit)

Long-running feasibility studies cannot be executed inside a single synchronous HTTP request on Cloudflare Pages (which imposes strict wall-clock/CPU limits and drops if the client closes the browser). CaptiveStack replaces synchronous study execution with a **DB-persisted Durable State Machine** designed for **Cloudflare Workflows / Queues + Cloudflare D1**:

- **Non-blocking Dispatch (`POST /api/engagements/[engagementId]/feasibility/start`):** Returns HTTP `202 Accepted` immediately with a `studyRunId`. The user may close the browser and return later without interrupting the active study.
- **Idempotent Checkpointing (`study_checkpoints`):** Every specialist step records an `idempotency_key`, `input_hash`, `output_json`, `duration_ms`, and `cost_usd`. Retrying a failed or interrupted step returns cached completed checkpoints without duplicate LLM spend.
- **Lifecycle Controls (`GET/POST /api/engagements/[engagementId]/feasibility/status`):** Supports `Queued`, `Running`, `WaitingForClient`, `Paused`, `Completed`, `Failed`, and `Cancelled` transitions, plus `recoverInterruptedStudyRuns()` to requeue stale-heartbeat runs after infrastructure interruptions.
- **Bounded Execution Budgets (`evaluateStudyBudget`):** Enforces `maxIterations`, `maxRevisions`, `budgetUsd`, and `maxDurationSec` before every checkpoint to prevent uncontrolled agent loops.

---

## 2. Dual Engagement Pathways

| Pathway | Entry Inputs | DAG Behavior | Shared Services |
| :--- | :--- | :--- | :--- |
| **Existing Insurance Program (`existing_program`)** | Policies, endorsements, historical premiums, claims loss runs, exposures, deductibles, client financials | Runs full historical coverage reconciliation, claims analytics, retrospective + prospective actuarial modelling | Python Actuarial Service (17 tools), `study_assumptions`, `professional_reviews` |
| **New Insurance Program (`new_program`)** | Risk description, coverage & eligibility, expected insured population, exposure units, policy limits, exclusions, volume estimates (`engagements.new_program_spec_json`) | Automatically skips historical-policy/loss-run prerequisites (`Skipped`) and starts directly at `actuarial_research` → `actuarial_modelling` (e.g., Binomial/Bernoulli) → `independent_actuarial_methodology_review` | Same Python Actuarial Service, `research_artifacts`, `study_assumptions`, `professional_reviews` |

---

## 3. Dynamic Lead Captive Consultant Orchestration

Rather than a static prompt chain, the Lead Captive Consultant operates through structured callable tools (`executeLeadConsultantTool`):
1. `create_specialist_task`: Dynamically adds new research or analysis nodes with explicit upstream dependencies in `study_task_nodes`.
2. `request_client_information`: Persists structured `missing_info_requests` and transitions the run to `WaitingForClient` when blocking.
3. `challenge_and_revise_task`: Increments revision counts (enforcing `maxRevisions`), resets transitive downstream nodes to `Pending`, and automatically invalidates any prior `Approved` `professional_reviews`.
4. `escalate_to_human_professional`: Logs an explicit human-judgment escalation when unresolved disagreements or budget/revision limits are reached.

---

## 4. Subsequent Implementation Plan (Post-Actuarial Feasibility Phases)

The next development milestone builds directly on the validated actuarial loss distributions and durable DAG without fabricating market quotes or regulatory statutes:

1. **Reinsurance & Fronting Module:** Structured market-indication intake (per-occurrence excess, aggregate stop-loss, fronting fees, collateral terms) strictly distinguishing `INDICATIVE_ASSUMPTION` from `BINDING_QUOTE`.
2. **Capital & Collateral Engine:** Risk-based capital sizing (95th/99th percentile minus funded loss pick), bank LOC fee / opportunity cost of capital, and parent balance-sheet liquidity impact.
3. **Comparative Total Cost of Risk (TCOR):** Deterministic apples-to-apples comparison across Traditional, Higher Deductible, Group Captive, Protected Cell, and Single-Parent Captive at Expected, 75th, and 95th percentile outcomes.
4. **Multi-Year Pro Forma Financial Statements:** 5-year and 10-year Income Statement, Balance Sheet, Cash Flow, and Solvency projections under Expected and Adverse stress cases.
5. **Regulatory & Domicile Analysis:** Version-dated domicile statute registry (minimum capital, premium-to-surplus ratios, licensing timelines) with verified regulatory citations.
6. **Group Captive Participation vs. New Captive Formation:** Member A/B fund risk-sharing mechanics vs. standalone formation budgets and governance timelines.
7. **Complete Feasibility Study Assembly:** Automated exportable feasibility package compiling reconciled program data, actuarial engine outputs, research citations, pro forma financials, methodology audit, and mandatory human professional sign-off blocks.
