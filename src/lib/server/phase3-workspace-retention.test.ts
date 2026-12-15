import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
// @ts-expect-error node:sqlite is built-in in Node 24+ (types package is @types/node 20)
import { DatabaseSync } from 'node:sqlite';
import { eq } from 'drizzle-orm';
import { getDb } from './db';
import {
	clients,
	engagementDocuments,
	engagements,
	professionalReviews,
	reconciliationConflicts
} from './db/schema';
import {
	persistDocumentFindingsIdempotently,
	reconcileEngagementProgram
} from './reconciliation/program';
import { evaluateStructuringCandidateScenarios } from './agents/captive-structuring';
import { validateLeadSuitabilityOutput } from './agents/validation';
import { AGENT_CATALOG } from './agents/registry';
import {
	compareRetentionScenarios,
	evaluateRetentionScenario,
	RETENTION_ENGINE_VERSION,
	type RetentionClaimInput
} from './analytics/retention-model';
import {
	FEASIBILITY_DAG_TEMPLATE,
	getReadySpecialistNodes,
	saveStudyAssumption
} from './agents/feasibility-orchestrator';
import {
	computeEngagementProgression,
	resolveWorkspacePermissions
} from './workspace/progression';

function createInMemoryD1() {
	const sqlite = new DatabaseSync(':memory:');
	const drizzleDir = path.join(process.cwd(), 'drizzle');
	const sqlFiles = fs
		.readdirSync(drizzleDir)
		.filter((f) => f.endsWith('.sql'))
		.sort();
	for (const f of sqlFiles) {
		const content = fs.readFileSync(path.join(drizzleDir, f), 'utf8');
		const stmts = content
			.split('--> statement-breakpoint')
			.map((s) => s.trim())
			.filter(Boolean);
		for (const stmt of stmts) {
			sqlite.exec(stmt);
		}
	}

	const d1Shim: any = {
		prepare(sql: string) {
			let bound: any[] = [];
			const stmtObj: any = {
				bind(...args: any[]) {
					bound = args;
					return stmtObj;
				},
				async all() {
					const s = sqlite.prepare(sql);
					const rows = s.all(...bound);
					return { results: rows, success: true, meta: {} };
				},
				async raw() {
					const s = sqlite.prepare(sql);
					const rows = s.all(...bound);
					return rows.map((r: any) => Object.values(r));
				},
				async run() {
					const s = sqlite.prepare(sql);
					const info = s.run(...bound);
					return { success: true, meta: info };
				},
				async first() {
					const s = sqlite.prepare(sql);
					return s.get(...bound) ?? null;
				}
			};
			return stmtObj;
		}
	};
	return getDb(d1Shim);
}

