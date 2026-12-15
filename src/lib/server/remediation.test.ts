import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
	computeDeterministicClaimsAnalytics,
	deduplicateClaims,
	normalizeLineOfBusiness,
	parseLossRunCsv,
	parseLossRunCsvWithDiagnostics
} from './analytics/claims';
import {
	detectFabricatedProfessionalApproval,
	validateCaptiveStructuringOutput,
	validateInsuranceProgramOutput,
	validateLeadSuitabilityOutput,
	validateLossRunExtractionOutput,
	validatePageRefAgainstPageCount
} from './agents/validation';
import {
	assertDataProcessingAuthorized,
	classifyFallbackTrigger,
	estimateApiCostUsd,
	providerSupportsBinaryAttachments,
	runStructuredCompletion,
	sanitizeSchemaForGemini
} from './ai/router';
import { buildCanonicalPolicyKey } from './reconciliation/program';
import { evaluateDataQualityGate } from './analytics/data-quality-gate';
import { generatePreliminarySuitabilityMarkdown } from './reports/preliminary-suitability';

describe('Remediation Phase 1.1: CSV header matching & diagnostics', () => {
	it('never matches "os" inside "Loss Date" as Outstanding Reserve', () => {
		const csv = [
			'Claim #,Policy Year,Loss Date,Report Date,Line of Business,Status,Paid Loss,Outstanding Reserve,LAE,Recoveries,Total Incurred,Deductible,Description',
			'PR-2022-CGL-0001,2022,2022-11-15,2022-11-20,Commercial General Liability,Open,165000.00,145000.00,52000.00,0.00,362000.00,25000.00,Shoring wall movement',
			'PR-2023-AUT-0002,2023,2023-04-08,2023-04-09,Commercial Automobile,Closed,12000.00,0.00,1500.00,2000.00,11500.00,10000.00,Dump truck collision',
			'Grand Total,,,,,,177000.00,145000.00,53500.00,2000.00,373500.00,,Summary'
		].join('\n');

		const diag = parseLossRunCsvWithDiagnostics(csv);
		assert.equal(diag.claims.length, 2);
		assert.equal(diag.columnMapping.lossDate, 2);
		assert.equal(diag.columnMapping.outstandingReserve, 7);
		assert.equal(diag.claims[0].outstandingReserve, 145000);
		assert.equal(diag.claims[1].outstandingReserve, 0);
		assert.equal(diag.claims[1].recoveries, 2000);
	});

	it('handles alternate carrier headers (O/S, DOL, ALAE, Subro) and flags missing required columns', () => {
		const altCsv = [
			'File #,DOL,LOB,Open/Closed,Indemnity Paid,O/S,ALAE,Subro,Net Incurred',
			'F-100,2024-02-10,Gen Liab,O,"$10,000","$25,000","$3,000","$0","$38,000"'
		].join('\n');
		const parsed = parseLossRunCsv(altCsv);
		assert.equal(parsed.length, 1);
		assert.equal(parsed[0].claimNumber, 'F-100');
		assert.equal(parsed[0].lineOfBusiness, 'Commercial General Liability');
		assert.equal(parsed[0].originalLineOfBusiness, 'Gen Liab');
		assert.equal(parsed[0].outstandingReserve, 25000);
		assert.equal(parsed[0].lae, 3000);

		const badCsv = 'Foo,Bar\n1,2';
		const badDiag = parseLossRunCsvWithDiagnostics(badCsv);
		assert.ok(badDiag.missingColumns.includes('paidLoss_or_incurredLoss'));
		assert.ok(badDiag.missingColumns.includes('lossDate_or_policyYear'));
	});
});

