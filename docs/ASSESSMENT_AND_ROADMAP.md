# CaptiveStack — Application Assessment & Development Roadmap

**Assessment Date:** December 12, 2026  
**Repository:** `kevingkday/CaptiveStack`  
**Live URL Audited:** `https://www.captivestack.com` (`https://captivestack.com` redirects via HTTP 301)  
**Scope:** Read-only codebase audit, live public route verification, architectural evaluation, gap analysis, and phased roadmap toward an AI-driven captive insurance consulting, suitability assessment, feasibility study, and ongoing management platform.

---

## Executive Summary

CaptiveStack is currently a **lead-generation, group-captive readiness funnel, and early-stage association intake web application** built on **SvelteKit 2 / Svelte 5**, **Tailwind CSS 3**, and **Cloudflare Pages + D1 (SQLite) via Drizzle ORM**. It has a clean marketing presence, a working 53-test unit suite, RBAC route guards for authenticated areas, an 11-step member survey form, a single-shot AI policy/loss-run extractor (`gpt-4o-mini`), and a client-side EVM capital reserve sandbox (`viem`).

However, CaptiveStack is **not yet an evidence-backed captive consulting, suitability, or feasibility platform**, and **critical security and data-isolation defects exist in the current production codebase** that must be remediated before onboarding real confidential client policies or loss runs:

1. **Critical Data Leaks & Unauthenticated Endpoints:**
   - The public homepage (`src/routes/+page.server.ts`) queries and serializes **all `users`, `projects`, `memberSurveys` (including full JSON payloads), `feasibilityAssessments` (including emails), and `capitalReserves`** to anonymous visitors (stripping only `passwordHash` and `token`).
   - Public routes `/feasibility` and `/capital` similarly return all D1 assessments, projects, and surveys to unauthenticated visitors; `/capital?/pledgeReserve` allows **unauthenticated writes** to `capital_reserves`.
   - `/api/documents/presigned-url`, `/api/documents/upload`, and `/api/extract-document` have **no authentication, authorization, or rate limiting**; `/api/extract-document` allows arbitrary `r2Key` reads if R2 is bound.
   - `/portal` and `/association/dashboard` lack tenant/organization scoping—authenticated users receive rows across all associations.
   - Session cookies are set with `secure: false` (`src/lib/server/auth/index.ts`).
2. **Storage & Document Processing Are Incomplete:**
   - Cloudflare R2 (`DOCUMENTS_BUCKET`) is **commented out** in `wrangler.toml`, and `/api/documents/download` is referenced in code but **does not exist**.
   - PDF/Excel extraction in `src/lib/server/extraction/audit.ts` decodes raw binary bytes via `TextDecoder('utf-8')` and regex rather than parsing compressed PDF streams or spreadsheets, and silently falls back to hardcoded demo numbers (`$425k` premium, `$685k` losses) when `OPENAI_API_KEY` is unset.
3. **Legacy AI & Heuristic Math:**
   - AI usage is limited to a single legacy `chat/completions` call to `gpt-4o-mini`.
   - Financial calculations are hardcoded linear rules of thumb (`78%` retained, `16%` expense, `45% * 2.5%` LOC savings) rather than deterministic actuarial or multi-structure financial modeling.

To achieve the target vision without discarding the existing SvelteKit + Cloudflare foundation, we recommend a **hybrid architecture**: keep SvelteKit on Cloudflare Pages for the web UI and BFF, enable Cloudflare R2 + Cloudflare Workflows for durable orchestration, and introduce a **dedicated Python Actuarial, Document Parsing & Multi-Agent Service** (via Cloudflare Containers or a managed Python container host) exposing validated deterministic calculation tools over **MCP**. For AI orchestration, we recommend a **model-independent router** led by **OpenAI GPT-6.3 Astra (`gpt-6.3-astra`)** via the Responses API (with cross-provider support for **Google Gemini 3.1 Pro / 3.8 Flash** via the Interactions API, **Anthropic Claude Opus 5.5 / Fable 5.2**, and local **Ollama** inference).

---

## Verification Scope & Limitations

- **Verified directly:** Full static inspection of all 85 tracked repository files, Drizzle schema and SQL migrations, `wrangler.toml`, `package.json`, uncommitted working-tree changes (`src/hooks.server.ts`, `src/routes/+layout.svelte`, `static/robots.txt`, tests), local execution of `npm test` (53/53 tests passing), and read-only HTTP status checks against `https://www.captivestack.com`.
- **Verified externally (as of December 12, 2026):** Current model availability and API specifications for OpenAI (`gpt-6.3-astra`, `gpt-6.2-sol`, `gpt-6.1-terra`, `gpt-6-luna`, Responses API, Agents SDK), Google Gemini (Interactions API, `gemini-3.1-pro`, `gemini-3.8-flash`, `gemini-3.5-flash-lite`), Anthropic (`Claude Opus 5.5`, `Claude Fable 5.2`, `Claude Sonnet 5.5`), Ollama (OpenAI & Anthropic Messages API compatibility), and Cloudflare Workflows / Containers.
- **Not verified (explicit limitations):**
  - Interactive browser UI / DevTools console inspection on `https://captivestack.com` could not be executed because local Chrome remote debugging (`DevToolsActivePort`) was not active.
  - Production Cloudflare dashboard secrets (`OPENAI_API_KEY`, `NOTIFICATION_WEBHOOK_URL`, `DEMO_MODE`, live R2 binding overrides) and production D1 table contents were intentionally not accessed per read-only assessment rules. Where deployment status depends on Cloudflare dashboard bindings, it is flagged as **Requires further investigation**.

---

## Deliverable A: Current Application Inventory

### 1. Technology Stack & Deployment Status