describe('Phase 1 — Suitability Completeness, Separated Recommendations & Hybrid Defaults', () => {
	const sevenCanonicalPolicies = [
		{ lineOfBusiness: 'Commercial General Liability', annualPremium: 245000 },
		{ lineOfBusiness: 'Commercial Automobile', annualPremium: 285000 },
		{ lineOfBusiness: 'Contractors Equipment', annualPremium: 138000 },
		{ lineOfBusiness: 'Commercial Property', annualPremium: 92000 },
		{ lineOfBusiness: 'Excess Liability', annualPremium: 115000 },
		{ lineOfBusiness: 'Cyber Liability', annualPremium: 42500 },
		{ lineOfBusiness: 'Directors and Officers Liability', annualPremium: 35000 }
	];

	it('rejects incomplete suitability output that silently omits canonical coverages', () => {
		const incomplete = {
			overallRecommendation: 'PARTIAL',
			executiveSummary: 'Preliminary AI-assisted assessment.',
			structureComparisonNotes: 'Evaluated alternatives.',
			keyAssumptions: ['Synthetic test'],
			unresolvedIssues: [],
			riskLayerAssessments: [
				{
					lineOfBusiness: 'Commercial General Liability',
					proposedLayerDescription: '$25k - $250k',
					suitabilityCategory: 'PARTIAL',
					rationale: 'Working layer shows moderate frequency.'
				},
				{
					lineOfBusiness: 'Commercial Automobile',
					proposedLayerDescription: '$10k - $100k',
					suitabilityCategory: 'SUITABLE',
					rationale: 'High frequency fleet claims.'
				}
			]
		};

		const res = validateLeadSuitabilityOutput(incomplete, {
			canonicalPolicies: sevenCanonicalPolicies
		});
		assert.equal(res.valid, false);
		assert.ok(
			res.errors.some((e) => e.includes('Incomplete suitability assessment') && e.includes('Excess Liability')),
			`Expected omitted-coverage error, got: ${res.errors.join('; ')}`
		);
	});

	it('accepts complete suitability output with separated recommendationStructure', () => {
		const complete = {
			overallRecommendation: 'PARTIAL',
			recommendationStructure: {
				currentRecommendedArrangement: 'Maintain traditional insurance while resolving open data gaps.',
				potentialRiskFinancingOpportunities: ['Group captive for Auto & CGL working layers'],
				candidateRetentionScenarios: [
					{
						scenarioName: 'Auto Working Layer',
						lineOfBusiness: 'Commercial Automobile',
						description: '$10k-$100k per claim',
						preliminaryHypothesisNote: 'Preliminary hypothesis requiring actuarial study.'
					}
				],
				furtherFeasibilityRecommended: 'CONDITIONAL',
				conditionsBeforeProceeding: ['Confirm package premium split', 'Obtain actuarial loss development']
			},
			executiveSummary: 'Preliminary AI-assisted assessment (not an actuarial opinion).',
			structureComparisonNotes: 'Compared all 7 pathways.',
			keyAssumptions: ['Reported historical losses'],
			unresolvedIssues: [],
			riskLayerAssessments: sevenCanonicalPolicies.map((p) => ({
				lineOfBusiness: p.lineOfBusiness,
				proposedLayerDescription: 'Preliminary hypothesis',
				suitabilityCategory: 'TRADITIONAL',
				rationale: 'Evidence-backed preliminary note.'
			}))
		};

		const res = validateLeadSuitabilityOutput(complete, {
			canonicalPolicies: sevenCanonicalPolicies
		});
		assert.equal(res.valid, true, `Unexpected validation errors: ${res.errors.join('; ')}`);
	});

	it('configures provisional hybrid default models by agent role', () => {
		assert.equal(AGENT_CATALOG.insurance_coverage.defaultProvider, 'ollama');
		assert.equal(AGENT_CATALOG.insurance_coverage.defaultModel, 'qwen2.5:14b');
		assert.equal(AGENT_CATALOG.captive_structuring.defaultProvider, 'openai');
		assert.equal(AGENT_CATALOG.captive_structuring.defaultModel, 'gpt-6.3-astra');
		assert.equal(AGENT_CATALOG.captive_structuring.defaultReasoningEffort, 'high');
		assert.equal(AGENT_CATALOG.lead_captive_consultant.defaultProvider, 'openai');
		assert.equal(AGENT_CATALOG.lead_captive_consultant.defaultModel, 'gpt-6.3-astra');
		assert.equal(AGENT_CATALOG.lead_captive_consultant.defaultReasoningEffort, 'high');
		assert.equal(AGENT_CATALOG.independent_review.defaultProvider, 'gemini');
		assert.equal(AGENT_CATALOG.independent_review.defaultModel, 'gemini-3.8-flash');
	});
});