describe('Remediation Phase 1.2 & 1.3: Attachment safety & runtime schema validation', () => {
	it('rejects binary PDF attachments on providers that do not support them instead of silently dropping', async () => {
		assert.equal(providerSupportsBinaryAttachments('openai'), true);
		assert.equal(providerSupportsBinaryAttachments('gemini'), true);
		assert.equal(providerSupportsBinaryAttachments('ollama'), false);
		assert.equal(providerSupportsBinaryAttachments('anthropic'), false);

		await assert.rejects(
			() =>
				runStructuredCompletion({
					taskTier: 'document_extraction',
					systemPrompt: 'Extract claims',
					userPrompt: 'Extract claims',
					jsonSchema: { name: 'test', schema: { type: 'object' } },
					attachments: [{ fileName: 'lossrun.pdf', mimeType: 'application/pdf', base64Data: 'JVBERi0=' }],
					routeOverride: { provider: 'ollama', model: 'qwen2.5:14b' },
					env: { OLLAMA_BASE_URL: 'http://localhost:11434' }
				}),
			/cannot process raw binary attachments/i
		);
	});

	it('rejects out-of-range page refs, missing excerpts, and fabricated claim numbers', () => {
		assert.equal(validatePageRefAgainstPageCount('Page 2', 2).valid, true);
		assert.equal(validatePageRefAgainstPageCount('Page 5', 2).valid, false);

		const badLossRun = validateLossRunExtractionOutput(
			{
				carrierName: 'Carrier',
				isAggregateSummaryOnly: false,
				dataQualityNotes: '',
				claims: [
					{
						claimNumber: 'CLM99999',
						lineOfBusiness: 'General Liability',
						claimStatus: 'Open',
						paidLoss: 1000,
						outstandingReserve: 2000,
						lae: 500,
						incurredLoss: 3500,
						recoveries: 0,
						sourcePageRef: 'Page 5',
						sourceExcerpt: ''
					}
				]
			},
			{ pageCount: 2, sourceText: '[Page 1]\nPR-2022-CGL-0001 shoring wall claim' }
		);
		assert.equal(badLossRun.valid, false);
		assert.ok(badLossRun.errors.some((e) => e.includes('only has 2 page')));
		assert.ok(badLossRun.errors.some((e) => e.includes('sourceExcerpt')));
		assert.ok(badLossRun.errors.some((e) => e.includes('possible fabrication')));
	});

	it('rejects off-schema suitability and program outputs before DB persistence', () => {
		assert.equal(validateLeadSuitabilityOutput({ summary: 'off schema' }).valid, false);
		assert.equal(validateCaptiveStructuringOutput({ openMissingInfoCount: 5 }).valid, false);
		assert.equal(
			validateInsuranceProgramOutput({
				executiveSummary: 'ok',
				policies: [],
				programWideFindings: [],
				missingInformation: [{ category: 'CGL', question: 'Missing?', rationale: '', priority: 'Required' }]
			}).valid,
			false
		);
	});
});