| Layer | Technology | Evidence / Files | Deployment Status |
| :--- | :--- | :--- | :--- |
| **Frontend Framework** | SvelteKit `^2.16.1`, Svelte `^5.20.0`, Tailwind CSS `^3.4.17`, `lucide-svelte` | `package.json`, `svelte.config.js`, `src/routes/` | **Operational** on `https://www.captivestack.com` |
| **Hosting / Runtime** | Cloudflare Pages (`@sveltejs/adapter-cloudflare`), `nodejs_compat` | `wrangler.toml`, `svelte.config.js` | **Operational** (all 13 public routes return HTTP 200; 4 protected routes return HTTP 303) |
| **Database** | Cloudflare D1 (SQLite) + Drizzle ORM `^0.38.4` | `wrangler.toml`, `src/lib/server/db/schema.ts`, `drizzle/*.sql` | **Operational** (bound as `DB`), but schema drift exists between migrations and inline `CREATE TABLE` calls |
| **Object Storage** | Cloudflare R2 (`DOCUMENTS_BUCKET`) | `wrangler.toml` (lines 15–17 commented out), `src/lib/server/storage/index.ts` | **Partially implemented / Not bound in repo**; download route missing |
| **AI Integration** | Raw `fetch` to OpenAI `/v1/chat/completions` (`gpt-4o-mini`) | `src/lib/server/extraction/audit.ts` | **Partially implemented**; falls back to hardcoded demo data if `OPENAI_API_KEY` is unset in prod |
| **Blockchain / Reserve Demo** | `viem ^2.58.8`, client-side sandbox + optional EVM testnet | `src/lib/capital/reserve-math.ts`, `src/lib/components/ReserveContractDemo.svelte` | **Mocked / Sandbox operational** (default mode is in-memory simulation; `PUBLIC_RESERVE_CONTRACT_ADDRESS` empty) |
| **Notifications** | Optional webhook (`NOTIFICATION_WEBHOOK_URL`) or `console.log` | `src/lib/server/notifications/lead.ts` | **Partially implemented** (defaults to Cloudflare tail logs; no email/CRM delivery confirmed) |
| **Testing** | Node `tsx --test` (19 suites, 53 tests) | `package.json`, `src/**/*.test.ts` | **Operational** (53/53 pass locally) |
| **Uncommitted Local Changes** | Apex→`www` 301 redirect, canonical `<link>` tags, `robots.txt` rules | `src/hooks.server.ts`, `src/routes/+layout.svelte`, `static/robots.txt` | **Implemented but not deployed** (uncommitted in working tree) |

### 2. Route & Frontend Component Inventory

| Route / Component | Access | Current Functionality | Status |
| :--- | :--- | :--- | :--- |
| `/` (`src/routes/+page.svelte`, `+page.server.ts`) | Public | 4-section marketing landing page. Server load fetches all D1 tables (`projects`, `users`, `feasibilityAssessments`, `capitalReserves`, `associations`). | **Operational** (contains data-leak bug) |
| `/for-associations`, `/for-business-owners` | Public | Targeted marketing funnels with `AuditDropzone.svelte` and Calendly booking link. | **Operational** |
| `/industries`, `/industries/[slug]` | Public | 6 static industry guides (`contractors`, `transportation`, `healthcare`, `it-msp`, `hospitality`, `real-estate`) with hardcoded illustrative examples. | **Operational** (static content) |
| `/domiciles`, `/about` | Public | Static comparison of 8 domiciles (VT, UT, DE, Cayman, Bermuda, Barbados, BC, AB) + company overview and compliance disclaimers. | **Operational** (static content) |
| `/readiness` | Public | Multi-step readiness quiz calling `/api/readiness/save-step` with rule-based 0–100 score. | **Operational** |
| `/feasibility` | Public | Interactive slider calculator (`78%` retained / `16%` expense), `submitAssessment` form action, and `requestReview` lead form. | **Operational** (heuristic math; leaks all D1 assessments) |
| `/capital` | Public | Reserve pledge UI + `ReserveContractDemo.svelte` + `pledgeReserve` action. | **Partially implemented / Mocked** (unauthenticated DB write bug) |
| `/cyber-captive` | Public | Cyber captive landing page, `ReserveContractDemo.svelte`, and capital partner lead capture (`submitCapitalPartner`). | **Operational** (lead capture + sandbox) |
| `/survey/[token]` | Token-gated | 11-step manual member risk intake form (entity, operations, current policy, exposures, 5-yr totals, document upload, safety, retention, LOC capital, quota share, officer signature). | **Operational** (heavy manual entry; defaults pre-filled with AutoGlass sample data) |
| `/login`, `/logout` | Public | Email/password login against D1 `users` table (PBKDF2/scrypt via `src/lib/server/auth/password.ts`) + `DEMO_MODE` persona switcher (disabled in `wrangler.toml`). | **Operational** |
| `/portal` | Auth (`All 5 roles`) | Displays projects, member surveys, capital reserves, and recent audit logs. | **Partially implemented** (no tenant filtering; no client workspace CRUD) |
| `/association/dashboard` | Auth or `?token=` | Displays invited `member_prospects` and aggregate pool estimates; falls back to hardcoded `SAMPLE_CAMPAIGN_PROSPECTS` and `eagle1_holeinone_token`. | **Partially implemented / Mocked** |
| `/review` | Auth (`Admin`, `CSA`, `AdviserReviewer`) | Lists projects, surveys, documents, and audit logs; `certifyStudy` updates `projects.stage` and `combinedRatioTarget`. | **Partially implemented** (no assumption/evidence inspection or real actuarial sign-off workflow) |
| `/admin/leads` | Auth (`Admin`, `CSA`) | Lead CRM, renewal window urgency (`30/60/90/120d`), cohort radar (`buildCohortRadars`), `updateStatus`, and `launchCohort` (creates `associations`, `projects`, and `member_prospects`). | **Operational** (falls back to 6 `SAMPLE_ADMIN_LEADS` if D1 `leads` is empty) |

### 3. API Endpoint Inventory

| Endpoint | Method | Auth | Purpose & Assessment |
| :--- | :--- | :--- | :--- |
| `/api/readiness/save-step` | `POST` | None | Persists quiz progress into `leads` and `funnel_events`, computes score, notifies Kevin. Runs outdated inline `CREATE TABLE IF NOT EXISTS`. |
| `/api/extract-document` | `POST` | **None** | Accepts multipart/base64/R2 key (5 MB max), extracts text via raw UTF-8 decode, calls `gpt-4o-mini` (or hardcoded fallback), writes `leads`, `document_extractions`, `feasibility_assessments`, `funnel_events`. |
| `/api/documents/presigned-url` | `POST` | **None** | Inserts `PendingUpload` row into `document_records` and returns `/api/documents/upload?...` URL (not a true signed R2 URL). |
| `/api/documents/upload` | `PUT` | **None** | Writes request body to `DOCUMENTS_BUCKET` (if bound; silently succeeds if unbound!) and marks `document_records.status = 'Verified'`. |
| `/api/documents/download` | `GET` | N/A | **Missing (404)** — referenced by `src/lib/server/storage/index.ts` and `src/routes/survey/[token]/+page.server.ts`. |
| `/sitemap.xml` | `GET` | None | Generates XML sitemap for public routes. |

