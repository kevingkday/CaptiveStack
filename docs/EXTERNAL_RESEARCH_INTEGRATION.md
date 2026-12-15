# CaptiveStack — External Research Integration (`EXTERNAL_RESEARCH_INTEGRATION.md`)

**Module:** `src/lib/server/research/tools.ts`  
**Cache & Telemetry Table:** `research_query_cache` (`drizzle/0009_agent_control_centre_research.sql`)  
**UI:** `/admin/control-centre` → *Research Monitor & Knowledge Library* tab

---

## 1. Audit of Previous Benchmark & Live Integration Status

- **Prior Benchmark Audit:** During the previous autonomous actuarial benchmark (`Test B`), `SERPAPI_API_KEY` and `FIRECRAWL_API_KEY` were not yet configured; the system transparently reported `searchProviderUsed: 'none'` and tagged all proposed ranges as `AI_HYPOTHESIS`.
- **Current Live Integration:** Both `SERPAPI_API_KEY` and `FIRECRAWL_API_KEY` are now configured in `.env` and Cloudflare Pages secrets and verified live in Phase 11 (`5` SERPAPI results for Hole-in-One, `5` SERPAPI results for Commercial Auto, and `3` Firecrawl full-page markdown retrievals totaling `12,571` characters of real external reference material).

---

## 2. All 9 Shared Independently Callable Research Tools

Available to authorized specialist agents (Actuarial, Regulatory, Reinsurance, Tax, Financing, Captive Structuring):
1. `search_web` (SERPAPI) — sanitized queries, caching, rate limiting, explicit error if key missing.
2. `retrieve_web_page` (Firecrawl `/v1/scrape`) — domain safety check, untrusted content delimiting, caching.
3. `crawl_website` (Firecrawl `/v1/crawl`) — strictly bounded (`limit <= 5`) and domain-restricted.
4. `retrieve_pdf` — URL permission check + 15 MB safety cap.
5. `extract_document_text` — strips scripts/HTML and wraps as untrusted reference data.
6. `extract_document_tables` — extracts structured Markdown/numeric tables.
7. `search_knowledge_library` — searches reusable internal evidence BEFORE external calls.
8. `register_research_evidence` — deduplicates by URL and persists reusable evidence with freshness due dates.
9. `evaluate_source_applicability` — scores credibility (`High | Medium | Low`), denominator presence, jurisdiction match, and publication age.

---

## 3. Confidentiality & Prompt Injection Defenses

- Every outbound query passes through `sanitizeExternalResearchQuery()`, stripping client names, policy numbers, claim IDs, emails, FEIN/SSN patterns, and phone numbers.
- Every retrieved web page is wrapped in `<<<BEGIN_UNTRUSTED_EXTERNAL_WEB_CONTENT>>>` delimiters instructing models to treat retrieved text strictly as untrusted data.
- Localhost, link-local metadata IPs (`169.254.169.254`), and disallowed protocols are blocked before any network request.
