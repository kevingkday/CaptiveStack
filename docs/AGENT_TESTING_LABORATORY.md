# CaptiveStack — Individual Agent Testing Laboratory (`AGENT_TESTING_LABORATORY.md`)

**API:** `POST /api/admin/control-centre/lab`  
**Table:** `agent_lab_runs` (`drizzle/0009_agent_control_centre_research.sql`)  
**UI:** `/admin/control-centre` → *Agent Testing Laboratory* tab

---

## 1. Isolated Single-Agent Experimentation

Administrators can iteratively improve and benchmark any individual agent without rerunning the entire feasibility study or mutating active client engagements:

1. Select any registered agent (e.g., `actuarial_research`, `captive_structuring`, `independent_review`).
2. Pick a synthetic benchmark preset (`Hole-in-One Prize Indemnity`, `Pacific Ridge Commercial Auto`, `Boreal Cold-Chain Holdout`) or paste a historical task JSON snapshot.
3. Edit draft system instructions and choose provider/model/reasoning effort (comparing local Ollama vs. frontier OpenAI/Gemini).
4. Execute independently (`db: null` isolation ensures zero writes to active engagement tables).
5. Inspect complete observable output, automated schema compliance & completeness evaluation (`PASS | QUALIFIED`), token usage, actual API cost, and latency.
6. Preserve all lab runs in `agent_lab_runs` for side-by-side comparison before publishing a revised configuration version.