### 4. Database Schema Inventory (`src/lib/server/db/schema.ts`)

12 SQLite (D1) tables currently exist:
- **Auth & Audit:** `users` (5 RBAC roles), `sessions`, `audit_logs`
- **Association / Group Formation:** `associations`, `projects` (9-stage enum), `member_surveys` (JSON blob payload + token), `capital_reserves`, `document_records`
- **Lead Funnel & Extraction:** `feasibility_assessments`, `leads` (34 columns mixing CRM, UTM, and single-doc extraction fields), `member_prospects`, `funnel_events`, `document_extractions` (single-summary extraction row per file)

**Key Schema Limitations:**
- No `clients` / `organizations` / `engagements` multi-tenant boundary (`users` have no `organizationId` or `associationId` foreign key).
- No normalized insurance program entities (policies, coverages, layers, limits, deductibles, endorsements, exclusions, source-page citations).
- No claim-level loss run records (only 5-year aggregate totals: `five_year_claim_count`, `five_year_incurred_losses`, `largest_single_claim`).
- No structured `assumptions`, `evidence_citations`, `financial_scenarios`, `agent_runs`, `agent_tasks`, `professional_reviews`, or `knowledge_documents` tables.

### 5. Critical Security, Confidentiality & Data Isolation Findings

| Severity | Finding | Location | Remediation Required |
| :--- | :--- | :--- | :--- |
| **Critical** | Public homepage serializes all `users`, `projects`, `memberSurveys` (full payloads incl. FEIN/losses), `feasibilityAssessments`, and `capitalReserves` to anonymous visitors. | `src/routes/+page.server.ts`, `src/lib/server/public-payload.ts` | Remove DB table dumps from homepage `load()`; return only public aggregate counts or static marketing content. |
| **Critical** | Public `/feasibility` and `/capital` return all D1 assessments, projects, and unredacted surveys; `/capital?/pledgeReserve` mutates D1 without authentication. | `src/routes/feasibility/+page.server.ts`, `src/routes/capital/+page.server.ts` | Remove D1 record listings from public loaders; require authenticated RBAC checks on `pledgeReserve`. |
| **Critical** | Unauthenticated document upload/extraction endpoints allow arbitrary writes to `document_records`/R2 and arbitrary `r2Key` reads in `/api/extract-document`. | `src/routes/api/documents/*`, `src/routes/api/extract-document/+server.ts` | Enforce session or signed-workspace-token auth, tenant prefix validation on R2 keys, MIME/magic-byte validation, and rate limiting. |
| **High** | Zero tenant isolation on `/portal`, `/review`, and `/association/dashboard`—authenticated users see all organizations' projects, surveys, and prospects. | `src/routes/portal/+page.server.ts`, `src/routes/review/+page.server.ts`, `src/routes/association/dashboard/+page.server.ts` | Introduce `organizations` + `organization_memberships` and enforce mandatory `organizationId` / `engagementId` scoping on every query. |
| **High** | Session cookie sets `secure: false` unconditionally. | `src/lib/server/auth/index.ts:90` | Set `secure: !dev` (or check `url.protocol === 'https:'`). |
| **Medium** | Hardcoded fallback token `eagle1_holeinone_token` in `/association/dashboard` and inline `CREATE TABLE` schema drift in `save-step` and `feasibility`. | `src/routes/association/dashboard/+page.server.ts:142`, `save-step/+server.ts:55` | Remove hardcoded token fallbacks and inline DDL; manage all schema changes strictly via Drizzle migrations. |
| **Medium** | Prompt injection exposure: raw extracted document text is interpolated directly into OpenAI user prompts without delimiting, sanitization, or privilege separation. | `src/lib/server/extraction/audit.ts:366-370` | Isolate untrusted document text in structured data blocks, use schema-validated extraction without tool execution, and never allow document text to alter agent instructions. |

---

## Deliverable B: Capability Gap Analysis

