import type { Database } from '$lib/server/db';
import type { ProviderEnv } from '$lib/server/ai/router';
import { executeAgentTask } from './registry';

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
}) {
	return executeAgentTask<CaptiveStructuringOutput>({
		db: options.db,
		env: options.env,
		agentId: 'captive_structuring',
		runId: options.runId,
		engagementId: options.engagementId,
		userPrompt: [
			'Evaluate applicable risk-financing structures (Traditional Insurance, Higher Deductibles, Unfunded Self-Insurance, Joining Existing Group Captive, Forming New Group Captive, Single-Parent Captive, Protected Cell / Sponsored Captive) and propose candidate risk layers by line of business.',
			'Do NOT assume a captive is appropriate. Evaluate layer-by-layer retention economics, collateral, and risk-sharing obligations.',
			'',
			'Engagement Evidence Context (JSON):',
			options.contextJson
		].join('\n'),
		jsonSchema: CAPTIVE_STRUCTURING_SCHEMA
	});
}
