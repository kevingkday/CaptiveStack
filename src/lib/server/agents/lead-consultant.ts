import type { Database } from '$lib/server/db';
import type { SuitabilityCategory } from '$lib/server/db/schema';
import type { ProviderEnv } from '$lib/server/ai/router';
import { executeAgentTask } from './registry';
import { runCaptiveStructuringAgent } from './captive-structuring';

export interface LeadSuitabilityAssessmentOutput {
	overallRecommendation: SuitabilityCategory;
	executiveSummary: string;
	structureComparisonNotes: string;
	keyAssumptions: string[];
	unresolvedIssues: string[];
	riskLayerAssessments: Array<{
		lineOfBusiness: string;
		proposedLayerDescription: string;
		attachmentPoint: number | null;
		layerLimit: number | null;
		aggregateCapNote: string;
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
			'executiveSummary',
			'structureComparisonNotes',
			'keyAssumptions',
			'unresolvedIssues',
			'riskLayerAssessments'
		],
		properties: {
			overallRecommendation: {
				type: 'string',
				enum: ['SUITABLE', 'PARTIAL', 'TRADITIONAL', 'INSUFFICIENT_INFO']
			},
			executiveSummary: { type: 'string' },
			structureComparisonNotes: { type: 'string' },
			keyAssumptions: { type: 'array', items: { type: 'string' } },
			unresolvedIssues: { type: 'array', items: { type: 'string' } },
			riskLayerAssessments: {
				type: 'array',
				items: {
					type: 'object',
					additionalProperties: false,
					required: [
						'lineOfBusiness',
						'proposedLayerDescription',
						'attachmentPoint',
						'layerLimit',
						'aggregateCapNote',
						'suitabilityCategory',
						'recommendedStructureHint',
						'rationale',
						'keyRisks',
						'missingDataFlags',
						'confidence'
					],
					properties: {
						lineOfBusiness: { type: 'string' },
						proposedLayerDescription: { type: 'string' },
						attachmentPoint: { type: ['number', 'null'] },
						layerLimit: { type: ['number', 'null'] },
						aggregateCapNote: { type: 'string' },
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

/**
 * Orchestrates Phase 2 Preliminary Captive Suitability Assessment:
 * 1. Invokes the Captive Structuring Agent on the verified Program + Deterministic Claims data.
 * 2. Invokes the Lead Captive Consultant Agent (gpt-6.3-astra) to synthesize, reconcile gaps,
 *    and classify every individual coverage layer into the 4 suitability categories.
 */
export async function runPreliminarySuitabilityOrchestration(options: {
	db: Database | null;
	env?: ProviderEnv;
	runId: string;
	engagementId: string;
	clientContext: Record<string, unknown>;
}) {
	const contextJson = JSON.stringify(options.clientContext, null, 2);

	// Step 1: Delegate structure & layer evaluation to Captive Structuring Agent
	const structuringRes = await runCaptiveStructuringAgent({
		db: options.db,
		env: options.env,
		runId: options.runId,
		engagementId: options.engagementId,
		contextJson
	});

	// Step 2: Lead Captive Consultant (gpt-6.3-astra) reconciles & produces Preliminary Suitability
	const leadRes = await executeAgentTask<LeadSuitabilityAssessmentOutput>({
		db: options.db,
		env: options.env,
		agentId: 'lead_captive_consultant',
		runId: options.runId,
		engagementId: options.engagementId,
		userPrompt: [
			'Synthesize the client’s extracted Insurance Program, Deterministic Claims Analytics, and Captive Structuring Agent findings into a Preliminary Captive Suitability Assessment.',
			'CRITICAL RULES:',
			'1. Do NOT assume a captive makes sense. If data is thin/uncredible, classify affected layers as INSUFFICIENT_INFO or TRADITIONAL.',
			'2. Evaluate individual risk layers (working layer vs. buffer/excess vs. catastrophic), NOT whole policies as indivisible blocks.',
			'3. Never fabricate claims, premiums, or actuarial projections. State clearly that this is an AI-assisted preliminary assessment and NOT a signed actuarial opinion.',
			'',
			'=== CLIENT PROGRAM & DETERMINISTIC CLAIMS DATA ===',
			contextJson,
			'',
			'=== CAPTIVE STRUCTURING AGENT FINDINGS ===',
			JSON.stringify(structuringRes.data, null, 2)
		].join('\n'),
		jsonSchema: LEAD_SUITABILITY_SCHEMA
	});

	return {
		structuring: structuringRes,
		lead: leadRes
	};
}