| Workflow Stage / Capability | Current Status | Relevant Existing Code | Key Gaps & Dependencies |
| :--- | :--- | :--- | :--- |
| **Stage 1: Client Intake & Workspace** | **Partially implemented** | `src/routes/survey/[token]/`, `src/routes/admin/leads/`, `AuditDropzone.svelte` | Heavy 11-step manual survey; no self-serve or consultant-managed Client Workspace; no multi-document packet management or dynamic missing-info requests; no page-level source provenance. |
| **Stage 1: Document Storage & Parsing** | **Partially implemented** | `src/lib/server/storage/index.ts`, `src/routes/api/documents/*`, `wrangler.toml` | R2 binding commented out; `/api/documents/download` missing; raw `TextDecoder` fails on compressed PDFs, scanned PDFs, and XLSX/DOCX; silent fallback to hardcoded demo values. |
| **Stage 2: Insurance Program Analysis** | **Partially implemented** | `src/lib/server/extraction/audit.ts` (`EXTRACTION_JSON_SCHEMA`) | Only extracts carrier, expiration, coverage line names, and total annual premium. Missing per-line premiums, limits/sublimits, deductibles/SIRs, exclusions, endorsements, named entities, exposures, triggers, gaps/overlaps, and verified-vs-interpreted tagging. |
| **Stage 3: Historical Claims Analysis** | **Not implemented** | `document_extractions` (5-yr totals only), `audit.ts` CSV heuristic | No claim-level schema (dates, paid, reserved, LAE, incurred, recoveries, status, deductibles, exposures). No deterministic frequency, severity, large-loss, loss development (LDF), exposure-adjusted trend, or credibility calculations. |
| **Stage 4: Captive Suitability Assessment** | **Partially implemented** | `src/lib/readiness/scoring.ts`, `src/routes/feasibility/` | Assumes group captive fit via a 4-factor quiz score (0–100). Does not evaluate individual risk layers/attachment points, classify into the 4 suitability categories, compare retention layers, or enforce a preliminary decision gate. |
| **Stage 5: Captive Structure Comparison** | **Not implemented** | Static marketing copy on `/domiciles`, `/industries` | No side-by-side comparison of traditional insurance, higher deductibles, self-insurance, existing group captive, new group captive, single-parent captive, protected cell/sponsored captive, or hybrid structures. |
| **Stage 6: Multi-Agent Feasibility Study** | **Not implemented** | Single `gpt-4o-mini` call in `audit.ts` | No model-independent router, no orchestrator (`gpt-6.3-astra`), no specialist agents, no durable execution/checkpointing, no token/cost/budget governance, no Independent Review Agent. |
| **Stage 6: Deterministic Actuarial & Financial Engine** | **Not implemented** | Linear heuristics in `audit.ts` & `scoring.ts`; `reserve-math.ts` (crypto reserve only) | No Python statistical/actuarial engine (frequency-severity, distribution fitting, Monte Carlo, percentiles, reinsurance/aggregate stop-loss, 5-yr/10-yr pro-forma income/cash-flow/balance sheets, domicile-specific capital, TCOR, sensitivity). |
| **Assumptions & Evidence Management** | **Not implemented** | None | No independent `assumptions` table, provenance taxonomy (empirical vs benchmark vs AI-proposed vs approved), source-page links, or dependency-triggered recalculation. |
| **Stage 7: Professional Review Workspace** | **Partially implemented** | `src/routes/review/+page.server.ts`, `src/lib/auth/rbac.ts` | Only allows changing `projects.stage` and `combinedRatioTarget` with a text note. Missing assumption-level review, evidence inspection, objection/approval workflow, AI-draft vs actuary-approved badges, and signed opinion uploads. |
| **Reporting & Document Generation** | **Not implemented** | None | No structured PDF/DOCX/HTML preliminary suitability report or full feasibility study export with evidence appendices and unresolved-issues registers. |
| **Insurance Knowledge & Data Library** | **Partially implemented** | `src/lib/data/domiciles.ts`, `src/lib/data/industries.ts` | Only 2 static TypeScript files (8 domiciles, 6 industries). No database-backed knowledge repository, full-text/vector search, source effective dates, or tenant-vs-global isolation controls. |
| **Local AI Infrastructure (Ollama)** | **Not implemented** | None | No provider abstraction or local inference routing, evaluation harness, or synthetic-data tagging. |
| **Stage 8: Ongoing Captive Management** | **Not implemented** | `projects.stage` enum ends at `Bound` | Deferred to Phase 8 as planned (renewals, claims monitoring, actual-vs-projected tracking). |
| **Production Environment Bindings** | **Requires further investigation** | `wrangler.toml`, `.env.example` | Need confirmation from Cloudflare dashboard on whether `OPENAI_API_KEY`, `DOCUMENTS_BUCKET`, and `NOTIFICATION_WEBHOOK_URL` are set in production Pages. |

---

## Deliverable C: Proposed Architecture

### 1. System Topology (Preserving Existing Stack)

Preserve the existing **SvelteKit 2/5 + Tailwind CSS + Cloudflare Pages + Drizzle ORM** frontend/BFF, while adding the missing storage, durable workflow, and Python computational layers:

```mermaid
flowchart LR
    UI["SvelteKit 2/5 Web App\n(Cloudflare Pages + RBAC)"]
    BFF["SvelteKit BFF APIs\n(Auth, Tenant Scoping, Signed Uploads)"]
    R2["Cloudflare R2\n(Encrypted Client Docs & Artifacts)"]
    WF["Cloudflare Workflows\n(Durable Orchestration & Checkpointing)"]
    DB[("PostgreSQL + pgvector\n(Primary App, Studies, Assumptions, Knowledge)\n[or D1 for Phase 1-2]")]
    PY["Python Domain Engine\n(FastAPI + MCP Server)\n- PDF/XLSX/OCR Parsing\n- Deterministic Actuarial & Financial Engine\n- Report Export (PDF/DOCX)"]
    ROUTER["Model-Independent AI Router\n- OpenAI Responses API (GPT-6.3 Astra / Sol / Terra)\n- Gemini Interactions API (3.1 Pro / 3.8 Flash)\n- Anthropic (Claude Opus 5.5 / Fable 5.2)\n- Local Ollama (Qwen3 / Llama)"]

    UI --> BFF
    BFF --> R2
    BFF --> DB
    BFF --> WF
    WF --> PY
    WF --> ROUTER
    WF --> DB
    PY --> R2
    PY --> DB
```

- **Why a Python Domain Engine?** Cloudflare Workers/Pages cannot run `numpy`, `scipy`, `statsmodels`, `pandas`, `pymupdf`/`pdfplumber`, `openpyxl`, or `weasyprint` reliably for heavy Monte Carlo simulations and multi-page scanned loss-run PDFs. Deploying a containerized Python service (via **Cloudflare Containers** or a managed container host like Cloud Run / Fly.io behind mTLS/service tokens) gives deterministic, unit-tested actuarial math and real document parsing while exposing tools to agents via **Model Context Protocol (MCP)**.
- **Database Strategy (D1 vs. PostgreSQL):** Keep **Cloudflare D1** through Phase 0–1 to avoid slowing immediate security fixes and MVP delivery, or migrate to **PostgreSQL (with `pgvector` + `tsvector` FTS)** before Phase 4/7 when multi-tenant RLS, concurrent agent state writes, vector knowledge retrieval, and complex analytical joins exceed SQLite/D1 limits. Using Drizzle ORM makes this transition straightforward.

### 2. Model-Independent Multi-Agent Architecture (Late-2026 Models)

All agent orchestration is driven by a **Provider-Agnostic Model Router** configured by task profile—never hardcoded to a single vendor or legacy model (`gpt-4o-mini` should be retired immediately).

#### Recommended Model Assignment by Workload (Verified December 2026)

