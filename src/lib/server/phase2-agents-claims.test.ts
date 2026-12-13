import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
	computeDeterministicClaimsAnalytics,
	parseLossRunCsv
} from './analytics/claims';
import {
	AGENT_CATALOG,
	AGENT_IDS,
	isValidAgentId,
	resolveAgentConfig
} from './agents/registry';
import { LEAD_SUITABILITY_SCHEMA } from './agents/lead-consultant';
import { CAPTIVE_STRUCTURING_SCHEMA } from './agents/captive-structuring';
import { LOSS_RUN_EXTRACTION_SCHEMA } from './agents/claims-analysis';

describe('Phase 2: deterministic claims normalization & analytics', () => {
	it('parses CSV loss runs deterministically and skips total rows', () => {
		const csv = [
			'Claim #,Loss Date,Line,Status,Paid,Reserve,LAE,Incurred,Description',
			'CLM-001,2022-03-14,Commercial Auto,Closed,$12000,$0,$1500,$13500,Rear-end collision',
			'CLM-002,2023-07-19,General Liability,Open,$45000,$85000,$10000,$140000,Job site slip',
			'CLM-003,2024-01-10,Commercial Auto,Closed,$8000,$0,$500,$8500,Fender bender',
			'Total,,,,$65000,$85000,$12000,$162000,'
		].join('\n');

		const parsed = parseLossRunCsv(csv);
		assert.equal(parsed.length, 3);
		assert.equal(parsed[0].claimNumber, 'CLM-001');
		assert.equal(parsed[0].policyYear, 2022);
		assert.equal(parsed[1].claimStatus, 'Open');
		assert.equal(parsed[1].incurredLoss, 140000);
	});

	it('computes exact frequency, severity, large-loss, concentration, and loss ratio metrics', () => {
		const claims = [
			{
				policyYear: 2022,
				lineOfBusiness: 'Auto',
				claimStatus: 'Closed' as const,
				paidLoss: 10000,
				outstandingReserve: 0,
				lae: 1000,
				incurredLoss: 11000,
				recoveries: 0
			},
			{
				policyYear: 2023,
				lineOfBusiness: 'GL',
				claimStatus: 'Open' as const,
				paidLoss: 50000,
				outstandingReserve: 100000,
				lae: 10000,
				incurredLoss: 160000,
				recoveries: 0
			},
			{
				policyYear: 2024,
				lineOfBusiness: 'Auto',
				claimStatus: 'Closed' as const,
				paidLoss: 29000,
				outstandingReserve: 0,
				lae: 0,
				incurredLoss: 29000,
				recoveries: 0
			}
		];

		const metrics = computeDeterministicClaimsAnalytics(claims, {
			annualPremium: 200000,
			largeLossThreshold: 100000
		});

		assert.equal(metrics.totalClaims, 3);
		assert.equal(metrics.openClaims, 1);
		assert.equal(metrics.totalIncurred, 200000);
		assert.equal(metrics.medianSeverity, 29000);
		assert.equal(metrics.largestClaim, 160000);
		assert.equal(metrics.largeLossCount, 1);
		assert.equal(metrics.yearsAnalyzed, 3);
		// 200,000 / (200,000 * 3) = 0.3333
		assert.equal(metrics.historicalLossRatio, 0.3333);
		assert.equal(metrics.credibilityLevel, 'Low');
		assert.ok(metrics.dataQualityWarnings.some((w) => w.includes('High open-reserve share')));
	});

	it('never fabricates loss ratio when annualPremium is absent', () => {
		const metrics = computeDeterministicClaimsAnalytics([
			{
				policyYear: 2024,
				lineOfBusiness: 'GL',
				claimStatus: 'Closed',
				paidLoss: 5000,
				outstandingReserve: 0,
				lae: 0,
				incurredLoss: 5000,
				recoveries: 0
			}
		]);
		assert.equal(metrics.historicalLossRatio, null);
		assert.ok(metrics.dataQualityWarnings.some((w) => w.includes('Annual premium not yet linked')));
	});
});

describe('Phase 2: independent modular agent registry & schemas', () => {
	it('registers all 12 specialist agents independently with current models', () => {
		assert.equal(AGENT_IDS.length, 12);
		assert.equal(isValidAgentId('lead_captive_consultant'), true);
		assert.equal(isValidAgentId('regulatory'), true);
		assert.equal(isValidAgentId('independent_review'), true);
		assert.equal(isValidAgentId('nonexistent_agent'), false);

		assert.equal(AGENT_CATALOG.lead_captive_consultant.defaultModel, 'gpt-6.3-astra');
		assert.equal(AGENT_CATALOG.captive_structuring.defaultModel, 'gpt-6.2-sol');
		assert.equal(AGENT_CATALOG.claims_analysis.defaultModel, 'gpt-6.1-terra');
	});

	it('resolves default agent config cleanly when DB is null', async () => {
		const cfg = await resolveAgentConfig(null, 'lead_captive_consultant', {
			OPENAI_API_KEY: 'sk-test'
		});
		assert.equal(cfg.enabled, true);
		assert.equal(cfg.provider, 'openai');
		assert.equal(cfg.model, 'gpt-6.3-astra');
		assert.equal(cfg.promptVersion, 'v1');
		assert.equal(cfg.hasDbOverride, false);
	});

	it('enforces strict JSON schemas for Claims, Structuring, and Lead Suitability agents', () => {
		assert.equal(LOSS_RUN_EXTRACTION_SCHEMA.strict, true);
		assert.equal(CAPTIVE_STRUCTURING_SCHEMA.strict, true);
		assert.equal(LEAD_SUITABILITY_SCHEMA.strict, true);
	});
});
