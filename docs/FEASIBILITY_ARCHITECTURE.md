# CaptiveStack — Feasibility Study Architecture (Phase 4)

**Status:** Core state schema, 12-specialist DAG, revision loops, and governance controls implemented in `drizzle/0007_workspace_retention_feasibility.sql` and `src/lib/server/agents/feasibility-orchestrator.ts`. Prospective actuarial & financial engines are scheduled for Phase 6.

---

## 1. Architectural Principle: Dynamic Lead Consultant Orchestration (Not a Fixed Prompt Chain)

A captive insurance feasibility study cannot be produced reliably by a linear sequence of independent prompts generating report sections. Assumptions in one domain (e.g., an actuarial loss development factor or a domicile minimum capital rule) directly invalidate downstream calculations (reinsurance attachment, collateral requirements, and multi-year cash flows).

CaptiveStack implements a **Lead Captive Consultant Orchestrator** backed by a persistent, resumable Directed Acyclic Graph (DAG) stored in Cloudflare D1:

```mermaid
flowchart TD
    Lead["Lead Captive Consultant (Orchestrator)"]
    Cov["1. Insurance Coverage Analysis"]
    Claims["2. Claims & Exposure Analysis"]
    Struct["3. Captive Structuring"]
    ActRes["4. Actuarial Research"]
    ActMod["5. Actuarial Modelling"]
    ActRev["6. Independent Actuarial Methodology Review"]
    Reins["7. Reinsurance & Fronting"]
    Reg["8. Regulatory & Domicile Research"]
    Tax["9. Tax & Accounting"]
    Cap["10. Capital & Financing"]
    Fin["11. Financial Modelling"]
    IndRev["12. Independent Overall Feasibility Review"]

    Cov --> Claims
    Cov --> Struct
    Claims --> Struct
    Claims --> ActRes
    ActRes --> ActMod
    Struct --> ActMod
    ActMod --> ActRev
    Struct --> Reins
    ActMod --> Reins
    Struct --> Reg
    Struct --> Tax
    Reg --> Tax
    Reins --> Cap
    Reg --> Cap
    ActRev --> Fin
    Reins --> Fin
    Cap --> Fin
    Tax --> Fin
    Fin --> IndRev

    IndRev -. "Challenge / Revision Request" .-> Lead
    Lead -. "Invalidate Downstream & Re-run" .-> Struct
```

---

## 2. Separation of AI Reasoning from Deterministic Calculation Services

| Specialist Capability | AI Agent Responsibility | Deterministic Calculation / Data Service | Operational Status |
| :--- | :--- | :--- | :--- |
| 1. Insurance Coverage Analysis | Extract policy terms, endorsements, exclusions, and source citations | `src/lib/server/reconciliation/program.ts` (package allocation, conflict detection, idempotent canonical rebuild) | **Operational** |
| 2. Claims & Exposure Analysis | Parse unstructured PDF loss runs when CSV unavailable; flag qualitative anomalies | `src/lib/server/analytics/claims.ts` & `data-quality-gate.ts` (deduplication, LOB normalization, earned LR) | **Operational** |
| 3. Captive Structuring | Compare all 7 risk-financing pathways; propose candidate retention hypotheses | `src/lib/server/analytics/retention-model.ts` (retrospective historical slicing & aggregate stop-loss math) | **Operational** |
| 4. Actuarial Research | Propose credibility weights, LDF selections, and trend assumptions with literature rationale | Prospective Actuarial Service (Phase 6) | Planned (Phase 6) |
| 5. Actuarial Modelling | Interpret fitted frequency/severity distributions and tail quantiles | Stochastic Simulation Engine (Phase 6) | Planned (Phase 6) |
| 6. Independent Actuarial Methodology Review | Cross-provider audit of actuarial assumptions, censoring handling, and tail risk | Deterministic Actuarial Sanity Checks (Phase 6) | Planned (Phase 6) |
| 7. Reinsurance & Fronting | Structure excess towers, fronting mechanics, and collateral options | Reinsurance Layer Pricing Input Registry (Phase 6) | Planned (Phase 6) |
| 8. Regulatory & Domicile Research | Compare domicile licensing, statutory capital, and permitted lines with statutory citations | Domicile Statute Registry (Phase 6) | Planned (Phase 6) |
| 9. Tax & Accounting | Flag jurisdiction-specific tax deductibility and GAAP/IFRS consolidation issues for CPA review | Tax Citation Registry (Phase 6) | Planned (Phase 6) |
| 10. Capital & Financing | Evaluate LOC fees, surplus notes, parent guarantees, and liquidity stress | Capital Adequacy & Collateral Engine (Phase 6) | Planned (Phase 6) |
| 11. Financial Modelling | Explain 5- and 10-year pro forma financial statements and comparative TCOR | Deterministic Pro Forma & TCOR Engine (Phase 6) | Planned (Phase 6) |
| 12. Independent Overall Feasibility Review | Cross-provider challenge of contradictions, unsupported estimates, and gate compliance | Cross-Study Consistency Checker | **Operational (Preliminary)** |

---

## 3. Persistent Study State, Revision Loops & Resumable Execution

Implemented in `drizzle/0007_workspace_retention_feasibility.sql` and `src/lib/server/agents/feasibility-orchestrator.ts`:

- **`feasibility_studies`**: Tracks `study_version`, `current_stage`, `status` (`Active | Paused | AwaitingInput | Completed`), and `lead_summary`.
- **`study_task_nodes`**: Persists every specialist node's `status` (`Pending | Ready | InProgress | Completed | NeedsRevision | Blocked`), `depends_on_json`, versioned `input_snapshot_json` and `output_finding_json`, `revision_count`, and `revision_feedback`.
- **`study_assumptions`**: Central registry of material and non-material assumptions with `source_type` (`VERIFIED_FACT | DETERMINISTIC_CALC | CONSULTANT_INPUT | AI_HYPOTHESIS`) and verification status.
- **Dynamic Revision Invalidation (`requestSpecialistTaskRevision`)**: When the Lead Consultant, Independent Reviewer, or a Human Professional Reviewer challenges a node, that node transitions to `NeedsRevision`, `revision_count` increments, and **every transitive downstream dependent node** is automatically reset to `Pending` until the revised upstream output is re-verified.
- **Professional Review Invalidation (`invalidateApprovedReviewsOnMaterialChange`)**: Whenever a material assumption in `study_assumptions` changes or a specialist revision is requested, any prior `Approved` or `ApprovedWithQualifications` records in `professional_reviews` are deterministically transitioned to `Invalidated` with an `invalidated_at` timestamp and `invalidation_reason`.

---

## 4. Provisional Hybrid Model Assignments

| Role | Provisional Default Provider / Model | Rationale |
| :--- | :--- | :--- |
| Document Extraction (`insurance_coverage`, `claims_analysis`) | Local `ollama/qwen2.5:14b` (with authorized `openai/gpt-6.3-astra` fallback) | Zero-cost local extraction with deterministic schema validation; cloud fallback strictly gated by engagement data-processing authorization |
| Captive Structuring & Lead Consultant (`captive_structuring`, `lead_captive_consultant`) | `openai/gpt-6.3-astra` (`reasoningEffort: 'high'`) | Demonstrated highest factual fidelity, zero gate violations, and strongest multi-line reasoning in frontier benchmark |
| Independent AI Review (`independent_review`) | `gemini/gemini-3.8-flash` (`reasoningEffort: 'high'`) | Cross-provider independence prevents single-model blind spots |
| Numerical Calculations | Deterministic TypeScript / Python Engines | Zero LLM arithmetic; 100% reproducible and auditable |