| Role / Workload | Primary Model | Fallback / Alternative | Rationale |
| :--- | :--- | :--- | :--- |
| **Lead Captive Consultant (Orchestrator)** | **OpenAI `gpt-6.3-astra`** (Responses API, high reasoning / Persistent Mode for long studies) | **Claude Opus 5.5 / Fable 5.2** or **Gemini 3.1 Pro** | Flagship multi-step planning, dependency resolution, dynamic delegation, and conflict reconciliation. |
| **Independent Review Agent** | **Claude Fable 5.2 / Opus 5.5** (cross-provider) | **Gemini 3.1 Pro** | Cross-provider independence prevents shared blind spots when challenging `gpt-6.3-astra` or specialist outputs. |
| **Multimodal Policy & Loss-Run Ingestion** | **Gemini 3.8 Flash** (Interactions API) or **GPT-6.1 Terra** | Local **Ollama** vision/extraction model (Phase 7) | Native high-throughput multimodal PDF/table parsing with page-level coordinate/citation grounding and low cost. |
| **Specialist Research & Structuring Agents** (Coverage, Claims, Actuarial Research, Structuring, Reinsurance, Regulatory, Financing, Tax/Accounting) | **GPT-6.2 Sol** or **Gemini 3.1 Pro** (for deep regulatory/actuarial reasoning) | **Claude Sonnet 5.5** | Balanced cost, strong structured JSON output, and reliable MCP tool invocation. |
| **Financial Modelling & Report Assembly** | **GPT-6.3 Astra** (synthesis) + **GPT-6.2 Sol** (section drafting) | **Gemini 3.1 Pro** | Agents invoke deterministic Python MCP tools for all math; LLM only selects scenarios and explains verified outputs. |
| **High-Volume Triage, Classification & Compaction** | **GPT-6 Luna** or **Gemini 3.5 Flash-Lite** | Local **Ollama** (`qwen3`, `llama`) | Low-cost document classification, deduplication, and state summarization. |

#### Dynamic Selective Invocation
Agents are **not** run monolithically on every engagement:
- **Stage 1–4 (Preliminary Suitability MVP):** Only **Document Ingestion**, **Insurance Coverage Agent**, **Claims Analysis Agent**, **Captive Structuring Agent (lite)**, **Lead Captive Consultant**, and **Report Assembly Agent (suitability)** run.
- **Stage 6 (Full Feasibility Study):** Lead Consultant dynamically spawns **Actuarial Research**, **Reinsurance & Fronting**, **Regulatory**, **Financing**, **Financial Modelling**, **Tax & Accounting**, and **Independent Review** agents based on the client's lines, domiciles, and chosen structures, running independent tracks in parallel and sequential dependencies (e.g., Claims -> Actuarial -> Financial Modelling -> Independent Review) in order.

### 3. Agent Orchestration & Governance Design

Evaluate and combine the best primitives rather than locking into provider-managed state:
- **Orchestration Runtime:** **Cloudflare Workflows** (or Python **Temporal/LangGraph** inside the Python service) owns the persistent DAG state, checkpointing, retries, and human-in-the-loop pause/resume gates in our own database (`agent_runs`, `agent_tasks`, `agent_artifacts`).
- **Provider APIs as Stateless/Ephemeral Compute:** Use **OpenAI Responses API** (`gpt-6.3-astra`, `gpt-6.2-sol`), **Gemini Interactions API** (`gemini-3.1-pro`, `gemini-3.8-flash`), **Anthropic Messages API**, and **Ollama** strictly as inference executors. Store canonical study state, assumptions, and tool outputs in our DB—**never rely solely on `previous_interaction_id` or provider thread IDs**.
- **MCP Tool Layer:** Expose deterministic Python tools (`parse_pdf_pages`, `normalize_loss_run`, `fit_frequency_severity`, `run_monte_carlo`, `model_captive_proforma`, `search_knowledge_library`) via an internal **MCP server** so any model provider can call the exact same validated functions.
- **Controls & Prompt Injection Defense:**
  - Strict separation between *untrusted document content* (wrapped in delimited data blocks during read-only extraction) and *privileged tool-calling agents* (which operate on validated structured DB records, not raw PDF text).
  - Hard per-engagement token/cost budgets, max iteration limits, structured Pydantic/Zod output validation, full execution audit logs, and source-citation verification before any claim enters a report.

### 4. Deterministic Actuarial & Financial Modelling Engine (Python)

Implemented as versioned, unit-tested Python modules (`engine_version` recorded on every run) exposed via MCP:
- **Claims & Exposure Analytics:** Claim-level normalization, exposure-adjusted frequency/severity, large-loss capping/layering, empirical loss ratios, historical trend & claims inflation, chain-ladder loss development factors (LDFs), Bühlmann credibility indicators.
- **Stochastic Loss Modelling:** Candidate distribution fitting (Poisson/Negative Binomial frequency; Lognormal/Gamma/Pareto severity), seeded Monte Carlo simulation (10,000+ trials), expected loss, VaR/TVaR percentiles (50th, 75th, 90th, 95th, 99th), deductible/SIR & per-occurrence retention layering, aggregate stop-loss attachment modelling.
- **Pro-Forma Financial Statements (5-Year & 10-Year):** Earned/written premium, fronting fees, reinsurance cessions, operating expenses, investment income, reserve development, cash flow statements, income statements, balance sheets, member premium allocation, collateral/LOC cost of capital, and member capital call / assessment stress tests.
- **Structure Comparison Engine:** Side-by-side Total Cost of Risk (TCOR) and volatility comparison across traditional insurance, higher deductibles, unfunded self-insurance, existing group captive, new group captive, single-parent captive, and protected cell/sponsored captive.
- **Domicile Capital Guardrail:** Regulatory capital modules are strictly **domicile-parameterized and version-dated** (e.g., Vermont, Utah, Delaware, Cayman, Bermuda, Barbados, BC, AB) and explicitly marked as indicative statutory minimums subject to domicile regulator and credentialed actuary confirmation—never a universal formula.

### 5. Assumptions, Evidence & Professional Review Architecture

- **Assumptions as First-Class Records:** Every material assumption is stored in an `assumptions` table with unique ID, category, value/units, exposure basis, source document/page or external URL + date, credibility, methodology, confidence, sensitivity range, originating agent/user, review status, and version history.
- **Strict Provenance Taxonomy:** Every data point and assumption carries an immutable `provenance_type` enum: `OBSERVED_EMPIRICAL`, `EXTERNAL_BENCHMARK`, `CLIENT_ESTIMATE`, `AI_PROPOSED`, `PROFESSIONAL_JUDGMENT`, `SYNTHETIC_DATA`, or `PROFESSIONALLY_APPROVED`.
- **Dependency Invalidation:** Financial scenario runs and report sections record the exact `(assumption_id, version)` hash set they consumed. Modifying an assumption marks dependent `financial_runs` and `report_sections` as `STALE` and queues deterministic recalculation.
- **Professional Review & Sign-Off:**
  - Every study carries an explicit banner/state: `AI_DRAFT` -> `UNDER_PROFESSIONAL_REVIEW` -> `PROFESSIONALLY_REVIEWED` -> `ACTUARIALLY_APPROVED`.
  - Only a verified user with credentialed actuary privileges can transition actuarial components to `ACTUARIALLY_APPROVED` and attach a signed actuarial opinion PDF.

