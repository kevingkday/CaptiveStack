# CaptiveStack — Actuarial Research Agent (`ACTUARIAL_RESEARCH_AGENT.md`)

**Module:** `src/lib/server/agents/actuarial-research.ts`  
**Persistence:** `research_artifacts` table (`drizzle/0008_autonomous_actuarial_feasibility.sql`)  
**Confidentiality Guard:** `sanitizeExternalResearchQuery()` in `src/lib/server/security/guards.ts`

---

## 1. Capabilities & External Search Integration

The Actuarial Research Agent investigates existing and newly proposed insurance risks (such as Prize Indemnity or specialized commercial lines) to establish defensible benchmark ranges, exposure definitions, and uncertainty bounds:

- Supports live external web search via **SERPAPI** when `SERPAPI_API_KEY` is configured (and extensible to Firecrawl document extraction), falling back transparently to structured literature synthesis with explicit `evidenceGaps` when search keys are absent.
- Every outbound query is passed through `sanitizeExternalResearchQuery()`, which deterministically strips client names, policy numbers, claim numbers, email addresses, FEIN/SSN patterns, and phone numbers **before** any external HTTP request is sent.

---

## 2. Structured Artifact Provenance (`research_artifacts`)

Every persisted research finding records:
- `query_sanitized`, `source_title`, `source_url`, `publication_date`, `retrieval_date`, `supporting_excerpt`, `population_basis`, `geographic_applicability`, `methodological_limitations`, `credibility_rating` (`High | Medium | Low`), and `linked_assumption_id`.

---

## 3. Epistemic Boundaries

1. **No Conflation with Client Empirical Data:** Every proposed parameter range is tagged `EXTERNAL_BENCHMARK` or `AI_HYPOTHESIS` — never `OBSERVED_EMPIRICAL`.
2. **Population Mismatch Disclosure:** Explicitly documents how external benchmark populations (e.g., general amateur golf statistics vs. specific charity tournament skill distributions) differ from the target insured population.
3. **Zero Fabricated URLs:** When no live search snippet supplies a URL, the agent is prohibited from inventing links and flags the gap for consultant/actuary verification.
