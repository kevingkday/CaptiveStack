# CaptiveStack — Live Agent Control Centre (`AGENT_CONTROL_CENTRE.md`)

**Route:** `/admin/control-centre` (strictly restricted to `Admin` and `CaptiveStackAdministrator` roles)  
**Graph Engine:** Svelte Flow (`@xyflow/svelte`)  
**API:** `GET /api/admin/control-centre/graph`  
**Event Store:** `agent_execution_events` (`drizzle/0009_agent_control_centre_research.sql`)  
**Event Bus & Graph Builder:** `src/lib/server/observability/event-bus.ts`

---

## 1. Architecture & Observability Guarantees

The Agent Control Centre provides a dedicated administrator and developer interface without cluttering or modifying the plain-English client workspace (`/workspace/[engagementId]`).

- **Live Execution Graph:** Renders the Lead Captive Consultant, all 12 registered specialist agents (visually distinguishing **Operational** agents from **Planned** capabilities with dashed borders), and shared tool hubs (`Python Actuarial Engine (17 Tools)` and `External Research (SERPAPI + Firecrawl)`).
- **10 Distinct Visual States:** `idle`, `working`, `researching`, `calculating`, `awaiting_information`, `awaiting_review`, `revising`, `completed`, `blocked`, and `failed`.
- **Animated Exchanges & Edge Inspection:** Active communications, task delegations, research queries, calculations, and revision requests animate between nodes. Clicking any edge reveals the exact persisted exchange (`eventType`, `fromAgent` → `toAgent`, `correlationId`, `summary`, structured payload, artifact references, and timestamp).
- **Live Polling & Historical Replay:** Supports 4-second live polling without page reloads and a **Replay Seq** slider (`0..N`) that deterministically reconstructs the graph at any historical sequence number.
- **Individual Agent Inspector:** Clicking any node displays operational status, current task, provider/model, reasoning effort, config version, accumulated duration, token consumption, actual API expenditure, objection/retry counts, and filtered observable activity.
- **Zero Fabricated Events / Zero Private Chain-of-Thought:** Only persisted tool actions, structured findings, communications, and objections are recorded; private model chain-of-thought is never exposed.
