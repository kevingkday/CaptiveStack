# CaptiveStack — Workspace UI, Validation Fixes & Staging Review Summary

**Prepared for:** Staging Review (NOT deployed to production)  
**Benchmark Data Preserved:** All original synthetic datasets, ground truth, baseline, remediated, model-comparison, and frontier reasoning reports under `tests/e2e-benchmark/` remain untouched.

---

## 1. Phase 1 — Final Preliminary Assessment Corrections

| Correction | Implementation | Verification |
| :--- | :--- | :--- |
| **Package Policy Reconciliation** | Added `premium_allocation_type` (`standalone \| package_total \| coverage_allocated \| unallocated`) and `package_policy_number` to `insurance_policies` (`drizzle/0007`). Updated `src/lib/server/reconciliation/program.ts` to deterministically detect shared-policy-number and combined-sum package totals (e.g., `$230,000` Equipment + Property package vs. `$92,000` Broker Submission entry), hold unconfirmed secondary lines as `unallocated` so total premium is never double-counted, and log a `High` severity `package_premium_mismatch` conflict. | Automated tests + `reconciliation/program.ts` |
| **Suitability Completeness** | Updated `validateLeadSuitabilityOutput` (`src/lib/server/agents/validation.ts`) to require every canonical coverage in `context.canonicalPolicies` to appear in `riskLayerAssessments`, rejecting incomplete outputs that silently omit coverage lines. | `phase3-workspace-retention.test.ts` |
| **Separated Recommendation Structure** | Added `recommendationStructure` to `LEAD_SUITABILITY_SCHEMA`, `suitability_decisions.recommendation_structure_json`, and `preliminary-suitability.ts` report generator, explicitly separating: (1) Current recommended arrangement, (2) Potential risk-financing opportunities, (3) Candidate retention scenarios (marked preliminary hypotheses), (4) Further feasibility recommendation (`RECOMMENDED \| CONDITIONAL \| NOT_RECOMMENDED \| DEFERRED`), and (5) Conditions required before proceeding. | `phase3-workspace-retention.test.ts` + live UI |
| **Provisional Hybrid Default Model Config** | Updated `AGENT_CATALOG` (`src/lib/server/agents/registry.ts`): `insurance_coverage` & `claims_analysis` → local `ollama/qwen2.5:14b` (with authorized `gpt-6.3-astra` fallback), `captive_structuring` & `lead_captive_consultant` → `openai/gpt-6.3-astra` (`reasoningEffort: 'high'`), `independent_review` → `gemini/gemini-3.8-flash` (`high`). All `agent_configs` DB overrides remain preserved for admin customization. | `phase2-agents-claims.test.ts` & `phase3-workspace-retention.test.ts` |

---

## 2. Phases 2 & 3 — Client, Consultant & Professional Reviewer Workspace UI

Implemented across `src/routes/workspace/[engagementId]/+page.server.ts`, `src/routes/workspace/[engagementId]/+page.svelte`, `src/lib/server/workspace/progression.ts`, and `src/routes/api/engagements/[engagementId]/report/+server.ts`:

- **Plain-English Client Workspace (`?view=client`)**:
  - **Zero technical AI plumbing**: Model IDs, JSON, token counts, prompts, and `agent_tasks` are stripped server-side for Client View (technical controls remain isolated in `/admin/agents`).
  - **9-Stage Engagement Roadmap**: Displays real statuses (`Complete`, `In Progress`, `Qualified`, `Awaiting Information`, `Blocked`, `Pending`) with Stage 6 (*Financial feasibility*) explicitly labeled **Not Yet Operational**.
  - **Automated Execution**: Primary **Start Assessment** button (with Pause & Resume/Retry) orchestrates document processing, reconciliation, claims analytics, preliminary suitability, and independent review automatically.
  - **Live Activity Feed**: Generated strictly from persisted `engagement_activity_events` records.
  - **Actionable Outstanding Questions**: Displays what is needed, why, what it affects, whether the engagement can continue without it, and inline controls to save an answer, upload a supporting document, or mark unavailable.
  - **Insurance Program & Claims Experience**: Clean coverage table with expandable citations/endorsements, policy-year and coverage-line visual bar charts, and strict distinction between complete vs. matched-period historical loss ratios.
  - **Captive Suitability & Interactive Risk Retention**: Plain-English coverage classifications with expandable rationale + interactive retrospective retention scenario builder and comparison table.
  - **Report Access**: In-workspace readable preview + downloadable Markdown report (`/api/engagements/[engagementId]/report?download=1`) + Print/PDF, clearly labeled *Preliminary Draft*, *AI-Reviewed Draft*, or *Professionally Reviewed*.
