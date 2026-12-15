# CaptiveStack — Independent Agent Configuration & Versioning (`AGENT_CONFIGURATION_AND_VERSIONING.md`)

**Module:** `src/lib/server/agents/config-versions.ts`  
**Tables:** `agent_config_versions`, `study_pinned_agent_versions` (`drizzle/0009_agent_control_centre_research.sql`)  
**UI:** `/admin/control-centre` → *Agent Configuration & Versions* tab

---

## 1. Independent Per-Agent Configuration

Every registered agent can be independently configured without editing application source code or redeploying:
- Description & responsibilities
- System instructions
- Primary provider & model (`openai`, `gemini`, `ollama`) + fallback models
- Reasoning effort (`low | medium | high`) and execution mode (`local | cloud | hybrid`)
- Authorized research tools & authorized calculation tools
- Knowledge library access toggle
- Execution budgets (`maxIterations`, `maxDurationSec`, `maxTokens`, `budgetUsd`)
- Review requirements, escalation rules, and output contract notes

---

## 2. Immutable Versioning, Study Pinning & Rollback

1. **Draft → Published → Archived:** Every edit creates a new immutable `version_number` (`v1.0`, `v2.0`, …). Publishing archives the prior version and updates `agent_configs` for **new** studies.
2. **Rollback:** Any archived version can be republished in one click (`rollbackConfigVersion`).
3. **Active Study Pinning:** `pinStudyAgentVersions()` pins every active study run to its originating `config_version_id`. Modifying an agent's published config never mutates an in-flight study. Explicit upgrades via `upgradePinnedStudyAgentVersion()` automatically invalidate any prior `Approved` `professional_reviews`.
4. **Non-Bypassable Guardrails:** `validateAgentInstructionsGuardrails()` rejects draft instructions attempting to bypass schema validation, security gates, tenant isolation, or human actuarial approval.