describe('Phase 5 — Deterministic Risk Retention Modelling Engine', () => {
	const sampleClaims: RetentionClaimInput[] = [
		// PY 2022: 3 claims ($5k, $60k, $250k)
		{ claimNumber: 'C1', policyYear: 2022, lossDate: '2022-03-10', lineOfBusiness: 'Commercial Automobile', paidLoss: 5000, outstandingReserve: 0, incurredLoss: 5000, deductibleAmount: 5000 },
		{ claimNumber: 'C2', policyYear: 2022, lossDate: '2022-05-12', lineOfBusiness: 'Commercial Automobile', paidLoss: 60000, outstandingReserve: 0, incurredLoss: 60000, deductibleAmount: 5000 },
		{ claimNumber: 'C3', policyYear: 2022, lossDate: '2022-08-20', lineOfBusiness: 'Commercial Automobile', paidLoss: 250000, outstandingReserve: 0, incurredLoss: 250000, deductibleAmount: 5000 },
		// PY 2023: 2 claims on same date ($40k + $50k = $90k occurrence) + 1 confirmed duplicate
		{ claimNumber: 'C4', policyYear: 2023, lossDate: '2023-04-01', lineOfBusiness: 'Commercial Automobile', paidLoss: 40000, outstandingReserve: 0, incurredLoss: 40000, deductibleAmount: 5000 },
		{ claimNumber: 'C5', policyYear: 2023, lossDate: '2023-04-01', lineOfBusiness: 'Commercial Automobile', paidLoss: 50000, outstandingReserve: 0, incurredLoss: 50000, deductibleAmount: 5000 },
		{ claimNumber: 'C5-DUP', policyYear: 2023, lossDate: '2023-04-01', lineOfBusiness: 'Commercial Automobile', paidLoss: 50000, outstandingReserve: 0, incurredLoss: 50000, duplicateStatus: 'confirmed_duplicate' }
	];

	it('computes exact per-claim retention, layer limit, and annual aggregate stop-loss cap', () => {
		const res = evaluateRetentionScenario(sampleClaims, {
			scenarioName: 'Auto $10k-$100k ($120k Agg)',
			lineOfBusiness: 'Commercial Automobile',
			basis: 'per_claim',
			existingDeductible: 5000,
			proposedDeductible: 10000,
			attachmentPoint: 10000,
			layerLimit: 90000, // layer covers $10k to $100k
			aggregateRetentionLimit: 120000,
			lossBasisDeclared: 'ground_up'
		});

		assert.equal(res.engineVersion, RETENTION_ENGINE_VERSION);
		assert.equal(res.analysisBasis, 'RETROSPECTIVE_HISTORICAL_ONLY');
		assert.equal(res.eligibleClaimCount, 5);
		assert.equal(res.excludedDuplicateCount, 1);

		// PY 2022:
		// C1 ($5k): clientDed=$5k, layer=$0, excess=$0
		// C2 ($60k): clientDed=$10k, layer=$50k, excess=$0
		// C3 ($250k): clientDed=$10k, layer=$90k, excess=$150k
		// Gross layer = $140k -> capped by $120k agg -> layerRetained=$120k, aggRecovery=$20k
		// Total retained = $25k + $120k = $145k; Total transferred = $150k + $20k = $170k
		const py2022 = res.byPolicyYear.find((y) => y.policyYear === 2022)!;
		assert.equal(py2022.clientProposedDeductibleRetained, 25000);
		assert.equal(py2022.layerGrossLossBeforeAggCap, 140000);
		assert.equal(py2022.layerRetainedAfterAggCap, 120000);
		assert.equal(py2022.aggregateStopLossRecovery, 20000);
		assert.equal(py2022.totalRetainedByClientAndLayer, 145000);
		assert.equal(py2022.totalTransferred, 170000);
		assert.equal(py2022.aggregateCapBreached, true);
		assert.equal(res.totals.yearsBreachingAggregateCap, 1);
	});

	it('flags censored/net-of-deductible data and never invents ground-up losses', () => {
		const res = evaluateRetentionScenario(sampleClaims, {
			scenarioName: 'Lower Deductible Check',
			lineOfBusiness: 'Commercial Automobile',
			basis: 'per_claim',
			existingDeductible: 10000,
			proposedDeductible: 2500,
			attachmentPoint: 2500,
			layerLimit: 50000,
			aggregateRetentionLimit: null,
			lossBasisDeclared: 'net_of_deductible'
		});

		assert.equal(res.dataSuitabilityStatus, 'QUALIFIED_CENSORED_OR_IMMATURE');
		assert.ok(res.dataFlags.some((f) => f.code === 'CENSORED_BELOW_EXISTING_DEDUCTIBLE'));
		// Total historical incurred stays strictly equal to reported sum ($405k), never inflated
		assert.equal(res.totals.totalHistoricalIncurred, 405000);
	});

	it('groups same-date claims in per_occurrence mode and compares multiple scenarios', () => {
		const comp = compareRetentionScenarios(sampleClaims, [
			{
				scenarioName: 'Per-Claim',
				lineOfBusiness: 'Commercial Automobile',
				basis: 'per_claim',
				existingDeductible: 5000,
				proposedDeductible: 10000,
				attachmentPoint: 10000,
				layerLimit: 50000,
				aggregateRetentionLimit: null,
				lossBasisDeclared: 'ground_up'
			},
			{
				scenarioName: 'Per-Occurrence',
				lineOfBusiness: 'Commercial Automobile',
				basis: 'per_occurrence',
				existingDeductible: 5000,
				proposedDeductible: 10000,
				attachmentPoint: 10000,
				layerLimit: 50000,
				aggregateRetentionLimit: null,
				lossBasisDeclared: 'ground_up'
			}
		]);

		assert.equal(comp.scenarios.length, 2);
		assert.equal(comp.scenarios[0].evaluatedUnitCount, 5);
		assert.equal(comp.scenarios[1].evaluatedUnitCount, 4); // C4 + C5 grouped on 2023-04-01
		assert.ok(comp.scenarios[1].dataFlags.some((f) => f.code === 'OCCURRENCE_GROUPING_APPROXIMATION'));
	});
});