### 6. Insurance Knowledge Library & Local AI (Ollama) Strategy

- **Strict Two-Zone Data Isolation:**
  - **Zone A (Confidential Client Vault):** Tenant-isolated R2 prefixes (`clients/{orgId}/...`) and DB rows. Never indexed into the global knowledge library or used for training/benchmarking without explicit signed contractual opt-in and formal anonymization.
  - **Zone B (Reusable Insurance Knowledge Library):** Curated policy wordings, ISO/IBC endorsements, regulatory statutes with effective dates, actuarial methodology notes, and anonymized/licensed industry benchmarks. Indexed with SQL metadata + full-text search + vector embeddings (`pgvector`).
- **Hybrid Local AI (Ollama) Roadmap:**
  - **Best suited for local inference (Phase 7):** Document classification, PII/confidential pre-redaction, embedding generation, policy wording diffing, routine tabular extraction, synthetic test-data generation (strictly tagged `SYNTHETIC_DATA`), and automated evals.
  - **Keep on Frontier Cloud APIs:** Complex multi-step orchestration (`gpt-6.3-astra`), ambiguous policy exclusion interpretation, actuarial methodology selection, and independent cross-provider review.

### 7. Proposed Application Navigation & Information Architecture

Avoid creating 15 top-level navigation items. Keep the **Public Marketing Nav** clean and separate from an **Authenticated Workspace Shell** with a left sidebar:

- **Public Header (unchanged marketing entry):** `Solutions` (Associations / Businesses), `Industries`, `Domiciles`, `Readiness Quiz`, `Sign In`
- **Authenticated Workspace Sidebar (Role-Filtered):**
  1. **Dashboard** — Portfolio overview, active engagements, pending review gates, urgent renewals.
  2. **Clients & Engagements** — Client list; clicking a client opens the **Engagement Workspace** with structured sub-tabs:
     - *Intake & Documents* (uploads, source viewer, dynamic missing-info checklist)
     - *Insurance Program* (extracted coverages, layers, exclusions, gaps/overlaps)
     - *Claims & Loss History* (normalized claim table, frequency/severity/LDF analytics)
     - *Suitability & Structures* (4-category layer classification, decision gate, structure comparisons)
     - *Feasibility & Financial Model* (5/10-yr deterministic scenarios, Monte Carlo, TCOR, sensitivity)
     - *Assumptions & Evidence* (structured assumption ledger, provenance badges, staleness indicators)
     - *Agent Runs* (live orchestration DAG, logs, token/cost telemetry, human intervention)
     - *Professional Review & Reports* (objections, sign-offs, signed opinions, PDF/DOCX exports)
  3. **Review Queue** (for `AdviserReviewer` / Actuaries / Brokers / Legal) — Cross-client pending approvals and assigned studies.
  4. **Knowledge Library** — Searchable domiciles, policy wordings, benchmarks, and actuarial references.
  5. **Admin & Integrations** (for `Admin` / `CSA`) — Lead CRM & Cohort Radar (`/admin/leads`), user/role management, model router config, budgets, and audit logs.

---

## Deliverable D: Proposed Database Changes

### 1. Reuse Existing Tables (Keep & Clean Up)
- `users`, `sessions`, `audit_logs`: Reuse; add `organization_id` (nullable for platform staff) and `professional_credentials` (e.g., FCAS/ACAS/FCIA/CPA/Bar) to `users`.
- `associations`, `leads`, `funnel_events`, `member_prospects`: Reuse for top-of-funnel marketing and cohort formation. Remove inline `CREATE TABLE` calls from route handlers.

### 2. Modify Existing Tables
- `projects` -> evolve or link to `engagements` (supporting single-company clients, brokers, and associations—not only `associations`).
- `document_records`: Add `organization_id`, `engagement_id`, `document_category` (policy, endorsement, loss_run, quote, financials, exposure_schedule, captive_agreement), `sha256_hash`, `page_count`, `parse_status`, `storage_encrypted_key`.
- `capital_reserves`: Scope to `engagement_id`/`organization_id` and lock down writes.

### 3. New Core Entities Required

| Domain | New Tables | Key Relationships & Purpose |
| :--- | :--- | :--- |
| **Multi-Tenancy & Clients** | `organizations`, `organization_memberships`, `clients`, `engagements` | Enforces strict tenant isolation for businesses, brokers, consultants, and associations; supports single-parent and group engagements. |
| **Document Provenance** | `document_pages`, `extraction_jobs`, `missing_info_requests` | Stores parsed page text/tables/bounding refs so every extracted field cites `(document_id, page_number, excerpt)`. |
| **Insurance Program (Stage 2)** | `insurance_policies`, `policy_coverages`, `policy_endorsements_exclusions`, `insured_entities`, `exposure_schedules`, `program_findings` | Structured coverages, limits, sublimits, deductibles/SIRs, triggers, overlaps/gaps, with `verification_status` (`VERIFIED_PROVISION` vs `AI_INTERPRETATION`). |
| **Claims & Loss History (Stage 3)** | `loss_runs`, `claims`, `claims_analysis_snapshots` | Normalized claim-level rows (loss date, report date, line, paid, reserve, LAE, incurred, recovery, status, deductible) + versioned deterministic analytics. |
| **Suitability & Structures (Stage 4–5)** | `risk_layer_assessments`, `suitability_decisions`, `structure_comparisons` | Layer-by-layer classification into the 4 suitability buckets, decision-gate sign-off, and multi-structure comparative summaries. |
| **Assumptions & Evidence** | `assumptions`, `assumption_versions`, `evidence_links` | Independent versioned assumption records with provenance taxonomy, confidence, sensitivity range, and dependency graph hashes. |
| **Financial Modelling** | `financial_scenarios`, `financial_model_runs`, `financial_projections` | Deterministic Python engine outputs (versioned, seeded, 5/10-yr statements, percentiles, TCOR, staleness flag). |
| **Multi-Agent Orchestration** | `agent_runs`, `agent_tasks`, `agent_messages`, `model_usage_logs` | Persistent provider-independent study state, DAG checkpoints, model/provider used, token/cost tracking, and error recovery. |
| **Professional Review & Reports** | `review_assignments`, `review_comments`, `component_approvals`, `signed_opinions`, `report_drafts`, `report_sections` | Component-level professional sign-off, objections, uploaded signed opinions, and versioned report exports. |
| **Knowledge Library** | `knowledge_documents`, `knowledge_chunks` | Strictly isolated reusable insurance/regulatory/actuarial intelligence with effective dates, authoritative citations, and vector embeddings. |