- **Role-Based Access Control (RBAC)**:
  - **Client (`AssociationMember`, `AssociationAdministrator`)**: Client View only.
  - **Consultant (`Admin`, `CaptiveStackAdministrator`)**: Full Consultant Workbench with Document Reconciliation Conflict resolution, Study Assumptions Registry, and the 12-specialist Feasibility Task Graph.
  - **Professional Reviewer (`AdviserReviewer`, `Admin`)**: Dedicated Professional Review interface separate from AI Independent Review, with authorized `professional_reviews` sign-off controls and **automatic invalidation** (`Invalidated` + timestamp + reason) whenever a material assumption changes or a specialist revision is requested.

---

## 3. Verified Staging Screenshots (`docs/screenshots/`)

Captured against a local isolated Cloudflare Pages preview (`wrangler pages dev --persist-to .wrangler/staging-preview-state`) seeded with the synthetic client **Pacific Ridge Civil Infrastructure Ltd.**:

1. `docs/screenshots/01_client_overview_desktop.png` — Client View Overview, 9-stage Roadmap, KPIs (`$952,500`, `330` claims), and Live Activity (1440×900)
2. `docs/screenshots/02_claims_experience_desktop.png` — Claims Experience KPIs (`75.3%` complete LR), Policy Year & Coverage Line charts (1440×900)
3. `docs/screenshots/03_captive_suitability_desktop.png` — Separated Preliminary Conclusions & plain-English Coverage Suitability cards (1440×900)
4. `docs/screenshots/04_risk_retention_desktop.png` — Interactive Risk Retention Modelling tab with retrospective disclaimer & 2 scenarios (1440×900)
5. `docs/screenshots/05_consultant_workbench_desktop.png` — Consultant Workbench with Reconciliation Conflicts, Study Assumptions Registry & 12-node Specialist Task Graph (1440×900)
6. `docs/screenshots/06_professional_review_desktop.png` — Professional Reviewer interface with Governance banner, Review Determination form & Audit Trail (1440×900)
7. `docs/screenshots/07_client_overview_mobile.png` — Mobile Client View (390×844) confirming responsive layout with zero horizontal overflow

---

## 4. Regression & Build Verification

- **`npm test`**: **106 / 106 tests passing** across 37 suites (including SQLite integration tests in `src/lib/server/phase3-workspace-retention.test.ts` verifying package `$92k` double-count prevention, automatic professional review invalidation, and Captive Structuring Agent retention comparisons).
- **`npm run check`**: **0 errors, 0 warnings** (`svelte-check`).
- **`npm run build`**: **Succeeded** (`@sveltejs/adapter-cloudflare`).
- **Wrangler D1 Migrations**: All 8 migrations (`0000`–`0007_workspace_retention_feasibility.sql`) applied cleanly to local D1 SQLite.
- **Runtime Defect Caught & Fixed During Staging Verification**: Added missing reverse Drizzle ORM `one(engagements, ...)` relations on child tables in `src/lib/server/db/schema.ts` after local Cloudflare Worker preview surfaced an HTTP 500 on relational `with: { ... }` queries.

---

## 5. Remaining Technical, Actuarial & Commercial Limitations

1. **Prospective Actuarial Engine Not Yet Operational (Phase 6A)**: Current Risk Retention Modelling is strictly retrospective historical slicing (`RETROSPECTIVE_HISTORICAL_ONLY`). It does not yet apply loss development factors (LDF/IBNR), inflation trend, exposure on-leveling, or Monte Carlo stochastic simulation.
2. **No Market Reinsurance / Fronting Pricing or Domicile Capital Calculations Yet (Phase 6B–C)**: Reinsurance attachment pricing, fronting fees, bank LOC collateral charges, and multi-year pro forma TCOR projections require Phase 6 calculation services plus real market/actuarial inputs.
3. **Synchronous Request Execution Limits on Large Document Batches**: `startAssessment` currently executes within a single Pages Worker request; engagements with 10+ large PDFs should move to Cloudflare Queues / Workflows in a subsequent infrastructure hardening step so long-running extraction cannot hit Worker wall-clock timeouts.
4. **Professional Sign-Off Required Before Commercial Decisions**: All AI-generated suitability narratives and retrospective retention slices remain preliminary decision-support drafts until independently reviewed and signed off by a qualified casualty actuary, licensed commercial insurance broker, captive manager, and legal/tax counsel.
