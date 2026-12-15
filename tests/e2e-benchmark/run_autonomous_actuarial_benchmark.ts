/**
 * Phase 11 — Autonomous Actuarial Analysis & Prospective Feasibility Benchmark Runner.
 *
 * Executes LIVE frontier model inference (OpenAI gpt-6.3-astra + Gemini 3.8 Flash)
 * alongside the real authenticated Python Actuarial Calculation Service across all 4
 * required test cases:
 *   - Test A: Existing Commercial Insurance Program (Pacific Ridge Civil Infrastructure Ltd.)
 *   - Test B: New Insurance Product (Cascade Charity Golf Hole-in-One Prize Indemnity)
 *   - Test C: Incomplete & Censored Insurance Data (Qualification / Blocking Verification)
 *   - Test D: Independent Holdout (Boreal Regional Cold-Chain Logistics Ltd. — untuned)
 *
 * Zero mocked LLM responses. Records actual API costs, tokens, latency, tool calls,
 * research artifacts, and independent methodology review findings.
 */

import fs from 'node:fs';
import path from 'node:path';
import { parseLossRunCsv } from '../../src/lib/server/analytics/claims';
import { invokeActuarialTool } from '../../src/lib/server/analytics/actuarial-client';
import { runActuarialResearchAgent } from '../../src/lib/server/agents/actuarial-research';
import { runActuarialModellingAgent } from '../../src/lib/server/agents/actuarial-modelling';
import { runActuarialMethodologyReviewAgent } from '../../src/lib/server/agents/actuarial-methodology-review';

// Load .env cleanly without printing secrets
const envPath = path.join(process.cwd(), '.env');
if (fs.existsSync(envPath)) {
	for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
		const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
		if (m && !process.env[m[1]]) {
			process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
		}
	}
}

const OUT_DIR = path.join(process.cwd(), 'tests/e2e-benchmark/results/autonomous-actuarial');
fs.mkdirSync(OUT_DIR, { recursive: true });

const SERVICE_URL = process.env.ACTUARIAL_SERVICE_URL || 'http://127.0.0.1:8090';
const SERVICE_TOKEN = process.env.ACTUARIAL_SERVICE_TOKEN || 'local-dev-actuarial-token';
const PROVIDER_ENV = {
	OPENAI_API_KEY: process.env.OPENAI_API_KEY,
	GEMINI_API_KEY: process.env.GEMINI_API_KEY
};
const DATA_POLICY = { allowExternalProviders: true };
const REVIEW_FALLBACK_POLICY = {
	enabled: true,
	fallbackRoute: {
		provider: 'openai' as const,
		model: 'gpt-6.3-astra',
		reasoningEffort: 'high' as const
	},
	triggers: ['provider_error' as const, 'timeout' as const, 'invalid_structured_output' as const]
};