**Migration Considerations:** All schema changes must be managed exclusively via Drizzle migrations (`drizzle-kit generate` / `migrate`), with zero inline DDL in request handlers. Plan a clean D1-to-PostgreSQL cutover script prior to Phase 4 when `pgvector` and concurrent agent writes become necessary.

---

## Deliverable E: Phased Development Roadmap

### Phase 0: Security Hardening & Infrastructure Baseline (Prerequisite — 1–2 Weeks)
- **Scope:** Fix public data leaks (`+page.server.ts`, `/feasibility`, `/capital`), lock down `/capital?/pledgeReserve` and `/api/documents/*` + `/api/extract-document`, enable `DOCUMENTS_BUCKET` R2 binding, implement authenticated `/api/documents/download`, fix session cookie `secure` flag, add `organizations` tenant scoping, and remove inline DDL drift.
- **Acceptance Criteria:** Zero unauthenticated access to client data or storage; cross-tenant access tests fail closed; R2 upload/download round-trip verified; all unit + security tests pass.

### Phase 1: Client Intake, Document Ingestion & Insurance Program Extraction (4–6 Weeks)
- **Dependencies:** Phase 0; Python Document Parsing Service; Model Router (`Gemini 3.8 Flash` / `GPT-6.1 Terra` + `GPT-6.2 Sol`).
- **Complexity:** Medium–High.
- **Scope:** Client & engagement workspace; multi-document upload to R2; Python PDF/XLSX/OCR page-level parser (`PyMuPDF`/`pdfplumber`/`openpyxl`); structured Insurance Program extraction (lines, limits, sublimits, deductibles, exclusions, endorsements, exposures) with source-page citations; verified-vs-interpretation tagging; dynamic missing-information checklist.
- **Acceptance Criteria:** Upload a multi-policy commercial packet + schedules; system extracts structured program with page citations, flags gaps/overlaps, and generates targeted missing-info requests without requiring the 11-step manual survey.
- **Risks:** Scanned/low-quality broker PDFs; non-standard carrier declaration formats.

### Phase 2: Claims Normalization & Preliminary Captive Suitability Assessment (4–6 Weeks)
- **Dependencies:** Phase 1; deterministic Python claims analytics module.
- **Complexity:** High.
- **Scope:** Multi-format loss-run normalization into claim-level `claims` table; deterministic frequency, severity, large-loss, loss ratio, exposure-adjusted trend, and data-completeness calculations; layer-by-layer suitability engine classifying each coverage/layer into the 4 categories; preliminary suitability report + human decision gate (Proceed / Request Info / Not Appropriate).
- **Acceptance Criteria:** Given 3–5 years of heterogeneous loss runs + current policies, engine computes deterministic claims metrics (zero invented claims) and produces an evidence-linked Preliminary Suitability Assessment with decision gate.
- **Risks:** Incomplete valuation dates, missing exposure history, or inconsistent carrier reserve/LAE conventions.

### Phase 3: Risk Retention Analysis & Comparative Captive Economics (4–5 Weeks)
- **Dependencies:** Phase 2; Python retention & TCOR modelling modules.
- **Complexity:** High.
- **Scope:** Deductible/SIR and attachment-point sensitivity modelling; side-by-side comparison of traditional insurance, higher deductibles, self-insurance, existing group captive, new group captive, single-parent captive, and protected cell/sponsored captive; initial structured `assumptions` ledger with dependency invalidation.
- **Acceptance Criteria:** Client/consultant can compare at least 4–6 risk-financing structures over 5-year horizons on equivalent coverage bases, and changing any assumption automatically invalidates and recalculates projections.
- **Risks:** Misaligned coverage equivalence between traditional and captive options; indicative vs market fronting/reinsurance pricing confusion.

### Phase 4: Multi-Agent Feasibility Research & Deterministic Financial Modelling (6–8 Weeks)
- **Dependencies:** Phase 3; Cloudflare Workflows; MCP tool server; PostgreSQL + `pgvector` recommended.
- **Complexity:** Very High.
- **Scope:** Full model-independent multi-agent system with **GPT-6.3 Astra** as Lead Captive Consultant orchestrating specialist agents (Coverage, Claims, Actuarial Research, Structuring, Reinsurance/Fronting, Regulatory, Financing, Financial Modelling, Tax/Accounting, Independent Review); full Python stochastic engine (distribution fitting, Monte Carlo, VaR/TVaR, 5-yr & 10-yr income/cash-flow/balance sheets, domicile-specific capital rules); checkpointing, budgets, token/cost telemetry, and prompt-injection guardrails.
- **Acceptance Criteria:** Resumable end-to-end feasibility study executes dynamically with parallel specialist tracks, independent cross-provider review (`Claude Fable 5.2 / Opus 5.5`), full assumption provenance, and zero LLM-invented math.
- **Risks:** Orchestration cost overruns (mitigated by per-study budgets and task-tier routing); hallucinated regulatory rules (mitigated by authoritative source + effective-date enforcement).

### Phase 5: Professional Review Workspace & Report Generation (4–5 Weeks)
- **Dependencies:** Phase 4.
- **Complexity:** Medium–High.
- **Scope:** Dedicated reviewer workspace for actuaries, brokers, captive managers, and legal counsel; assumption-level inspection/editing, objection threads, recalculation triggers, component approvals, signed opinion uploads, immutable audit trail, and formatted PDF/DOCX feasibility study export clearly distinguishing `AI Draft` vs `Professionally Reviewed` vs `Actuarially Approved`.
- **Acceptance Criteria:** Actuary can review/override assumptions, re-run deterministic model, record objections, upload a signed opinion, and export a publication-ready feasibility package.
- **Risks:** Unauthorized representation of AI drafts as actuarial opinions (mitigated by strict RBAC + watermarked draft exports).

