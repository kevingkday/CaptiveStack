# CaptiveStack E2E Suitability Benchmark

Repeatable, isolated end-to-end test suite for evaluating CaptiveStack's captive suitability assessment workflow whenever agent prompts, models, calculation functions, or application workflows change.

**All client data, policies, financials, and claims in this directory are 100% synthetic (`SEED = 20261214`).**

## Directory Layout

- `config.py` — Deterministic seed and synthetic client profile (**Pacific Ridge Civil Infrastructure Ltd.**, BC civil contractor).
- `generate_data.py` — Generates `data/clean/` and `data/challenging/` structured datasets, machine-readable `ground_truth.json`, and `complications_log.json`.
- `generate_documents.py` — Generates 11 upload-ready PDFs & CSVs per variant in `documents/clean/` and `documents/challenging/` (uses PyMuPDF + optional local Ollama `qwen2.5:14b` for narrative prose while locking all structured figures).
- `local_doc_parser.py` — Zero-dependency local HTTP `/parse` service (stdlib + PyMuPDF) matching `services/doc-parser/main.py`.
- `run_e2e_benchmark.ts` — Runs actual CaptiveStack server modules (`analyzeInsuranceProgramDocument`, `runClaimsAnalysisAgent`, `computeDeterministicClaimsAnalytics`, `runPreliminarySuitabilityOrchestration`) in an isolated in-memory SQLite D1 database and in-memory R2 store. Never touches production data.
- `evaluate_results.py` — Scores `results/{variant}_run_output.json` against `data/{variant}/ground_truth.json` and writes `results/evaluation_metrics.json`.
- `results/EVALUATION_REPORT.md` — Initial baseline evaluation report.

## How to Run the Benchmark

### 1. Regenerate Synthetic Data & Ground Truth (Deterministic)
```powershell
python tests/e2e-benchmark/generate_data.py
```

### 2. Regenerate Realistic Insurance Documents (PDFs & CSVs)
```powershell
# Uses local Ollama qwen2.5:14b for narrative sections (or pass --no-llm for instant fallback prose)
python tests/e2e-benchmark/generate_documents.py
```

### 3. Start Local PDF Parser (Terminal 1)
```powershell
python tests/e2e-benchmark/local_doc_parser.py
```

### 4. Execute Isolated E2E Workflow (Terminal 2)
```powershell
# Default: local Ollama qwen2.5:14b (zero API cost)
npx tsx tests/e2e-benchmark/run_e2e_benchmark.ts --variant both

# Or evaluate against a cloud provider (set OPENAI_API_KEY, GEMINI_API_KEY, or ANTHROPIC_API_KEY)
$env:OPENAI_API_KEY = "sk-..."
npx tsx tests/e2e-benchmark/run_e2e_benchmark.ts --variant both
```

### 5. Score Results Against Ground Truth
```powershell
python tests/e2e-benchmark/evaluate_results.py
```