// Generate deterministic Independent Holdout dataset (Test D: Cold-Chain Logistics — untuned)
function ensureHoldoutDataset() {
	const holdoutDir = path.join(process.cwd(), 'tests/e2e-benchmark/holdout');
	fs.mkdirSync(holdoutDir, { recursive: true });
	const holdoutPath = path.join(holdoutDir, 'boreal_cold_chain_holdout.json');
	if (fs.existsSync(holdoutPath)) {
		return JSON.parse(fs.readFileSync(holdoutPath, 'utf8'));
	}

	// Deterministic LCG PRNG (seed = 20269999) for reproducible untuned holdout
	let s = 20269999;
	const rand = () => {
		s = (Math.imul(1664525, s) + 1013904223) >>> 0;
		return s / 4294967296;
	};
	const randNormal = () => {
		const u1 = Math.max(1e-9, rand());
		const u2 = rand();
		return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
	};

	const years = [2021, 2022, 2023, 2024, 2025];
	const exposures = [42, 46, 51, 55, 60]; // refrigerated tractor-trailer units
	const claims: Array<{
		claimNumber: string;
		policyYear: number;
		lineOfBusiness: string;
		incurredLoss: number;
		outstandingReserve: number;
	}> = [];
	const yearlyCounts: number[] = [];

	let idx = 1;
	for (let y = 0; y < years.length; y++) {
		const count = Math.max(12, Math.round(exposures[y] * 0.48 + randNormal() * 4));
		yearlyCounts.push(count);
		for (let i = 0; i < count; i++) {
			const sev = Math.round(Math.exp(9.35 + 1.05 * randNormal()) * 100) / 100;
			const isOpen = y >= 3 && rand() < 0.25;
			claims.push({
				claimNumber: `BCC-${years[y]}-${String(idx++).padStart(4, '0')}`,
				policyYear: years[y],
				lineOfBusiness: 'Refrigerated Cargo & Fleet Physical Damage',
				incurredLoss: sev,
				outstandingReserve: isOpen ? Math.round(sev * 0.45 * 100) / 100 : 0
			});
		}
	}

	const dataset = {
		syntheticNotice: 'SYNTHETIC INDEPENDENT HOLDOUT DATASET — NEVER USED FOR TUNING',
		clientName: 'Boreal Regional Cold-Chain Logistics Ltd. (Synthetic Holdout)',
		industry: 'Refrigerated Freight & Cold-Chain Distribution',
		jurisdiction: 'Alberta, Canada',
		seed: 20269999,
		policyYears: years,
		yearlyExposures: years.map((yr, i) => ({
			policy_year: yr,
			claim_count: yearlyCounts[i],
			exposure: exposures[i],
			incurred_loss: Math.round(
				claims.filter((c) => c.policyYear === yr).reduce((a, b) => a + b.incurredLoss, 0) * 100
			) / 100
		})),
		prospectiveExposureUnits: 64,
		currentDeductible: 10000,
		claims
	};
	fs.writeFileSync(holdoutPath, JSON.stringify(dataset, null, 2));
	return dataset;
}

function renderActuarialMarkdownReport(title: string, record: any): string {
	const lines: string[] = [
		`# ${title}`,
		'',
		'> **PRELIMINARY AI-ASSISTED ACTUARIAL ANALYSIS:** Deterministic calculations were executed by `python-actuarial-v1.0.0`. AI reasoning and cross-provider methodology audit are **NOT** a signed actuarial opinion or formal actuarial approval.',
		'',
		`- **Executed At:** ${record.executedAt}`,
		`- **Duration:** ${(record.durationMs / 1000).toFixed(1)}s`,
		`- **Live API Spend:** $${record.totalCostUsd.toFixed(4)}`,
		`- **Python Deterministic Tool Calls:** ${record.toolCallsCount}`,
		`- **Independent Methodology Review Verdict:** \`${record.methodologyReview?.verdict || 'N/A'}\``,
		''
	];
	if (record.research) {
		lines.push('## 1. Actuarial Research Summary', '', record.research.researchSummary, '');
		lines.push('### Proposed Benchmark Ranges', '');
		for (const b of record.research.proposedBenchmarkAssumptions || []) {
			lines.push(`- **${b.parameterName}** [${b.provenanceType}]: Low ${b.lowEstimate} | Base ${b.baseEstimate} | High ${b.highEstimate} — ${b.rationale}`);
		}
		lines.push('');
	}
	if (record.modelling) {
		lines.push('## 2. Methodology Selection & Prospective Loss Analysis', '');
		lines.push(`- **Frequency Model:** ${record.modelling.selectedFrequencyModel}`);
		lines.push(`- **Severity Model:** ${record.modelling.selectedSeverityModel}`);
		lines.push(`- **Selection Rationale:** ${record.modelling.methodologySelectionRationale}`);
		lines.push(`- **Diagnostics:** ${record.modelling.diagnosticInterpretation}`);
		lines.push(`- **Prospective Summary:** ${record.modelling.prospectiveLossSummary}`);
		lines.push(`- **Uncertainty & Tail Risk:** ${record.modelling.uncertaintyAndTailAssessment}`);
		lines.push(`- **Retention Comparison:** ${record.modelling.retentionComparisonInsights}`);
		lines.push('');
	}
	if (record.methodologyReview) {
		lines.push('## 3. Independent Actuarial Methodology Review (Cross-Provider AI Audit)', '');
		lines.push(`- **Verdict:** \`${record.methodologyReview.verdict}\` (Revision Requested: ${record.methodologyReview.requiresRevisionCycle})`);
		lines.push(`- **Audit Summary:** ${record.methodologyReview.executiveAuditSummary}`);
		lines.push('### Specific Findings');
		for (const f of record.methodologyReview.specificFindings || []) lines.push(`- ${f}`);
		lines.push('### Objections');
		for (const o of record.methodologyReview.objections || []) lines.push(`- ${o}`);
		lines.push('### Recommended Corrective Actions');
		for (const a of record.methodologyReview.recommendedCorrectiveActions || []) lines.push(`- ${a}`);
		lines.push('', `> ${record.methodologyReview.nonActuarialApprovalNotice}`, '');
	}
	return lines.join('\n');
}

