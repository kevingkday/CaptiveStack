import type { Database } from '$lib/server/db';
import type { SuitabilityCategory } from '$lib/server/db/schema';
import type { DataProcessingPolicy, FallbackPolicy, ProviderEnv } from '$lib/server/ai/router';
import { executeAgentTask } from './registry';
import { runCaptiveStructuringAgent } from './captive-structuring';
import {
	validateLeadSuitabilityOutput,
	type SuitabilityValidationContext
} from './validation';

export interface SeparatedRecommendationStructure {
	currentRecommendedArrangement: string;
	potentialRiskFinancingOpportunities: string[];
	candidateRetentionScenarios: Array<{
		scenarioName: string;
		lineOfBusiness: string;
		description: string;
		preliminaryHypothesisNote: string;
	}>;
	furtherFeasibilityRecommended: 'RECOMMENDED' | 'CONDITIONAL' | 'NOT_RECOMMENDED' | 'DEFERRED';
	conditionsBeforeProceeding: string[];
}

export interface LeadSuitabilityAssessmentOutput {
	overallRecommendation: SuitabilityCategory;
	recommendationStructure?: SeparatedRecommendationStructure;
	executiveSummary: string;
	structureComparisonNotes: string;
	verifiedHistoricalFacts: string[];
	deterministicCalculationsCited: string[];
	aiInterpretations: string[];
	unverifiedEstimatesAndLimitations: string[];
	assumptionsRequiringActuarialReview: string[];
	keyAssumptions: string[];
	unresolvedIssues: string[];
	recommendedNextSteps: string[];
	riskLayerAssessments: Array<{
		lineOfBusiness: string;
		existingArrangementSummary: string;
		historicalClaimsSummary: string;
		exposureContext: string;
		proposedLayerDescription: string;
		attachmentPoint: number | null;
		layerLimit: number | null;
		aggregateCapNote: string;
		risksRemainingTraditional: string;
		volatilityAndCatastrophicRisks: string;
		reinsuranceRequirements: string;
		credibilityLimitations: string;
		suitabilityCategory: SuitabilityCategory;
		recommendedStructureHint: string;
		rationale: string;
		keyRisks: string;
		missingDataFlags: string;
		confidence: number;
	}>;
}

export const LEAD_SUITABILITY_SCHEMA = {
	name: 'preliminary_captive_suitability_assessment',
	strict: true,
	schema: {
		type: 'object',
		additionalProperties: false,
		required: [
			'overallRecommendation',
			'recommendationStructure',
			'executiveSummary',
			'structureComparisonNotes',
			'verifiedHistoricalFacts',
			'deterministicCalculationsCited',
			'aiInterpretations',
			'unverifiedEstimatesAndLimitations',
			'assumptionsRequiringActuarialReview',
			'keyAssumptions',
			'unresolvedIssues',
			'recommendedNextSteps',
			'riskLayerAssessments'
		],
		properties: {
			overallRecommendation: {
				type: 'string',
				enum: ['SUITABLE', 'PARTIAL', 'TRADITIONAL', 'INSUFFICIENT_INFO']
			},
			recommendationStructure: {
				type: 'object',
				additionalProperties: false,
				required: [
					'currentRecommendedArrangement',
					'potentialRiskFinancingOpportunities',
					'candidateRetentionScenarios',
					'furtherFeasibilityRecommended',
					'conditionsBeforeProceeding'
				],
				properties: {
					currentRecommendedArrangement: { type: 'string' },
					potentialRiskFinancingOpportunities: { type: 'array', items: { type: 'string' } },
					candidateRetentionScenarios: {
						type: 'array',
						items: {
							type: 'object',
							additionalProperties: false,
							required: ['scenarioName', 'lineOfBusiness', 'description', 'preliminaryHypothesisNote'],
							properties: {
								scenarioName: { type: 'string' },
								lineOfBusiness: { type: 'string' },
								description: { type: 'string' },
								preliminaryHypothesisNote: { type: 'string' }
							}
						}
					},
					furtherFeasibilityRecommended: {
						type: 'string',
						enum: ['RECOMMENDED', 'CONDITIONAL', 'NOT_RECOMMENDED', 'DEFERRED']
					},
					conditionsBeforeProceeding: { type: 'array', items: { type: 'string' } }
				}
			},
			executiveSummary: { type: 'string' },
			structureComparisonNotes: { type: 'string' },
			verifiedHistoricalFacts: { type: 'array', items: { type: 'string' } },
			deterministicCalculationsCited: { type: 'array', items: { type: 'string' } },
			aiInterpretations: { type: 'array', items: { type: 'string' } },
			unverifiedEstimatesAndLimitations: { type: 'array', items: { type: 'string' } },
			assumptionsRequiringActuarialReview: { type: 'array', items: { type: 'string' } },
			keyAssumptions: { type: 'array', items: { type: 'string' } },
			unresolvedIssues: { type: 'array', items: { type: 'string' } },
			recommendedNextSteps: { type: 'array', items: { type: 'string' } },
			riskLayerAssessments: {
				type: 'array',
				items: {
					type: 'object',
					additionalProperties: false,
					required: [
						'lineOfBusiness',
						'existingArrangementSummary',
						'historicalClaimsSummary',
						'exposureContext',
						'proposedLayerDescription',
						'attachmentPoint',
						'layerLimit',
						'aggregateCapNote',
						'risksRemainingTraditional',
						'volatilityAndCatastrophicRisks',
						'reinsuranceRequirements',
						'credibilityLimitations',
						'suitabilityCategory',
						'recommendedStructureHint',
						'rationale',
						'keyRisks',
						'missingDataFlags',
						'confidence'
					],
					properties: {
						lineOfBusiness: { type: 'string' },
						existingArrangementSummary: { type: 'string' },
						historicalClaimsSummary: { type: 'string' },
						exposureContext: { type: 'string' },
						proposedLayerDescription: { type: 'string' },
						attachmentPoint: { type: ['number', 'null'] },
						layerLimit: { type: ['number', 'null'] },
						aggregateCapNote: { type: 'string' },
						risksRemainingTraditional: { type: 'string' },
						volatilityAndCatastrophicRisks: { type: 'string' },
						reinsuranceRequirements: { type: 'string' },
						credibilityLimitations: { type: 'string' },
						suitabilityCategory: {
							type: 'string',
							enum: ['SUITABLE', 'PARTIAL', 'TRADITIONAL', 'INSUFFICIENT_INFO']
						},
						recommendedStructureHint: { type: 'string' },
						rationale: { type: 'string' },
						keyRisks: { type: 'string' },
						missingDataFlags: { type: 'string' },
						confidence: { type: 'number' }
					}
				}
			}
		}
	}
} as const;

