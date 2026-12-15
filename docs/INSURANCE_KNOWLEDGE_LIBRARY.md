# CaptiveStack — Persistent Insurance Knowledge Library (`INSURANCE_KNOWLEDGE_LIBRARY.md`)

**Table:** `insurance_knowledge_library` (`drizzle/0009_agent_control_centre_research.sql`)  
**Tools:** `toolSearchKnowledgeLibrary`, `toolRegisterResearchEvidence`, `reviewKnowledgeLibraryEntry` (`src/lib/server/research/tools.ts`)  
**UI:** `/admin/control-centre` → *Research Monitor & Knowledge Library* tab

---

## 1. Reusable Evidence Architecture & Tenant Separation

The Insurance Knowledge Library stores permitted public, regulatory, and industry benchmark evidence **strictly separated** from confidential engagement-specific client records (`clients`, `engagements`, `insurance_policies`, `claims`).

Every entry records:
- `source_title`, `source_url` (deduplicated), `publisher`, `publication_date`, `retrieval_date`
- `excerpts_json`, `insurance_category`, `risk_category`, `jurisdiction`, `population_basis`
- `methodological_limitations`, `credibility_rating`, `data_use_permissions`
- `related_assumptions_json`, `originating_task_id`
- `verification_status` (`Pending | Approved | NeedsCorrection | Archived`), `version_number`, and `freshness_review_due`

---

## 2. Search-First Reuse, Versioning & Freshness Governance

- Authorized agents call `search_knowledge_library` before issuing external SERPAPI/Firecrawl calls to prevent redundant spend and duplicate retrievals.
- Entries past `freshness_review_due` are automatically flagged `isStale: true` (critical for time-sensitive domicile regulatory requirements).
- Administrators can **Approve**, mark **Needs Correction**, or **Archive** entries directly in `/admin/control-centre`, automatically incrementing `version_number` and recording `reviewed_by_user_id`.
