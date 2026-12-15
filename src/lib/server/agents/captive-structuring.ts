import type { Database } from '$lib/server/db';
import type { DataProcessingPolicy, FallbackPolicy, ProviderEnv } from '$lib/server/ai/router';
import {
	compareRetentionScenarios,
	type RetentionClaimInput,
	type RetentionComparisonSummary,
	type RetentionScenarioParams
} from '$lib/server/analytics/retention-model';
import { executeAgentTask } from './registry';
import { validateCaptiveStructuringOutput } from './validation';

export interface CaptiveStructuringOutput {
	structureOptionsEvaluation: Array<{
		structureName: string;
		applicability: 'Recommended' | 'Viable' | 'NotRecommended' | 'InsufficientInfo';
		economicRationale: string;
		volatilityAndCollateralNotes: string;
		operationalComplexity: 'Low' | 'Medium' | 'High';
	}>;
	candidateRetentionLayers: Array<{
		lineOfBusiness: string;
		layerDescription: string;
		attachmentPoint: number | null;
		layerLimit: number | null;
		aggregateProtectionNote: string;
		retentionSuitabilityNote: string;
	}>;
}

export const CAPTIVE_STRUCTURING_SCHEMA = {
	name: 'captive_structuring_evaluation',
	strict: true,
	schema: {
		type: 'object',
		additionalProperties: false,
		required: ['structureOptionsEvaluation', 'candidateRetentionLayers'],
		properties: {
			structureOptionsEvaluation: {
				type: 'array',
				items: {
					type: 'object',
					additionalProperties: false,
					required: [
						'structureName',
						'applicability',
						'economicRationale',
						'volatilityAndCollateralNotes',
						'operationalComplexity'
					],
					properties: {
						structureName: { type: 'string' },
						applicability: {
							type: 'string',
							enum: ['Recommended', 'Viable', 'NotRecommended', 'InsufficientInfo']
						},
						economicRationale: { type: 'string' },
						volatilityAndCollateralNotes: { type: 'string' },
						operationalComplexity: { type: 'string', enum: ['Low', 'Medium', 'High'] }
					}
				}
			},
			candidateRetentionLayers: {
				type: 'array',
				items: {
					type: 'object',
					additionalProperties: false,
					required: [
						'lineOfBusiness',
						'layerDescription',
						'attachmentPoint',
						'layerLimit',
						'aggregateProtectionNote',
						'retentionSuitabilityNote'
					],
					properties: {
						lineOfBusiness: { type: 'string' },
						layerDescription: { type: 'string' },
						attachmentPoint: { type: ['number', 'null'] },
						layerLimit: { type: ['number', 'null'] },
						aggregateProtectionNote: { type: 'string' },
						retentionSuitabilityNote: { type: 'string' }
					}
				}
			}
		}
	}
} as const;

export async function runCaptiveStructuringAgent(options: {
	db: Database | null;
	env?: ProviderEnv;
	runId: string;
	engagementId: string;
	contextJson: string;
	normalizedClaims?: RetentionClaimInput[];
	dataProcessingPolicy?: DataProcessingPolicy;
	fallbackPolicy?: FallbackPolicy;
}) {
	const result = await executeAgentTask<CaptiveStructuringOutput>({
		db: options.db,
		env: options.env,
		agentId: 'captive_structuring',
		runId: options.runId,
		engagementId: options.engagementId,
		userPrompt: [
			'Evaluate ALL SEVEN alternative risk-financing pathways objectively:',
			'1. Maintaining Traditional Insurance',
			'2. Increasing Existing Deductibles',
			'3. Self-Insurance Without a Captive',
			'4. Joining an Existing Group Captive',
			'5. Forming a New Group Captive',
			'6. Establishing a Single-Parent Captive',
			'7. Partial Captive Retention Combined with Traditional Insurance',
			'',
			'CRITICAL RULES:',
			'- Do NOT assume establishing or joining a captive is the preferred outcome.',
			'- Propose candidate retention layers for EACH canonical line of business present in the program (evaluating working layers vs. excess/catastrophic layers that should remain with traditional insurers).',
			'- NEVER invent reinsurance pricing, collateral dollar requirements, capital contributions, or expected dollar savings where market quotes or actuarial studies are unavailable. Explicitly state when market quotes or actuarial modeling are required.',
			'',
			'Engagement Evidence Context (JSON):',
			options.contextJson
		].join('\n'),
		jsonSchema: CAPTIVE_STRUCTURING_SCHEMA,
		validate: validateCaptiveStructuringOutput,
		maxRepairRetries: 1,
		dataProcessingPolicy: options.dataProcessingPolicy,
		fallbackPolicy: options.fallbackPolicy
	});

	const deterministicRetentionComparisons =
		options.normalizedClaims && options.normalizedClaims.length > 0
			? evaluateStructuringCandidateScenarios(options.normalizedClaims, result.data)
			: null;

	return {
		...result,
		deterministicRetentionComparisons
	};
}

/**
 * Deterministically evaluates and compares every candidate retention layer proposed by the
 * Captive Structuring Agent against normalized historical claims (retrospective only).
 */
export function evaluateStructuringCandidateScenarios(
	normalizedClaims: RetentionClaimInput[],
	structuringOutput: CaptiveStructuringOutput
): RetentionComparisonSummary | null {
	const scenarios: RetentionScenarioParams[] = [];
	for (const layer of structuringOutput.candidateRetentionLayers || []) {
		if (layer.attachmentPoint === null || !Number.isFinite(layer.attachmentPoint)) continue;
		scenarios.push({
			scenarioName: `${layer.lineOfBusiness}: ${layer.layerDescription}`.slice(0, 96),
			lineOfBusiness: layer.lineOfBusiness,
			basis: 'per_claim',
			existingDeductible: layer.attachmentPoint,
			proposedDeductible: layer.attachmentPoint,
			attachmentPoint: layer.attachmentPoint,
			layerLimit: layer.layerLimit,
			aggregateRetentionLimit: null,
			lossBasisDeclared: 'unknown'
		});
	}
	if (scenarios.length === 0) return null;
	return compareRetentionScenarios(normalizedClaims, scenarios);
}