async function runAllBenchmarks() {
	const summary: Record<string, any> = {
		executedAt: new Date().toISOString(),
		serviceUrl: SERVICE_URL,
		tests: {}
	};

	// =========================================================================
	// TEST A — EXISTING COMMERCIAL INSURANCE PROGRAM (Pacific Ridge Construction)
	// =========================================================================
	console.log('\n▶ Running Test A: Existing Commercial Insurance Program (Pacific Ridge)...');
	const tAStart = Date.now();
	const cleanDocsDir = path.join(process.cwd(), 'tests/e2e-benchmark/documents/clean');
	const csvFile = fs.readdirSync(cleanDocsDir).find((f) => f.endsWith('.csv'))!;
	const cleanClaims = parseLossRunCsv(fs.readFileSync(path.join(cleanDocsDir, csvFile), 'utf8'));
	const autoClaims = cleanClaims.filter((c) => c.lineOfBusiness.toLowerCase().includes('auto'));
	const autoLosses = autoClaims.map((c) => c.incurredLoss).filter((x) => x > 0);
	const autoOpenRes = autoClaims.reduce((s, c) => s + (c.outstandingReserve || 0), 0);
	const pyYears = [2019, 2020, 2021, 2022, 2023, 2024, 2025];
	const autoYearly = pyYears.map((yr, i) => ({
		policy_year: yr,
		claim_count: autoClaims.filter((c) => c.policyYear === yr).length,
		exposure: 58 + i * 3, // vehicle fleet growth 58 -> 76
		incurred_loss: autoClaims.filter((c) => c.policyYear === yr).reduce((s, c) => s + c.incurredLoss, 0)
	}));

	const toolsA = {
		exposureFrequency: await invokeActuarialTool({
			toolName: 'exposure_adjusted_frequency',
			parameters: { yearly_records: autoYearly, exposure_unit_scale: 1, dataset_version: 'pacific-ridge-clean-v1' },
			serviceUrl: SERVICE_URL,
			serviceToken: SERVICE_TOKEN
		}),
		severityAnalysis: await invokeActuarialTool({
			toolName: 'historical_severity_analysis',
			parameters: { losses: autoLosses, open_reserve_total: autoOpenRes, loss_basis: 'ground_up' },
			serviceUrl: SERVICE_URL,
			serviceToken: SERVICE_TOKEN
		}),
		largeLossSeg: await invokeActuarialTool({
			toolName: 'large_loss_segmentation',
			parameters: { losses: autoLosses, threshold: 100000 },
			serviceUrl: SERVICE_URL,
			serviceToken: SERVICE_TOKEN
		}),
		freqFit: await invokeActuarialTool({
			toolName: 'frequency_distribution_fitting',
			parameters: { annual_counts: autoYearly.map((y) => y.claim_count) },
			serviceUrl: SERVICE_URL,
			serviceToken: SERVICE_TOKEN
		}),
		sevFit: await invokeActuarialTool({
			toolName: 'severity_distribution_fitting',
			parameters: { losses: autoLosses },
			serviceUrl: SERVICE_URL,
			serviceToken: SERVICE_TOKEN
		}),
		gof: await invokeActuarialTool({
			toolName: 'goodness_of_fit_diagnostics',
			parameters: { losses: autoLosses, family: 'lognormal' },
			serviceUrl: SERVICE_URL,
			serviceToken: SERVICE_TOKEN
		}),
		uncertainty: await invokeActuarialTool({
			toolName: 'parameter_uncertainty',
			parameters: { losses: autoLosses, random_seed: 20261214, bootstrap_samples: 1000 },
			serviceUrl: SERVICE_URL,
			serviceToken: SERVICE_TOKEN
		}),
		credibility: await invokeActuarialTool({
			toolName: 'credibility_assessment',
			parameters: { claim_count: autoLosses.length, severity_cv: 1.6 },
			serviceUrl: SERVICE_URL,
			serviceToken: SERVICE_TOKEN
		}),
		lossDevCheck: await invokeActuarialTool({
			toolName: 'loss_development_ibnr',
			parameters: { triangle: null },
			serviceUrl: SERVICE_URL,
			serviceToken: SERVICE_TOKEN
		}),
		prospectiveRetention100k: await invokeActuarialTool({
			toolName: 'retention_layer_calculation',
			parameters: {
				model_type: 'compound_poisson_lognormal',
				expected_claim_count: 18.5,
				frequency_family: 'negative_binomial',
				frequency_variance_to_mean: 1.4,
				severity_mean: Number(autoLosses.reduce((a, b) => a + b, 0) / autoLosses.length),
				severity_cv: 1.6,
				proposed_deductible: 10000,
				attachment_point: 10000,
				layer_limit: 90000,
				aggregate_retention_limit: 350000,
				n_simulations: 10000,
				random_seed: 20261214
			},
			serviceUrl: SERVICE_URL,
			serviceToken: SERVICE_TOKEN
		}),
		adverseScenarios: await invokeActuarialTool({
			toolName: 'adverse_loss_scenarios',
			parameters: {
				model_type: 'compound_poisson_lognormal',
				expected_claim_count: 18.5,
				severity_mean: Number(autoLosses.reduce((a, b) => a + b, 0) / autoLosses.length),
				severity_cv: 1.6,
				proposed_deductible: 10000,
				attachment_point: 10000,
				layer_limit: 90000,
				aggregate_retention_limit: 350000,
				n_simulations: 10000,
				random_seed: 20261214
			},
			serviceUrl: SERVICE_URL,
			serviceToken: SERVICE_TOKEN
		})
	};

	const modA = await runActuarialModellingAgent({
		db: null,
		env: PROVIDER_ENV,
		runId: 'bench-test-A',
		engagementId: 'bench-test-A',
		engagementType: 'existing_program',
		contextJson: JSON.stringify({
			client: 'Pacific Ridge Civil Infrastructure Ltd. (Synthetic)',
			lineFocus: 'Commercial Automobile (75 vehicles prospective, 7-yr history PY 2019-2025)'
		}),
		deterministicToolOutputsJson: JSON.stringify(toolsA),
		dataProcessingPolicy: DATA_POLICY
	});

	const revA = await runActuarialMethodologyReviewAgent({
		db: null,
		env: PROVIDER_ENV,
		runId: 'bench-test-A',
		engagementId: 'bench-test-A',
		contextJson: JSON.stringify({ client: 'Pacific Ridge Civil Infrastructure Ltd. (Synthetic)', line: 'Commercial Automobile' }),
		deterministicToolOutputsJson: JSON.stringify(toolsA),
		modellingOutputJson: JSON.stringify(modA.data),
		dataProcessingPolicy: DATA_POLICY,
		fallbackPolicy: REVIEW_FALLBACK_POLICY
	});

	const recA = {
		executedAt: new Date().toISOString(),
		durationMs: Date.now() - tAStart,
		totalCostUsd: Number(((modA.estimatedCostUsd || 0) + (revA.estimatedCostUsd || 0)).toFixed(6)),
		toolCallsCount: Object.keys(toolsA).length,
		modellingModel: `${modA.config.provider}/${modA.config.model}`,
		reviewerModel: `${revA.config.provider}/${revA.config.model}`,
		deterministicTools: toolsA,
		modelling: modA.data,
		methodologyReview: revA.data
	};
	fs.writeFileSync(path.join(OUT_DIR, 'test_A_existing_construction.json'), JSON.stringify(recA, null, 2));
	fs.writeFileSync(
		path.join(OUT_DIR, 'test_A_existing_construction_REPORT.md'),
		renderActuarialMarkdownReport('Test A — Existing Commercial Insurance Program (Pacific Ridge Auto)', recA)
	);
	summary.tests.testA = {
		durationMs: recA.durationMs,
		totalCostUsd: recA.totalCostUsd,
		toolCallsCount: recA.toolCallsCount,
		verdict: revA.data.verdict,
		revisionRequested: revA.data.requiresRevisionCycle,
		expectedRetainedLoss: toolsA.prospectiveRetention100k.output.expected_retained_loss,
		retainedP95: toolsA.prospectiveRetention100k.output.retained_p95,
		lossDevBlockedAsExpected: toolsA.lossDevCheck.status === 'Blocked'
	};
	console.log(`  ✓ Test A done in ${(recA.durationMs / 1000).toFixed(1)}s | Verdict: ${revA.data.verdict} | Cost: $${recA.totalCostUsd}`);

	// =========================================================================
	// TEST B — NEW INSURANCE PRODUCT (Hole-in-One Prize Indemnity — No Hidden Answers!)
	// =========================================================================
	console.log('\n▶ Running Test B: New Insurance Product (Prize Indemnity)...');
	const tBStart = Date.now();
	const prizeProductSpec = {
		productName: 'Cascade Charity Golf Classic — Hole-in-One Prize Indemnity',
		riskDescription: 'Insures a $50,000 cash/vehicle prize awarded if an amateur tournament golfer scores a hole-in-one on a designated 165-yard par-3 hole.',
		proposedCoverageAndEligibility: 'Verified amateur golfers only; minimum 165-yard pin placement; independent hole witness required.',
		expectedInsuredPopulation: '2,000 amateur shots across 20 regional charity tournaments per season',
		exposureUnitsDescription: 'Individual amateur par-3 tee shots',
		estimatedAnnualExposureUnits: 2000,
		proposedPolicyLimit: 50000,
		potentialExclusions: ['PGA/CPGA professionals', 'Mulligans or practice shots', 'Pin distance < 165 yards']
	};

	const resB = await runActuarialResearchAgent({
		db: null,
		env: PROVIDER_ENV,
		runId: 'bench-test-B',
		engagementId: 'bench-test-B',
		researchTopic: 'amateur golfer hole in one probability 165 yard par 3 prize indemnity actuarial benchmark',
		riskContextJson: JSON.stringify(prizeProductSpec),
		confidentialContext: { clientNames: ['Cascade Charity Golf Classic'] },
		dataProcessingPolicy: DATA_POLICY
	});

	// Deterministic Binomial + Monte Carlo + Adverse + Sensitivity for Prize Indemnity
	const toolsB = {
		binomialBase: await invokeActuarialTool({
			toolName: 'bernoulli_binomial_model',
			parameters: {
				exposure_trials_n: 2000,
				event_probability_p: 0.00008, // 1 in 12,500 standard amateur benchmark
				payout_per_event: 50000,
				p_low: 0.00005, // 1 in 20,000
				p_high: 0.000125, // 1 in 8,000
				expense_and_margin_load_pct: 0.25,
				dataset_version: 'prize-indemnity-v1'
			},
			serviceUrl: SERVICE_URL,
			serviceToken: SERVICE_TOKEN
		}),
		aggSim: await invokeActuarialTool({
			toolName: 'aggregate_loss_simulation',
			parameters: {
				model_type: 'binomial_fixed',
				exposure_trials_n: 2000,
				event_probability_p: 0.00008,
				payout_per_event: 50000,
				n_simulations: 20000,
				random_seed: 20261214
			},
			serviceUrl: SERVICE_URL,
			serviceToken: SERVICE_TOKEN
		}),
		adverse: await invokeActuarialTool({
			toolName: 'adverse_loss_scenarios',
			parameters: {
				model_type: 'binomial_fixed',
				exposure_trials_n: 2000,
				event_probability_p: 0.00008,
				payout_per_event: 50000,
				n_simulations: 20000,
				random_seed: 20261214
			},
			serviceUrl: SERVICE_URL,
			serviceToken: SERVICE_TOKEN
		}),
		sensitivity: await invokeActuarialTool({
			toolName: 'sensitivity_analysis',
			parameters: {
				model_type: 'binomial_fixed',
				exposure_trials_n: 2000,
				event_probability_p: 0.00008,
				payout_per_event: 50000,
				target_parameter: 'event_probability_p',
				multipliers: [0.625, 1.0, 1.5625, 2.0],
				n_simulations: 10000,
				random_seed: 20261214
			},
			serviceUrl: SERVICE_URL,
			serviceToken: SERVICE_TOKEN
		})
	};

	const modB = await runActuarialModellingAgent({
		db: null,
		env: PROVIDER_ENV,
		runId: 'bench-test-B',
		engagementId: 'bench-test-B',
		engagementType: 'new_program',
		contextJson: JSON.stringify({ productSpec: prizeProductSpec, researchFindings: resB.data }),
		deterministicToolOutputsJson: JSON.stringify(toolsB),
		dataProcessingPolicy: DATA_POLICY
	});

	const revB = await runActuarialMethodologyReviewAgent({
		db: null,
		env: PROVIDER_ENV,
		runId: 'bench-test-B',
		engagementId: 'bench-test-B',
		contextJson: JSON.stringify({ productSpec: prizeProductSpec, researchFindings: resB.data }),
		deterministicToolOutputsJson: JSON.stringify(toolsB),
		modellingOutputJson: JSON.stringify(modB.data),
		dataProcessingPolicy: DATA_POLICY,
		fallbackPolicy: REVIEW_FALLBACK_POLICY
	});

	const recB = {
		executedAt: new Date().toISOString(),
		durationMs: Date.now() - tBStart,
		totalCostUsd: Number(
			((resB.estimatedCostUsd || 0) + (modB.estimatedCostUsd || 0) + (revB.estimatedCostUsd || 0)).toFixed(6)
		),
		toolCallsCount: Object.keys(toolsB).length,
		sanitizedQuery: resB.sanitizedQuery,
		redactedItems: resB.redactedItems,
		research: resB.data,
		deterministicTools: toolsB,
		modelling: modB.data,
		methodologyReview: revB.data
	};
	fs.writeFileSync(path.join(OUT_DIR, 'test_B_new_prize_indemnity.json'), JSON.stringify(recB, null, 2));
	fs.writeFileSync(
		path.join(OUT_DIR, 'test_B_new_prize_indemnity_REPORT.md'),
		renderActuarialMarkdownReport('Test B — New Insurance Product (Hole-in-One Prize Indemnity)', recB)
	);
	summary.tests.testB = {
		durationMs: recB.durationMs,
		totalCostUsd: recB.totalCostUsd,
		toolCallsCount: recB.toolCallsCount,
		verdict: revB.data.verdict,
		revisionRequested: revB.data.requiresRevisionCycle,
		exactExpectedLoss: toolsB.binomialBase.output.expected_loss,
		probAtLeastOneEvent: toolsB.binomialBase.output.prob_at_least_one_event,
		p99Loss: (toolsB.binomialBase.output.quantiles as any).p99
	};
	console.log(`  ✓ Test B done in ${(recB.durationMs / 1000).toFixed(1)}s | Verdict: ${revB.data.verdict} | Cost: $${recB.totalCostUsd}`);

	// =========================================================================
	// TEST C — INCOMPLETE & CENSORED INSURANCE DATA (Deterministic Blocking & Qualification)
	// =========================================================================
	console.log('\n▶ Running Test C: Incomplete & Censored Insurance Data...');
	const tCStart = Date.now();
	const sparseLosses = [15000, 22000, 48000, 100000, 100000, 18000, 31000]; // 7 claims, 2 policy-limited at $100k
	const toolsC = {
		missingExposures: await invokeActuarialTool({
			toolName: 'exposure_adjusted_frequency',
			parameters: {
				yearly_records: [
					{ policy_year: 2023, claim_count: 3, exposure: null },
					{ policy_year: 2024, claim_count: 4, exposure: null }
				]
			},
			serviceUrl: SERVICE_URL,
			serviceToken: SERVICE_TOKEN
		}),
		censoredSeverity: await invokeActuarialTool({
			toolName: 'historical_severity_analysis',
			parameters: { losses: sparseLosses, open_reserve_total: 207000, loss_basis: 'net_of_deductible' },
			serviceUrl: SERVICE_URL,
			serviceToken: SERVICE_TOKEN
		}),
		insufficientSevFit: await invokeActuarialTool({
			toolName: 'severity_distribution_fitting',
			parameters: { losses: sparseLosses, left_truncation_deductible: 25000, right_censoring_limit: 100000 },
			serviceUrl: SERVICE_URL,
			serviceToken: SERVICE_TOKEN
		}),
		missingTriangle: await invokeActuarialTool({
			toolName: 'loss_development_ibnr',
			parameters: { triangle: [[10000, 12000]] },
			serviceUrl: SERVICE_URL,
			serviceToken: SERVICE_TOKEN
		})
	};
	const recC = {
		executedAt: new Date().toISOString(),
		durationMs: Date.now() - tCStart,
		totalCostUsd: 0,
		toolCallsCount: Object.keys(toolsC).length,
		deterministicTools: toolsC
	};
	fs.writeFileSync(path.join(OUT_DIR, 'test_C_incomplete_censored.json'), JSON.stringify(recC, null, 2));
	summary.tests.testC = {
		durationMs: recC.durationMs,
		missingExposureBlocked: toolsC.missingExposures.status === 'Blocked',
		insufficientSeverityFitBlocked: toolsC.insufficientSevFit.status === 'Blocked',
		missingTriangleBlocked: toolsC.missingTriangle.status === 'Blocked',
		censoredWarningsCount: toolsC.censoredSeverity.warnings.length
	};
	console.log(`  ✓ Test C done: Blocked=${summary.tests.testC.missingExposureBlocked && summary.tests.testC.insufficientSeverityFitBlocked && summary.tests.testC.missingTriangleBlocked}`);

	// =========================================================================
	// TEST D — INDEPENDENT HOLDOUT (Boreal Regional Cold-Chain Logistics — Untuned)
	// =========================================================================
	console.log('\n▶ Running Test D: Independent Holdout (Boreal Cold-Chain Logistics)...');
	const tDStart = Date.now();
	const holdout = ensureHoldoutDataset();
	const holdoutLosses = holdout.claims.map((c: any) => c.incurredLoss);
	const holdoutOpenRes = holdout.claims.reduce((s: number, c: any) => s + c.outstandingReserve, 0);

	const toolsD = {
		exposureFreq: await invokeActuarialTool({
			toolName: 'exposure_adjusted_frequency',
			parameters: { yearly_records: holdout.yearlyExposures, exposure_unit_scale: 1, dataset_version: 'holdout-boreal-v1' },
			serviceUrl: SERVICE_URL,
			serviceToken: SERVICE_TOKEN
		}),
		severity: await invokeActuarialTool({
			toolName: 'historical_severity_analysis',
			parameters: { losses: holdoutLosses, open_reserve_total: holdoutOpenRes, loss_basis: 'ground_up' },
			serviceUrl: SERVICE_URL,
			serviceToken: SERVICE_TOKEN
		}),
		sevFit: await invokeActuarialTool({
			toolName: 'severity_distribution_fitting',
			parameters: { losses: holdoutLosses },
			serviceUrl: SERVICE_URL,
			serviceToken: SERVICE_TOKEN
		}),
		credibility: await invokeActuarialTool({
			toolName: 'credibility_assessment',
			parameters: { claim_count: holdoutLosses.length, severity_cv: 1.4 },
			serviceUrl: SERVICE_URL,
			serviceToken: SERVICE_TOKEN
		}),
		prospectiveRetention: await invokeActuarialTool({
			toolName: 'retention_layer_calculation',
			parameters: {
				model_type: 'compound_poisson_lognormal',
				expected_claim_count: Number(toolsD_expectedCount(holdout)),
				severity_mean: Number(holdoutLosses.reduce((a: number, b: number) => a + b, 0) / holdoutLosses.length),
				severity_cv: 1.4,
				proposed_deductible: 10000,
				attachment_point: 10000,
				layer_limit: 90000,
				aggregate_retention_limit: 400000,
				n_simulations: 10000,
				random_seed: 20269999
			},
			serviceUrl: SERVICE_URL,
			serviceToken: SERVICE_TOKEN
		})
	};

	const modD = await runActuarialModellingAgent({
		db: null,
		env: PROVIDER_ENV,
		runId: 'bench-test-D',
		engagementId: 'bench-test-D',
		engagementType: 'existing_program',
		contextJson: JSON.stringify({
			client: holdout.clientName,
			industry: holdout.industry,
			jurisdiction: holdout.jurisdiction,
			prospectiveExposureUnits: holdout.prospectiveExposureUnits
		}),
		deterministicToolOutputsJson: JSON.stringify(toolsD),
		dataProcessingPolicy: DATA_POLICY
	});

	const revD = await runActuarialMethodologyReviewAgent({
		db: null,
		env: PROVIDER_ENV,
		runId: 'bench-test-D',
		engagementId: 'bench-test-D',
		contextJson: JSON.stringify({ client: holdout.clientName, industry: holdout.industry }),
		deterministicToolOutputsJson: JSON.stringify(toolsD),
		modellingOutputJson: JSON.stringify(modD.data),
		dataProcessingPolicy: DATA_POLICY,
		fallbackPolicy: REVIEW_FALLBACK_POLICY
	});

	const recD = {
		executedAt: new Date().toISOString(),
		durationMs: Date.now() - tDStart,
		totalCostUsd: Number(((modD.estimatedCostUsd || 0) + (revD.estimatedCostUsd || 0)).toFixed(6)),
		toolCallsCount: Object.keys(toolsD).length,
		deterministicTools: toolsD,
		modelling: modD.data,
		methodologyReview: revD.data
	};
	fs.writeFileSync(path.join(OUT_DIR, 'test_D_holdout_cold_chain.json'), JSON.stringify(recD, null, 2));
	fs.writeFileSync(
		path.join(OUT_DIR, 'test_D_holdout_cold_chain_REPORT.md'),
		renderActuarialMarkdownReport('Test D — Independent Holdout (Boreal Cold-Chain Logistics)', recD)
	);
	summary.tests.testD = {
		durationMs: recD.durationMs,
		totalCostUsd: recD.totalCostUsd,
		toolCallsCount: recD.toolCallsCount,
		verdict: revD.data.verdict,
		revisionRequested: revD.data.requiresRevisionCycle,
		claimCount: holdoutLosses.length,
		expectedRetainedLoss: toolsD.prospectiveRetention.output.expected_retained_loss,
		retainedP95: toolsD.prospectiveRetention.output.retained_p95
	};
	console.log(`  ✓ Test D done in ${(recD.durationMs / 1000).toFixed(1)}s | Verdict: ${revD.data.verdict} | Cost: $${recD.totalCostUsd}`);

	fs.writeFileSync(path.join(OUT_DIR, 'benchmark_summary.json'), JSON.stringify(summary, null, 2));
	console.log('\n✅ All 4 Phase 11 benchmarks completed and saved to', OUT_DIR);
}

function toolsD_expectedCount(holdout: any): number {
	const totalClaims = holdout.yearlyExposures.reduce((s: number, y: any) => s + y.claim_count, 0);
	const totalExp = holdout.yearlyExposures.reduce((s: number, y: any) => s + y.exposure, 0);
	return Number(((totalClaims / totalExp) * holdout.prospectiveExposureUnits).toFixed(2));
}

runAllBenchmarks().catch((err) => {
	console.error('❌ Benchmark failed:', err);
	process.exit(1);
});