describe('Phases 2, 3 & 4 — Workspace RBAC, 9-Stage Progression & Feasibility DAG', () => {
	it('enforces RBAC view boundaries for Client, Reviewer, and Consultant roles', () => {
		const clientPerms = resolveWorkspacePermissions('AssociationMember');
		assert.deepEqual(clientPerms.allowedViews, ['client']);
		assert.equal(clientPerms.canManageReconciliation, false);
		assert.equal(clientPerms.canSubmitProfessionalReview, false);
		assert.equal(clientPerms.canAccessAdminAgents, false);

		const reviewerPerms = resolveWorkspacePermissions('AdviserReviewer');
		assert.equal(reviewerPerms.defaultView, 'reviewer');
		assert.equal(reviewerPerms.canSubmitProfessionalReview, true);
		assert.equal(reviewerPerms.canManageReconciliation, false);

		const adminPerms = resolveWorkspacePermissions('Admin');
		assert.equal(adminPerms.defaultView, 'consultant');
		assert.deepEqual(adminPerms.allowedViews, ['client', 'consultant', 'reviewer']);
		assert.equal(adminPerms.canManageReconciliation, true);
		assert.equal(adminPerms.canSubmitProfessionalReview, true);
	});

	it('marks Stage 6 (Financial feasibility) as upcoming and never operational', () => {
		const prog = computeEngagementProgression({
			hasClientProfile: true,
			totalDocuments: 5,
			parsedDocuments: 5,
			failedDocuments: 0,
			canonicalPoliciesCount: 7,
			openHighConflictsCount: 0,
			totalClaimsCount: 330,
			hasClaimsSnapshot: true,
			openRequiredQuestionsCount: 0,
			dataQualityGate: {
				gateStatus: 'PASS',
				canRunDefinitiveSuitability: true,
				canRunQualifiedPreliminary: true,
				summary: 'Passed',
				blockingErrors: [],
				conditionalLimitations: [],
				informationalWarnings: [],
				warnings: [],
				coverageAssessability: []
			},
			hasSuitabilityDecision: true,
			retentionScenariosCount: 2,
			hasIndependentAiReview: true,
			independentReviewVerdict: 'SOUND_WITH_QUALIFICATIONS',
			professionalReviews: [],
			hasRunningRun: false
		});

		assert.equal(prog.stages.length, 9);
		const stage6 = prog.stages.find((s) => s.stepNumber === 6)!;
		assert.equal(stage6.key, 'financial_feasibility');
		assert.equal(stage6.status, 'upcoming');
		assert.equal(stage6.operational, false);
	});

	it('unlocks specialist DAG nodes strictly when upstream dependencies complete', () => {
		const nodes = FEASIBILITY_DAG_TEMPLATE.map((t, i) => ({
			id: `n-${i}`,
			specialistRole: t.role,
			status: t.role === 'insurance_coverage_analysis' ? 'Completed' : 'Pending',
			dependsOnJson: JSON.stringify(t.dependsOn)
		}));

		const ready = getReadySpecialistNodes(nodes);
		assert.deepEqual(ready, ['claims_and_exposure_analysis']);
	});
});

