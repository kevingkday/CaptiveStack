# CaptiveStack — Independent Actuarial Methodology Review (`ACTUARIAL_METHODOLOGY_REVIEW.md`)

**Module:** `src/lib/server/agents/actuarial-methodology-review.ts`  
**Persistence:** `methodology_reviews` table (`drizzle/0008_autonomous_actuarial_feasibility.sql`)  
**Default Model:** Cross-provider frontier reviewer (`gemini/gemini-3.8-flash` with `reasoningEffort: 'high'`, configurable in `agent_configs`)

---

## 1. Mandatory 15-Dimension Audit

Every review must independently evaluate and document all 15 dimensions:
1. Data completeness
2. Exposure definitions
3. Claim frequency methodology
4. Severity methodology
5. Distribution selection
6. Censoring and truncation
7. Loss development / IBNR
8. Trend assumptions
9. Credibility
10. Parameter uncertainty
11. Tail risk
12. Dependence between risks
13. Retention calculations
14. Simulation results
15. Sensitivity analysis

---

## 2. Anti-Rubber-Stamp Validation & Revision Loops

- `validateMethodologyReviewOutput()` enforces at runtime that `specificFindings` and `recommendedCorrectiveActions` are non-empty — preventing superficial "looks reasonable" general agreement.
- When `requiresRevisionCycle: true`, the Lead Captive Consultant's `challenge_and_revise_task` tool increments `study_runs.revision_count` (bounded by `max_revisions`), resets downstream dependent nodes, and routes objections back to the Actuarial Modelling Agent.

---

## 3. Strict Separation from Formal Human Actuarial Approval

- AI methodology review verdicts (`ACCEPTABLE_WITH_QUALIFICATIONS`, `REVISIONS_REQUIRED`, `METHODOLOGICALLY_UNSOUND`) are stored in `methodology_reviews` and **never** write to `professional_reviews`.
- Formal human actuarial approval (`professional_reviews` with `professionalRole = 'CasualtyActuary'` and `reviewStatus = 'Approved' | 'ApprovedWithQualifications'`) is gated server-side by `canIssueFormalActuarialApproval()` (`src/lib/server/security/guards.ts`), requiring `credentialVerified === true` and a recognized actuarial designation (`FCAS`, `ACAS`, `FCIA`, `ACIA`, `FIA`, `FSA`, `ASA`, `MAAA`).