export async function runPreliminarySuitabilityOrchestration(options: {
	db: Database | null;
	env?: ProviderEnv;
	runId: string;
	engagementId: string;
	clientContext: Record<string, unknown>;
	dataProcessingPolicy?: DataProcessingPolicy;
	fallbackPolicy?: FallbackPolicy;
}) {
	const contextJson = JSON.stringify(options.clientContext, null, 2);

	// Step 1: Delegate structure & layer evaluation to Captive Structuring Agent
	const structuringRes = await runCaptiveStructuringAgent({
		db: options.db,
		env: options.env,
		runId: options.runId,
		engagementId: options.engagementId,
		contextJson,
		dataProcessingPolicy: options.dataProcessingPolicy,
		fallbackPolicy: options.fallbackPolicy
	});

	const gateCovs = ((options.clientContext as any)?.dataQualityGate?.coverageAssessability || []) as Array<{
		lineOfBusiness: string;
		status: 'ASSESSABLE' | 'QUALIFIED' | 'INSUFFICIENT_DATA';
		limitations?: string[];
	}>;
	const canonPolicies = ((options.clientContext as any)?.insuranceProgram || []).map((p: any) => ({
		lineOfBusiness: String(p.lineOfBusiness || ''),
		annualPremium: typeof p.annualPremium === 'number' ? p.annualPremium : null,
		primaryLimit: p.coverages?.[0]?.limitAmount ?? null,
		effectiveDeductible: p.coverages?.[0]?.deductibleAmount ?? null
	}));
	const validationCtx: SuitabilityValidationContext = {
		coverageAssessability: gateCovs,
		canonicalPolicies: canonPolicies
	};

	// Step 2: Lead Captive Consultant reconciles & produces comprehensive Preliminary Suitability
	const leadRes = await executeAgentTask<LeadSuitabilityAssessmentOutput>({
		db: options.db,
		env: options.env,
		agentId: 'lead_captive_consultant',
		runId: options.runId,
		engagementId: options.engagementId,
		userPrompt: [
			'Synthesize the client’s reconciled Insurance Program, Deterministic Claims Analytics, Data-Quality Gate status, and Captive Structuring Agent findings into a Preliminary Captive Suitability Assessment.',
			'',
			'CRITICAL EVIDENCE, GATE & EPISTEMIC RULES:',
			'1. Do NOT assume a captive is the preferred outcome. Evaluate all 7 pathways objectively (traditional insurance, higher deductibles, unfunded self-insurance, existing group captive, new group captive, single-parent captive, partial captive retention + traditional excess).',
			'2. MANDATORY COMPLETENESS: Include an assessment entry in `riskLayerAssessments` for EVERY canonical insurance line in the client program (do NOT omit any line).',
			'2b. SEPARATED RECOMMENDATIONS: Populate `recommendationStructure` to explicitly separate (a) `currentRecommendedArrangement`, (b) `potentialRiskFinancingOpportunities`, (c) `candidateRetentionScenarios` (clearly labeled as preliminary hypotheses), (d) `furtherFeasibilityRecommended` (`RECOMMENDED` | `CONDITIONAL` | `NOT_RECOMMENDED` | `DEFERRED`), and (e) `conditionsBeforeProceeding`.',
			'3. MANDATORY GATE ENFORCEMENT: For any line marked INSUFFICIENT_DATA in `dataQualityGate.coverageAssessability`, you MUST set `suitabilityCategory` to `"INSUFFICIENT_INFO"` and explain the exact unresolved data/conflict restriction. For lines marked QUALIFIED, explicitly state the qualification.',
			'4. FACTUAL INTEGRITY: Existing premiums, limits, deductibles, and attachment points in `existingArrangementSummary` MUST match the canonical insuranceProgram records exactly. Clearly label all proposed retention layers as preliminary hypotheses requiring actuarial modeling.',
			'5. PROFESSIONAL REVIEW INTEGRITY: NEVER state or imply that actuarial, legal, tax, or regulatory review has confirmed or approved suitability. Explicitly state in `executiveSummary` that this is a preliminary AI-assisted assessment and NOT a signed actuarial opinion or completed feasibility study.',
			'6. Explicitly separate: `verifiedHistoricalFacts`, `deterministicCalculationsCited`, `aiInterpretations`, `unverifiedEstimatesAndLimitations`, and `assumptionsRequiringActuarialReview`.',
			'7. NEVER invent reinsurance pricing, collateral dollar requirements, capital contributions, or expected dollar savings.',
			'',
			'=== CLIENT PROGRAM, DETERMINISTIC CLAIMS & DATA-QUALITY GATE ===',
			contextJson,
			'',
			'=== CAPTIVE STRUCTURING AGENT FINDINGS ===',
			JSON.stringify(structuringRes.data, null, 2)
		].join('\n'),
		jsonSchema: LEAD_SUITABILITY_SCHEMA,
		validate: (data) => validateLeadSuitabilityOutput(data, validationCtx),
		maxRepairRetries: 1,
		dataProcessingPolicy: options.dataProcessingPolicy,
		fallbackPolicy: options.fallbackPolicy
	});

	return {
		structuring: structuringRes,
		lead: leadRes
	};
}