describe('SQLite Integration — Package Reconciliation, Review Invalidation & Structuring Scenarios', () => {
	it('prevents package policy $92k double-counting deterministically and flags High conflict', async () => {
		const db = createInMemoryD1();
		const now = new Date().toISOString();
		const clientId = 'c-pkg-1';
		const engId = 'e-pkg-1';

		await db.insert(clients).values({
			id: clientId,
			name: 'Synthetic Civil Co',
			industrySlug: 'construction',
			jurisdiction: 'BC',
			createdAt: now,
			updatedAt: now
		});
		await db.insert(engagements).values({
			id: engId,
			clientId,
			title: 'Package Reconciliation Test',
			status: 'Intake',
			createdAt: now,
			updatedAt: now
		});
		await db.insert(engagementDocuments).values([
			{
				id: 'doc-pkg',
				engagementId: engId,
				documentCategory: 'policy',
				fileName: '03_Contractors_Equipment_and_Property_Package.pdf',
				fileType: 'application/pdf',
				blobKey: 'pkg.pdf',
				parseStatus: 'Parsed',
				createdAt: now
			},
			{
				id: 'doc-quote',
				engagementId: engId,
				documentCategory: 'quotation',
				fileName: '10_Broker_Submission.pdf',
				fileType: 'application/pdf',
				blobKey: 'quote.pdf',
				parseStatus: 'Parsed',
				createdAt: now
			}
		]);

		// Package PDF extracted as 1 combined $230,000 policy row under Contractors Equipment
		await persistDocumentFindingsIdempotently({
			db,
			engagementId: engId,
			sourceDocumentId: 'doc-pkg',
			documentCategory: 'policy',
			provider: 'openai',
			model: 'gpt-6.1-terra',
			pageCount: 4,
			analysis: {
				executiveSummary: 'Package policy for Contractors Equipment & Property.',
				policies: [
					{
						carrierName: 'Pacific Specialty Insurance',
						policyNumber: 'PKG-2025-001',
						lineOfBusiness: 'Contractors Equipment',
						policyPeriodStart: '2025-01-01',
						policyPeriodEnd: '2026-01-01',
						annualPremium: 230000,
						currency: 'CAD',
						coverageTrigger: 'Occurrence',
						namedInsureds: ['Synthetic Civil Co'],
						exposures: [],
						sourcePageRef: 'Page 1',
						verificationStatus: 'VERIFIED_PROVISION',
						confidence: 0.9,
						coverages: [],
						provisions: []
					}
				],
				endorsements: [],
				historicalPremiums: [],
				historicalExposures: [],
				programWideFindings: [],
				missingInformation: []
			}
		});

		// Broker Submission lists both Equipment ($138k) and Property ($92k) = $230k total
		await persistDocumentFindingsIdempotently({
			db,
			engagementId: engId,
			sourceDocumentId: 'doc-quote',
			documentCategory: 'quotation',
			provider: 'openai',
			model: 'gpt-6.1-terra',
			pageCount: 3,
			analysis: {
				executiveSummary: 'Broker submission.',
				policies: [
					{
						carrierName: 'Pacific Specialty Insurance',
						policyNumber: 'PKG-2025-001',
						lineOfBusiness: 'Contractors Equipment',
						policyPeriodStart: '2025-01-01',
						policyPeriodEnd: '2026-01-01',
						annualPremium: 138000,
						currency: 'CAD',
						coverageTrigger: 'Occurrence',
						namedInsureds: [],
						exposures: [],
						sourcePageRef: 'Page 2',
						verificationStatus: 'NEEDS_BROKER_REVIEW',
						confidence: 0.85,
						coverages: [],
						provisions: []
					},
					{
						carrierName: 'Pacific Specialty Insurance',
						policyNumber: 'PKG-2025-001',
						lineOfBusiness: 'Commercial Property',
						policyPeriodStart: '2025-01-01',
						policyPeriodEnd: '2026-01-01',
						annualPremium: 92000,
						currency: 'CAD',
						coverageTrigger: 'Occurrence',
						namedInsureds: [],
						exposures: [],
						sourcePageRef: 'Page 2',
						verificationStatus: 'NEEDS_BROKER_REVIEW',
						confidence: 0.85,
						coverages: [],
						provisions: []
					}
				],
				endorsements: [],
				historicalPremiums: [],
				historicalExposures: [],
				programWideFindings: [],
				missingInformation: []
			}
		});

		const recon = await reconcileEngagementProgram(db, engId);
		assert.equal(recon.totalCurrentAnnualPremium, 230000);
		assert.ok(recon.packageDoubleCountPrevented >= 1);

		const conflicts = await db.query.reconciliationConflicts.findMany({
			where: eq(reconciliationConflicts.engagementId, engId)
		});
		assert.ok(
			conflicts.some((c) => c.conflictType === 'package_premium_mismatch' && c.severity === 'High'),
			'Expected High-severity package_premium_mismatch conflict'
		);
	});

	it('automatically invalidates Approved professional reviews when a material assumption changes', async () => {
		const db = createInMemoryD1();
		const now = new Date().toISOString();
		const clientId = 'c-rev-1';
		const engId = 'e-rev-1';

		await db.insert(clients).values({
			id: clientId,
			name: 'Review Governance Co',
			industrySlug: 'construction',
			jurisdiction: 'BC',
			createdAt: now,
			updatedAt: now
		});
		await db.insert(engagements).values({
			id: engId,
			clientId,
			title: 'Review Invalidation Test',
			status: 'SuitabilityReview',
			createdAt: now,
			updatedAt: now
		});

		const revId = 'rev-approved-1';
		await db.insert(professionalReviews).values({
			id: revId,
			engagementId: engId,
			reviewStatus: 'Approved',
			reviewerName: 'Jane Actuary, FCAS',
			professionalRole: 'CasualtyActuary',
			reviewDate: '2026-12-14',
			scopeOfReview: 'Preliminary Suitability',
			reviewedStudyVersion: 'v1',
			createdAt: now,
			updatedAt: now
		});

		const { invalidatedReviewsCount } = await saveStudyAssumption(db, {
			engagementId: engId,
			category: 'Retention',
			title: 'Auto Working Layer Cap',
			valueText: '$250,000 per claim',
			rationale: 'Updated based on broker indication',
			isMaterial: true
		});

		assert.equal(invalidatedReviewsCount, 1);
		const updated = await db.query.professionalReviews.findFirst({
			where: eq(professionalReviews.id, revId)
		});
		assert.equal(updated?.reviewStatus, 'Invalidated');
		assert.ok(updated?.invalidatedAt);
		assert.ok(updated?.invalidationReason?.includes('Auto Working Layer Cap'));
	});

	it('evaluates Captive Structuring Agent candidate retention layers deterministically', () => {
		const claims: RetentionClaimInput[] = [
			{ claimNumber: 'A1', policyYear: 2024, lineOfBusiness: 'Commercial Automobile', paidLoss: 45000, outstandingReserve: 0, incurredLoss: 45000 },
			{ claimNumber: 'A2', policyYear: 2024, lineOfBusiness: 'Commercial Automobile', paidLoss: 180000, outstandingReserve: 0, incurredLoss: 180000 }
		];
		const comp = evaluateStructuringCandidateScenarios(claims, {
			structureOptionsEvaluation: [],
			candidateRetentionLayers: [
				{
					lineOfBusiness: 'Commercial Automobile',
					layerDescription: '$10k-$100k per claim',
					attachmentPoint: 10000,
					layerLimit: 90000,
					aggregateProtectionNote: 'None',
					retentionSuitabilityNote: 'Candidate working layer'
				},
				{
					lineOfBusiness: 'Commercial Automobile',
					layerDescription: '$25k-$150k per claim',
					attachmentPoint: 25000,
					layerLimit: 125000,
					aggregateProtectionNote: 'None',
					retentionSuitabilityNote: 'Higher attachment'
				}
			]
		});
		assert.ok(comp);
		assert.equal(comp!.scenarios.length, 2);
		assert.equal(comp!.analysisBasis, 'RETROSPECTIVE_HISTORICAL_ONLY');
	});
});