describe('Remediation Phase 1.4 & 2.7-2.8: Policy identity, deduplication, LOB normalization & earned LR', () => {
	it('distinguishes distinct renewal periods even when policy numbers are identical', () => {
		const py2024 = buildCanonicalPolicyKey({
			lineOfBusiness: 'Commercial General Liability',
			policyNumber: 'NCA-CGL-88412',
			policyPeriodStart: '2024-10-01',
			policyPeriodEnd: '2025-10-01'
		});
		const py2025 = buildCanonicalPolicyKey({
			lineOfBusiness: 'Commercial General Liability',
			policyNumber: 'NCA-CGL-88412',
			policyPeriodStart: '2025-10-01',
			policyPeriodEnd: '2026-10-01'
		});
		assert.notEqual(py2024, py2025);
	});

	it('deduplicates confirmed duplicates, tracks updated valuations, and retains ambiguous records', () => {
		const base = {
			claimNumber: 'PR-2022-AUT-0100',
			policyYear: 2022,
			lossDate: '2022-11-10',
			lineOfBusiness: 'Commercial Automobile',
			claimStatus: 'Closed' as const,
			paidLoss: 10000,
			outstandingReserve: 0,
			lae: 1000,
			incurredLoss: 11000,
			recoveries: 0,
			valuationDate: '2026-11-30'
		};
		const confirmedDup = { ...base };
		const ambiguousSameVal = {
			...base,
			claimNumber: 'PR-2022-CGL-0200',
			lineOfBusiness: 'Commercial General Liability'
		};
		const ambiguousSecondComponent = {
			...ambiguousSameVal,
			paidLoss: 5000,
			incurredLoss: 6000
		};
		const olderVal = {
			...base,
			claimNumber: 'PR-2024-CGL-0300',
			valuationDate: '2026-09-30',
			outstandingReserve: 20000,
			incurredLoss: 31000
		};
		const newerVal = {
			...olderVal,
			valuationDate: '2026-11-30',
			outstandingReserve: 35000,
			incurredLoss: 46000
		};

		const res = deduplicateClaims([
			base,
			confirmedDup,
			ambiguousSameVal,
			ambiguousSecondComponent,
			olderVal,
			newerVal
		]);
		assert.equal(res.confirmedDuplicates.length, 1);
		assert.equal(res.supersededValuations.length, 1);
		assert.equal(res.ambiguousDuplicates.length, 1);
		// Active: 1 base + 2 ambiguous (never auto-deleted) + 1 newerVal = 4
		assert.equal(res.activeClaims.length, 4);
	});

	it('normalizes LOB aliases and computes exact historical earned-premium loss ratios', () => {
		assert.equal(normalizeLineOfBusiness('Auto - Fleet').canonical, 'Commercial Automobile');
		assert.equal(normalizeLineOfBusiness('Inland Marine / Equip').canonical, 'Contractors Equipment');
		assert.equal(normalizeLineOfBusiness('Gen Liab').canonical, 'Commercial General Liability');
		assert.equal(normalizeLineOfBusiness('Weird Custom Line').recognized, false);

		const analytics = computeDeterministicClaimsAnalytics(
			[
				{
					claimNumber: 'C1',
					policyYear: 2020,
					lineOfBusiness: 'Auto - Fleet',
					claimStatus: 'Closed',
					paidLoss: 40000,
					outstandingReserve: 0,
					lae: 5000,
					incurredLoss: 45000,
					recoveries: 0
				},
				{
					claimNumber: 'C2',
					policyYear: 2021,
					lineOfBusiness: 'Motor Vehicle',
					claimStatus: 'Closed',
					paidLoss: 50000,
					outstandingReserve: 0,
					lae: 5000,
					incurredLoss: 55000,
					recoveries: 0
				}
			],
			{
				historicalPremiums: [
					{ policyYear: 2020, lineOfBusiness: 'Commercial Automobile', amount: 80000, premiumBasis: 'earned' },
					{ policyYear: 2021, lineOfBusiness: 'Commercial Automobile', amount: 120000, premiumBasis: 'earned' }
				]
			}
		);

		assert.equal(analytics.byLineOfBusiness.length, 1);
		assert.equal(analytics.byLineOfBusiness[0].lineOfBusiness, 'Commercial Automobile');
		assert.equal(analytics.lossRatioBasis, 'historical_earned_premium');
		// 100,000 / 200,000 = 0.5000
		assert.equal(analytics.historicalLossRatio, 0.5);
		// Ex-LAE: 90,000 / 200,000 = 0.4500
		assert.equal(analytics.historicalLossRatioExLae, 0.45);
		assert.equal(analytics.laeIncludedInLossRatio, true);
		assert.equal(analytics.recoveriesNettedInLossRatio, true);
	});
});

