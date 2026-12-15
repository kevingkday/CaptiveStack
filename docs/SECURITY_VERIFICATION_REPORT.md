# CaptiveStack — Security Verification Report (Phase 2)

**Audit Baseline:** `docs/ASSESSMENT_AND_ROADMAP.md` (December 12, 2026 findings)  
**Verification Suite:** `src/lib/server/phase4-autonomous-actuarial.test.ts`, `src/lib/server/security-surface.test.ts`, `src/lib/server/phase0-security.test.ts`, `src/lib/server/public-payload.test.ts`

---

## 1. Original Findings Verification Matrix

| Original Finding (`ASSESSMENT_AND_ROADMAP.md`) | Current Verification Status | Verified Control / Evidence |
| :--- | :--- | :--- |
| Public homepage (`/`) leaked `users`, `projects`, `memberSurveys`, `feasibilityAssessments`, `capitalReserves` | **Resolved & Verified** | `src/lib/server/public-payload.test.ts` confirms password hashes and intake tokens are stripped; public routes return sanitized marketing/sample data only. |
| Public `/feasibility` & `/capital` exposed D1 records; `/capital?/pledgeReserve` allowed unauthenticated writes | **Resolved & Verified** | `src/routes/capital/+page.server.ts` restricts live D1 listing to platform admins and enforces `PLEDGE_ALLOWED_ROLES` authentication on `pledgeReserve` (HTTP 401 when unauthenticated). |
| Unauthenticated document upload/download/extraction & arbitrary `r2Key` reads | **Resolved & Verified** | `/api/documents/upload` requires HMAC-signed expiring payload (`verifyUploadPayload`) + 25 MB cap; `/api/documents/download` enforces session or exact survey-token auth, `canAccessOrganization`, `isSafeBlobKey`, `X-Content-Type-Options: nosniff`, and `Cache-Control: private, no-store`. |
| Zero multi-tenant isolation across `/portal`, `/review`, `/workspace`, `/api/engagements/*` | **Resolved & Verified** | `canAccessOrganization()` enforced across workspace, report export, and feasibility APIs; verified with cross-tenant tests (`Tenant A` vs `Tenant B`) in `phase4-autonomous-actuarial.test.ts`. |
| Session cookie `secure: false` unconditionally | **Resolved & Verified** | `setSessionCookie()` (`src/lib/server/auth/index.ts`) defaults `secure = true`, `httpOnly: true`, `sameSite: 'lax'`. |
| Prompt injection via raw untrusted document text | **Resolved & Verified** | `wrapUntrustedDocumentContent()` delimits untrusted text; privileged calculation tools operate strictly on validated structured DB records, never raw document strings. |
| External AI data-processing authorization | **Resolved & Verified** | `assertDataProcessingAuthorized()` in `src/lib/server/ai/router.ts` blocks unauthorized external provider calls while permitting local Ollama; verified in `remediation.test.ts`. |
| External search query confidentiality leakage | **Resolved & Verified (New)** | `sanitizeExternalResearchQuery()` (`src/lib/server/security/guards.ts`) deterministically strips client names, policy numbers, claim IDs, emails, FEIN/SSN patterns, and phone numbers before any external search call. |
| Professional reviewer credential verification | **Resolved & Verified (New)** | Added `users.professional_credentials` & `users.credential_verified` (`drizzle/0008`); `canIssueFormalActuarialApproval()` blocks unverified/non-actuary users from issuing formal `CasualtyActuary` approval (HTTP 403). |
| Rate limiting on sensitive orchestration endpoints | **Resolved & Verified (New)** | Sliding-window `checkRateLimit()` enforced on `/api/engagements/[engagementId]/feasibility/start` (HTTP 429 on breach). |
| API credential handling | **Verified** | `OPENAI_API_KEY`, `GEMINI_API_KEY`, and `ACTUARIAL_SERVICE_TOKEN` remain server-side only; zero secrets in frontend bundles, logs, or reports. |
| Audit logging | **Verified** | Material uploads, decision gates, professional reviews, and invalidations write to `audit_logs` and `engagement_activity_events`. |

---

## 2. Remaining Pre-Production Security Hardening Recommendations

1. **Distributed Rate Limiting (Cloudflare WAF / Rate Limiting Binding):** Current `checkRateLimit()` uses in-isolate sliding windows; before onboarding production clients, add Cloudflare WAF rate-limiting rules at the edge so limits apply globally across all Worker isolates.
2. **Production Secret Rotation & mTLS for Python Actuarial Service:** Deploy `services/actuarial-engine/` behind Cloudflare Access Service Tokens or mTLS + rotated `ACTUARIAL_SERVICE_TOKEN` before processing live confidential client data.
3. **Human Credential Verification Workflow:** Populate `users.credential_verified` only via an out-of-band admin verification process against CAS/CIA/SOA actuarial directories.
