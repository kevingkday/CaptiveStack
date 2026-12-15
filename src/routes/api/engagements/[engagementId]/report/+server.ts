import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { desc, eq } from 'drizzle-orm';
import { getDb } from '$lib/server/db';
import {
	agentTasks,
	claimsAnalysisSnapshots,
	engagements,
	policyEndorsements,
	professionalReviews,
	reconciliationConflicts,
	riskLayerAssessments,
	suitabilityDecisions
} from '$lib/server/db/schema';
import { canAccessOrganization } from '$lib/server/auth/tenancy';
import { evaluateDataQualityGate } from '$lib/server/analytics/data-quality-gate';
import { generatePreliminarySuitabilityMarkdown } from '$lib/server/reports/preliminary-suitability';
import type {
	IndependentReviewOutput,
	LeadSuitabilityAssessmentOutput
} from '$lib/server/agents/lead-consultant';

export const GET: RequestHandler = async ({ params, locals, platform, url }) => {
	if (!locals.user) {
		throw error(401, 'Authentication required.');
	}
	if (!platform?.env?.DB) {
		throw error(503, 'Database binding unavailable.');
	}

	const db = getDb(platform.env.DB);
	const engagement = await db.query.engagements.findFirst({
		where: eq(engagements.id, params.engagementId),
		with: {
			client: true,
			documents: true,
			policies: { with: { coverages: true } },
			endorsements: { orderBy: [desc(policyEndorsements.createdAt)] },
			reconciliationConflicts: { orderBy: [desc(reconciliationConflicts.createdAt)] },
			historicalPremiums: true,
			historicalExposures: true,
			missingInfoRequests: true,
			claimsSnapshots: { orderBy: [desc(claimsAnalysisSnapshots.createdAt)], limit: 1 },
			riskLayerAssessments: { orderBy: [desc(riskLayerAssessments.createdAt)] },
			suitabilityDecisions: { orderBy: [desc(suitabilityDecisions.createdAt)], limit: 1 },
			professionalReviews: { orderBy: [desc(professionalReviews.updatedAt)] }
		}
	});

	if (!engagement) throw error(404, 'Engagement not found.');
	if (!canAccessOrganization(locals.user, engagement.organizationId)) {
		throw error(403, 'Forbidden.');
	}

	const latestSnapshot = engagement.claimsSnapshots?.[0] ?? null;
	const claimsAnalytics = latestSnapshot ? JSON.parse(latestSnapshot.metricsJson) : {
		engineVersion: 'deterministic-claims-v2',
		totalClaims: 0,
		openClaims: 0,
		closedClaims: 0,
		confirmedDuplicateCount: 0,
		ambiguousDuplicateCount: 0,
		totalPaid: 0,
		totalReserve: 0,
		openReserveRatioPct: 0,
		totalLae: 0,
		totalRecoveries: 0,
		totalIncurred: 0,
		completeHistoricalLossRatio: null,
		matchedPeriodHistoricalLossRatio: null,
		premiumCompletenessPct: 0,
		lossRatioBasis: 'unavailable',
		laeIncludedInLossRatio: true,
		recoveriesNettedInLossRatio: true,
		historicalLossRatioExLae: null,
		historicalLossRatioGrossOfRecoveries: null,
		excludedPeriodsAndLines: [],
		averageSeverity: 0,
		medianSeverity: 0,
		largestClaim: 0,
		largeLossThreshold: 100000,
		largeLossCount: 0,
		largeLossTotal: 0,
		top3ConcentrationPct: 0,
		credibilityLevel: 'Low',
		yearsAnalyzed: 0,
		byPolicyYear: [],
		byLineOfBusiness: []
	};

	const dataQualityGate = evaluateDataQualityGate({
		documents: (engagement.documents || []).map((d) => ({
			fileName: d.fileName,
			documentCategory: d.documentCategory,
			parseStatus: d.parseStatus
		})),
		canonicalPolicyCount: (engagement.policies || []).length,
		canonicalLinesOfBusiness: (engagement.policies || []).map((p) => p.lineOfBusiness),
		conflicts: (engagement.reconciliationConflicts || []).map((c) => ({
			conflictType: c.conflictType,
			severity: c.severity,
			status: c.status,
			lineOfBusiness: c.lineOfBusiness,
			description: c.description
		})),
		historicalPremiums: (engagement.historicalPremiums || []).map((h) => ({
			policyYear: h.policyYear,
			lineOfBusiness: h.lineOfBusiness,
			isMissing: h.isMissing
		})),
		historicalExposures: (engagement.historicalExposures || []).map((e) => ({
			policyYear: e.policyYear,
			exposureType: e.exposureType,
			isMissing: e.isMissing
		})),
		claimsAnalytics,
		missingInfoRequests: (engagement.missingInfoRequests || []).map((m) => ({
			priority: m.priority,
			status: m.status,
			question: m.question
		})),
		failedAgentTasks: []
	});

	const latestDecision = engagement.suitabilityDecisions?.[0] ?? null;
	const leadOutput: LeadSuitabilityAssessmentOutput | null = latestDecision
		? {
				overallRecommendation: latestDecision.overallRecommendation,
				recommendationStructure: latestDecision.recommendationStructureJson
					? JSON.parse(latestDecision.recommendationStructureJson)
					: undefined,
				executiveSummary: latestDecision.executiveSummary,
				structureComparisonNotes: latestDecision.structureComparisonNotes || '',
				verifiedHistoricalFacts: [],
				deterministicCalculationsCited: [],
				aiInterpretations: [],
				unverifiedEstimatesAndLimitations: [],
				assumptionsRequiringActuarialReview: [],
				keyAssumptions: latestDecision.keyAssumptionsJson
					? JSON.parse(latestDecision.keyAssumptionsJson)
					: [],
				unresolvedIssues: latestDecision.unresolvedIssuesJson
					? JSON.parse(latestDecision.unresolvedIssuesJson)
					: [],
				recommendedNextSteps: [],
				riskLayerAssessments: (engagement.riskLayerAssessments || []).map((r) => ({
					lineOfBusiness: r.lineOfBusiness,
					existingArrangementSummary: '',
					historicalClaimsSummary: '',
					exposureContext: '',
					proposedLayerDescription: r.proposedLayerDescription,
					attachmentPoint: r.attachmentPoint,
					layerLimit: r.layerLimit,
					aggregateCapNote: r.aggregateCapNote || '',
					risksRemainingTraditional: '',
					volatilityAndCatastrophicRisks: '',
					reinsuranceRequirements: '',
					credibilityLimitations: '',
					suitabilityCategory: r.suitabilityCategory,
					recommendedStructureHint: r.recommendedStructureHint || '',
					rationale: r.rationale,
					keyRisks: r.keyRisks || '',
					missingDataFlags: r.missingDataFlags || '',
					confidence: r.confidence
				}))
			}
		: null;

	const tasks = await db.query.agentTasks.findMany({
		where: eq(agentTasks.engagementId, engagement.id),
		orderBy: [desc(agentTasks.createdAt)],
		limit: 20
	});
	const indepTask = tasks.find(
		(t) => t.agentId === 'independent_review' && t.status === 'Completed' && t.outputJson
	);
	let independentReviewOutput: IndependentReviewOutput | null = null;
	if (indepTask?.outputJson) {
		try {
			independentReviewOutput = JSON.parse(indepTask.outputJson) as IndependentReviewOutput;
		} catch {
			independentReviewOutput = null;
		}
	}

	const markdown = generatePreliminarySuitabilityMarkdown({
		clientName: engagement.client?.name || 'Client',
		jurisdiction: engagement.client?.jurisdiction || 'OTHER',
		industrySlug: engagement.client?.industrySlug || 'commercial',
		engagementTitle: engagement.title,
		generatedAt: new Date().toISOString().slice(0, 10),
		modelConfigurationLabel: 'CaptiveStack Preliminary Suitability Assessment',
		dataQualityGate,
		policies: (engagement.policies || []).map((p) => ({
			carrierName: p.carrierName,
			policyNumber: p.policyNumber,
			lineOfBusiness: p.lineOfBusiness,
			policyPeriodStart: p.policyPeriodStart,
			policyPeriodEnd: p.policyPeriodEnd,
			annualPremium: p.annualPremium,
			currency: p.currency,
			coverageTrigger: p.coverageTrigger,
			sourcePageRef: p.sourcePageRef,
			coverages: (p.coverages || []).map((c) => ({
				coverageName: c.coverageName,
				limitAmount: c.limitAmount,
				sublimitAmount: c.sublimitAmount,
				deductibleAmount: c.deductibleAmount,
				aggregateLimit: c.aggregateLimit,
				sourcePageRef: c.sourcePageRef,
				sourceExcerpt: c.sourceExcerpt
			}))
		})),
		endorsements: (engagement.endorsements || []).map((e) => ({
			endorsementNumber: e.endorsementNumber,
			lineOfBusiness: e.lineOfBusiness,
			title: e.title,
			effectSummary: e.effectSummary,
			appliedToCanonical: e.appliedToCanonical,
			sourcePageRef: e.sourcePageRef
		})),
		conflicts: (engagement.reconciliationConflicts || []).map((c) => ({
			conflictType: c.conflictType,
			lineOfBusiness: c.lineOfBusiness,
			severity: c.severity,
			status: c.status,
			description: c.description
		})),
		historicalPremiums: (engagement.historicalPremiums || []).map((h) => ({
			policyYear: h.policyYear,
			lineOfBusiness: h.lineOfBusiness,
			amount: h.amount,
			premiumBasis: h.premiumBasis,
			isMissing: h.isMissing
		})),
		historicalExposures: (engagement.historicalExposures || []).map((e) => ({
			policyYear: e.policyYear,
			exposureType: e.exposureType,
			value: e.value,
			unit: e.unit,
			isMissing: e.isMissing
		})),
		claimsAnalytics,
		missingInfoRequests: (engagement.missingInfoRequests || []).map((m) => ({
			priority: m.priority,
			category: m.category,
			question: m.question,
			rationale: m.rationale,
			status: m.status
		})),
		structuringOutput: null,
		leadOutput,
		independentReviewOutput,
		professionalReviews: (engagement.professionalReviews || []).map((r) => ({
			reviewStatus: r.reviewStatus,
			reviewerName: r.reviewerName,
			professionalRole: r.professionalRole,
			reviewDate: r.reviewDate,
			scopeOfReview: r.scopeOfReview,
			reviewedStudyVersion: r.reviewedStudyVersion,
			reviewerComments: r.reviewerComments,
			supportingOpinionRef: r.supportingOpinionRef
		}))
	});

	const safeClient = (engagement.client?.name || 'client').replace(/[^a-zA-Z0-9_-]+/g, '_');
	const isDownload = url.searchParams.get('download') === '1';

	return new Response(markdown, {
		status: 200,
		headers: {
			'Content-Type': 'text/markdown; charset=utf-8',
			...(isDownload
				? {
						'Content-Disposition': `attachment; filename="CaptiveStack_Preliminary_Suitability_${safeClient}.md"`
					}
				: {})
		}
	});
};