describe('Remediation Phase 3.9: Data-Quality Decision Gate', () => {
	it('blocks suitability when unresolved High-severity conflicts exist, and allows qualified pass on warnings only', () => {
		const blocked = evaluateDataQualityGate({
			documents: [{ fileName: 'cgl.pdf', documentCategory: 'policy', parseStatus: 'Parsed' }],
			canonicalPolicyCount: 7,
			historicalPremiums: [{ policyYear: 2025, lineOfBusiness: 'Commercial Automobile', isMissing: false }],
			historicalExposures: [],
			claimsAnalytics: computeDeterministicClaimsAnalytics([
				{
					claimNumber: 'C1',
					policyYear: 2025,
					lineOfBusiness: 'Commercial Automobile',
					claimStatus: 'Closed',
					paidLoss: 10000,
					outstandingReserve: 0,
					lae: 0,
					incurredLoss: 10000,
					recoveries: 0
				}
			]),
			conflicts: [
				{
					conflictType: 'premium_mismatch',
					severity: 'High',
					status: 'Open',
					description: 'Broker CGL premium $265k conflicts with policy $298.5k'
				}
			],
			missingInfoRequests: [],
			failedAgentTasks: []
		});
		assert.equal(blocked.gateStatus, 'BLOCKED');
		assert.equal(blocked.canRunDefinitiveSuitability, false);
		assert.ok(blocked.blockingErrors.some((e) => e.code === 'UNRESOLVED_MATERIAL_CONFLICTS'));

		const qualified = evaluateDataQualityGate({
			documents: [{ fileName: 'cgl.pdf', documentCategory: 'policy', parseStatus: 'Parsed' }],
			canonicalPolicyCount: 7,
			historicalPremiums: [{ policyYear: 2025, lineOfBusiness: 'Commercial Automobile', isMissing: true }],
			historicalExposures: [],
			claimsAnalytics: computeDeterministicClaimsAnalytics([
				{
					claimNumber: 'C1',
					policyYear: 2025,
					lineOfBusiness: 'Commercial Automobile',
					claimStatus: 'Closed',
					paidLoss: 10000,
					outstandingReserve: 0,
					lae: 0,
					incurredLoss: 10000,
					recoveries: 0
				}
			]),
			conflicts: [],
			missingInfoRequests: [],
			failedAgentTasks: []
		});
		assert.equal(qualified.gateStatus, 'QUALIFIED_PASS');
		assert.equal(qualified.canRunQualifiedPreliminary, true);
	});

	it('classifies supplementary document failures as ConditionalLimitation rather than engagement-wide BlockingError', () => {
		const res = evaluateDataQualityGate({
			documents: [
				{ fileName: '01_CGL.pdf', documentCategory: 'policy', parseStatus: 'Parsed' },
				{ fileName: '02_Auto.pdf', documentCategory: 'policy', parseStatus: 'Parsed' },
				{ fileName: '11_Broker_Submission.pdf', documentCategory: 'quotation', parseStatus: 'Failed' }
			],
			canonicalPolicyCount: 2,
			canonicalLinesOfBusiness: ['Commercial General Liability', 'Commercial Automobile'],
			historicalPremiums: [
				{ policyYear: 2025, lineOfBusiness: 'Commercial General Liability', isMissing: false },
				{ policyYear: 2025, lineOfBusiness: 'Commercial Automobile', isMissing: false }
			],
			historicalExposures: [],
			claimsAnalytics: computeDeterministicClaimsAnalytics([
				{
					claimNumber: 'C1',
					policyYear: 2025,
					lineOfBusiness: 'Commercial Automobile',
					claimStatus: 'Closed',
					paidLoss: 10000,
					outstandingReserve: 0,
					lae: 0,
					incurredLoss: 10000,
					recoveries: 0
				}
			]),
			conflicts: [],
			missingInfoRequests: [],
			failedAgentTasks: []
		});
		assert.equal(res.gateStatus, 'QUALIFIED_PASS');
		assert.equal(res.blockingErrors.length, 0);
		assert.ok(res.conditionalLimitations.some((c) => c.code === 'SUPPLEMENTARY_DOC_PARSE_FAILED'));
		assert.equal(res.coverageAssessability.length, 2);
		assert.ok(res.coverageAssessability.every((c) => c.status === 'QUALIFIED'));
	});
});