### Phase 6: Group Captive Underwriting & Member Admission Assessment (4–6 Weeks)
- **Dependencies:** Phase 4–5; existing cohort radar & association workflows.
- **Complexity:** Medium–High.
- **Scope:** Aggregate group captive pool modelling + individual member underwriting scorecards; member eligibility, risk-sharing/pooling formulas, entry/withdrawal obligations, capital contribution & assessment stress tests; evolution of `/admin/leads` cohort radar and `/association/dashboard` into real group underwriting pipelines.
- **Acceptance Criteria:** Evaluate a candidate business against an existing or forming group captive pool, showing marginal impact on pool loss ratio, collateral, and member risk-sharing.
- **Risks:** Anti-selection bias if member data quality varies across applicants.

### Phase 7: Proprietary Insurance Intelligence, Local AI (Ollama) & Model Evaluation (4–6 Weeks)
- **Dependencies:** Phase 4–5; contractual data-rights framework; local GPU/Ollama host.
- **Complexity:** Medium–High.
- **Scope:** Searchable Knowledge Library (SQL + FTS + vector) strictly separated from confidential client vaults; hybrid Ollama routing for classification, extraction, embeddings, and confidential pre-processing; benchmark evaluation suite measuring accuracy/latency/cost across frontier and local models; clearly tagged synthetic test-document generator.
- **Acceptance Criteria:** Measurable eval benchmarks comparing `gpt-6.3-astra`, `gemini-3.1-pro`, `claude-5.5`, and local Ollama models on insurance extraction/reasoning; zero cross-tenant leakage into the knowledge library.
- **Risks:** Licensing/copyright restrictions on policy wordings and third-party actuarial benchmarks.

### Phase 8: Ongoing Captive Management & Performance Monitoring (6+ Weeks — Post-MVP)
- **Dependencies:** Phase 5–6.
- **Complexity:** High.
- **Scope:** Post-formation member onboarding, annual renewal comparisons, ongoing claims/reserve monitoring, actual-vs-projected financial tracking, collateral/LOC reserve administration, and periodic suitability reassessment.
- **Acceptance Criteria:** Active captive tracks actual incurred losses and expenses against original feasibility projections and alerts managers to adverse development or renewal shifts.

---

## Deliverable F: Recommended MVP

**Goal:** Deliver the smallest commercially useful version of CaptiveStack that a business, broker, or captive consultant can trust with real confidential insurance documents to produce an **evidence-supported Preliminary Captive Suitability Assessment**.

**Recommended MVP Scope = Phase 0 + Phase 1 + Phase 2:**
1. **Hardened Multi-Tenant Workspace & Secure R2 Vault (Phase 0):** Fix all public data leaks and unauthenticated endpoints; create tenant-isolated Client Engagements with real R2 storage and authenticated downloads.
2. **Automated Document Ingestion & Program Extraction (Phase 1):** Upload current policies, endorsements, and loss runs (PDF/CSV/XLSX). Python parser extracts page-indexed text/tables; frontier multimodal model (`Gemini 3.8 Flash` or `GPT-6.1 Terra`) extracts structured coverage schedules with page citations and tags `Verified Provision` vs `AI Interpretation`, generating a short dynamic list of missing items.
3. **Deterministic Claims Normalization & Layer-Level Suitability (Phase 2):** Normalize loss runs into claim-level records; compute deterministic frequency, severity, large-loss, and loss-ratio metrics in Python; use **GPT-6.3 Astra** (via Responses API) + deterministic rules to classify each coverage/risk layer into the 4 suitability categories (`Suitable`, `Partial`, `Traditional`, `Insufficient Info`).
4. **Preliminary Suitability Report & Decision Gate:** Export a clean, watermarked (`AI-Assisted Preliminary Assessment — Not an Actuarial Opinion`) summary with source citations and a formal decision gate (Proceed to Full Feasibility / Request Missing Info / Retain Traditional Insurance).

**Why this MVP wins commercially:** It solves the #1 real-world bottleneck for brokers and consultants (hours of manual policy/loss-run compilation), avoids overbuilding full multi-agent Monte Carlo infrastructure before validating client demand, and produces an honest, defensible "go / no-go" suitability deliverable.

---

## Deliverable G: Outstanding Decisions Requiring Your Input

Before implementing Phase 0 or Phase 1, please confirm your preferences on the following:

1. **Primary Initial Persona & Commercial Model:** Will the MVP first be used internally by your own consulting/brokerage team (e.g., Ocean Falls Insurance / CaptiveStack advisers) on behalf of clients, or opened directly to external brokers and business owners?
2. **Production Cloudflare Environment:** Can you confirm whether `DOCUMENTS_BUCKET` (R2), `OPENAI_API_KEY`, and `NOTIFICATION_WEBHOOK_URL` are currently configured in the Cloudflare Pages dashboard, and whether any real client/lead data already resides in production D1?
3. **Python Compute Hosting Preference:** For the deterministic actuarial and document-parsing Python service, do you prefer **Cloudflare Containers** (keeping everything inside Cloudflare), **Google Cloud Run**, or another cloud/self-hosted host?
4. **Database Timing:** Should we keep **Cloudflare D1** for the MVP (Phases 0–2) and migrate to **PostgreSQL (`pgvector`)** in Phase 3–4, or adopt PostgreSQL immediately?
5. **AI Model Provider Accounts & Data Privacy Terms:** Confirm which frontier APIs you want active at launch—**OpenAI (`gpt-6.3-astra` / `gpt-6.2-sol`)**, **Google Gemini (`gemini-3.8-flash` / `gemini-3.1-pro`)**, and/or **Anthropic (`Claude Opus 5.5` / `Fable 5.2`)**—and confirm zero-data-retention (ZDR) enterprise API agreements before ingesting real client loss runs.
6. **Target Domiciles & Regulatory Scope for MVP:** Should Phases 1–3 prioritize North American domiciles already highlighted in the app (**BC, AB, ON, VT, UT, DE, Cayman, Bermuda, Barbados**), or narrow to a primary subset (e.g., **BC/AB + Vermont/Utah**)?
7. **Professional Involvement & Sign-Off:** Do you already have partner credentialed actuaries (FCAS/FCIA), captive managers, and legal counsel who will pilot the Phase 5 Review Workspace, and what output format (PDF, DOCX, Excel workbook) do they prefer?
8. **Legacy Crypto Reserve Demo (`/capital` & `/cyber-captive`):** Should the EVM USDC standby reserve demo remain as a separate vertical/feature, or be decoupled from the core consulting/feasibility product navigation?