export interface IndependentReviewOutput {
	reviewVerdict: 'SOUND_WITH_QUALIFICATIONS' | 'REVISIONS_REQUIRED' | 'MATERIAL_DEFICIENCIES';
	executiveCritique: string;
	factualDiscrepanciesFound: string[];
	unsupportedAssumptionsChallenged: string[];
	missedRisksOrCoverages: string[];
	gateComplianceAudit: string;
	recommendedRevisions: string[];
}

export const INDEPENDENT_REVIEW_SCHEMA = {
	name: 'independent_suitability_review',
	strict: true,
	schema: {
		type: 'object',
		additionalProperties: false,
		required: [
			'reviewVerdict',
			'executiveCritique',
			'factualDiscrepanciesFound',
			'unsupportedAssumptionsChallenged',
			'missedRisksOrCoverages',
			'gateComplianceAudit',
			'recommendedRevisions'
		],
		properties: {
			reviewVerdict: {
				type: 'string',
				enum: ['SOUND_WITH_QUALIFICATIONS', 'REVISIONS_REQUIRED', 'MATERIAL_DEFICIENCIES']
			},
			executiveCritique: { type: 'string' },
			factualDiscrepanciesFound: { type: 'array', items: { type: 'string' } },
			unsupportedAssumptionsChallenged: { type: 'array', items: { type: 'string' } },
			missedRisksOrCoverages: { type: 'array', items: { type: 'string' } },
			gateComplianceAudit: { type: 'string' },
			recommendedRevisions: { type: 'array', items: { type: 'string' } }
		}
	}
} as const;

export async function runIndependentReviewAgent(options: {
	db: Database | null;
	env?: ProviderEnv;
	runId: string;
	engagementId: string;
	clientContext: Record<string, unknown>;
	leadAssessment: LeadSuitabilityAssessmentOutput;
	dataProcessingPolicy?: DataProcessingPolicy;
	fallbackPolicy?: FallbackPolicy;
}) {
	return executeAgentTask<IndependentReviewOutput>({
		db: options.db,
		env: options.env,
		agentId: 'independent_review',
		runId: options.runId,
		engagementId: options.engagementId,
		userPrompt: [
			'You are the cross-provider Independent Review Agent. Critically audit the Lead Captive Consultant’s Preliminary Suitability Assessment against the underlying canonical insurance program, deterministic claims analytics, and Data-Quality Decision Gate.',
			'Identify any factual errors (mismatched premiums/deductibles/attachment points), unsupported financial estimates, fabricated actuarial/legal approval claims, coverage-level gate violations, or missed catastrophic/systemic/credibility risks.',
			'',
			'=== AUTHORITATIVE EVIDENCE & GATE ===',
			JSON.stringify(options.clientContext, null, 2),
			'',
			'=== LEAD CONSULTANT ASSESSMENT TO AUDIT ===',
			JSON.stringify(options.leadAssessment, null, 2)
		].join('\n'),
		jsonSchema: INDEPENDENT_REVIEW_SCHEMA,
		maxRepairRetries: 1,
		dataProcessingPolicy: options.dataProcessingPolicy,
		fallbackPolicy: options.fallbackPolicy
	});
}