describe('Remediation Phase 5: External policy guard, Gemini adapter, fallback & report generator', () => {
	it('blocks unauthorized external provider transmission and permits local Ollama', () => {
		assert.doesNotThrow(() =>
			assertDataProcessingAuthorized('ollama', { allowExternalProviders: false })
		);
		assert.throws(
			() => assertDataProcessingAuthorized('openai', { allowExternalProviders: false }),
			/External data processing policy violation/i
		);
		assert.throws(
			() =>
				assertDataProcessingAuthorized('gemini', {
					allowExternalProviders: true,
					allowedExternalProviders: ['openai']
				}),
			/not in allowedExternalProviders/i
		);
	});

	it('sanitizes nullable JSON schemas for Gemini and classifies fallback triggers & API costs', () => {
		const sanitized = sanitizeSchemaForGemini({
			type: 'object',
			additionalProperties: false,
			properties: {
				annualPremium: { type: ['number', 'null'] }
			}
		});
		assert.equal('additionalProperties' in sanitized, false);
		assert.deepEqual((sanitized.properties as any).annualPremium, {
			type: 'number',
			nullable: true
		});
		assert.equal(classifyFallbackTrigger(new Error('The operation was aborted due to timeout')), 'timeout');
		assert.equal(classifyFallbackTrigger(new Error('possible fabrication')), 'unsupported_citations');
		assert.equal(estimateApiCostUsd('ollama', 'qwen2.5:14b', 10000, 5000), 0);
		assert.ok(estimateApiCostUsd('openai', 'gpt-6.3-astra', 10000, 5000) > 0);
		assert.ok(estimateApiCostUsd('gemini', 'gemini-3.1-pro', 10000, 5000) > 0);
	});

	it('generates a complete preliminary suitability markdown report with non-actuarial disclaimer', () => {
		const ca = computeDeterministicClaimsAnalytics([
			{
				claimNumber: 'C1',
				policyYear: 2025,
				lineOfBusiness: 'Commercial Automobile',
				claimStatus: 'Closed',
				paidLoss: 15000,
				outstandingReserve: 0,
				lae: 1500,
				incurredLoss: 16500,
				recoveries: 0
			}
		]);
		const gate = evaluateDataQualityGate({
			documents: [{ fileName: 'auto.pdf', documentCategory: 'policy', parseStatus: 'Parsed' }],
			canonicalPolicyCount: 1,
			canonicalLinesOfBusiness: ['Commercial Automobile'],
			historicalPremiums: [{ policyYear: 2025, lineOfBusiness: 'Commercial Automobile', isMissing: false }],
			historicalExposures: [],
			claimsAnalytics: ca,
			conflicts: [],
			missingInfoRequests: [],
			failedAgentTasks: []
		});
		const md = generatePreliminarySuitabilityMarkdown({
			clientName: 'Pacific Ridge Civil Infrastructure Ltd.',
			jurisdiction: 'BC',
			industrySlug: 'contractors',
			engagementTitle: 'Preliminary Suitability',
			generatedAt: '2026-12-14T21:00:00Z',
			modelConfigurationLabel: 'Config A (ollama/qwen2.5:14b)',
			dataQualityGate: gate,
			policies: [],
			endorsements: [],
			conflicts: [],
			historicalPremiums: [],
			historicalExposures: [],
			claimsAnalytics: ca,
			missingInfoRequests: [],
			structuringOutput: null,
			leadOutput: null
		});
		assert.ok(md.includes('NOT** a signed actuarial opinion'));
		assert.ok(md.includes('## 10. Deterministic Financial Metrics Appendix'));
		assert.ok(md.includes('NO AUTHORIZED PROFESSIONAL REVIEW RECORDED'));
	});
});

describe('Frontier Phase: LR completeness, Equip alias, code-level gate & professional review controls', () => {
	it('normalizes bare "Equip" alias and separates complete vs matched-period historical loss ratios', () => {
		assert.equal(normalizeLineOfBusiness('Equip').canonical, 'Contractors Equipment');

		const analytics = computeDeterministicClaimsAnalytics(
			[
				{
					claimNumber: 'C1',
					policyYear: 2019,
					lineOfBusiness: 'Commercial Property',
					claimStatus: 'Closed',
					paidLoss: 20000,
					outstandingReserve: 0,
					lae: 0,
					incurredLoss: 20000,
					recoveries: 0
				},
				{
					claimNumber: 'C2',
					policyYear: 2020,
					lineOfBusiness: 'Commercial Property',
					claimStatus: 'Closed',
					paidLoss: 30000,
					outstandingReserve: 0,
					lae: 0,
					incurredLoss: 30000,
					recoveries: 0
				}
			],
			{
				// Missing 2019 premium -> 50% completeness
				historicalPremiums: [
					{ policyYear: 2020, lineOfBusiness: 'Commercial Property', amount: 60000, premiumBasis: 'earned' }
				]
			}
		);

		assert.equal(analytics.completeHistoricalLossRatio, null);
		assert.equal(analytics.matchedPeriodHistoricalLossRatio, 0.5); // 30,000 / 60,000 ONLY (2019 excluded from BOTH num & denom!)
		assert.equal(analytics.premiumCompletenessPct, 50);
		assert.equal(analytics.excludedPeriodsAndLines.length, 1);
		assert.equal(analytics.excludedPeriodsAndLines[0].policyYear, 2019);
	});

	it('enforces INSUFFICIENT_DATA gate, rejects fabricated actuarial approval, and catches invented Excess deductibles', () => {
		assert.ok(detectFabricatedProfessionalApproval('Actuarial review confirms suitability.').length > 0);
		assert.equal(detectFabricatedProfessionalApproval('Not a signed actuarial opinion; actuarial review is required.').length, 0);

		const invalidOutput = {
			overallRecommendation: 'PARTIAL',
			executiveSummary: 'Preliminary AI assessment. Actuarial review confirms suitability.',
			structureComparisonNotes: 'Compared all 7 pathways.',
			keyAssumptions: [],
			unresolvedIssues: [],
			riskLayerAssessments: [
				{
					lineOfBusiness: 'Commercial General Liability',
					existingArrangementSummary: '$50,000 deductible',
					proposedLayerDescription: '$50k - $250k',
					suitabilityCategory: 'SUITABLE', // VIOLATES INSUFFICIENT_DATA gate!
					rationale: 'Looks good.'
				},
				{
					lineOfBusiness: 'Excess Liability',
					existingArrangementSummary: 'Current arrangement includes $20,000 deductible per occurrence', // INVENTED!
					proposedLayerDescription: 'Keep traditional',
					suitabilityCategory: 'TRADITIONAL',
					rationale: 'Keep traditional.'
				}
			]
		};

		const res = validateLeadSuitabilityOutput(invalidOutput, {
			coverageAssessability: [
				{ lineOfBusiness: 'Commercial General Liability', status: 'INSUFFICIENT_DATA', limitations: ['Conflict'] }
			],
			canonicalPolicies: [
				{ lineOfBusiness: 'Excess Liability', annualPremium: 68000, primaryLimit: 15000000, effectiveDeductible: 0 }
			]
		});
		assert.equal(res.valid, false);
		assert.ok(res.errors.some((e) => e.includes('Coverage-level gate violation')));
		assert.ok(res.errors.some((e) => e.includes('completed actuarial confirmation')));
		assert.ok(res.errors.some((e) => e.includes('Factual mismatch on Excess Liability')));
	});
});
