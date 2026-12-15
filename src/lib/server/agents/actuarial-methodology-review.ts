/**
 * Independent Actuarial Methodology Review Agent (Phase 8).
 *
 * Cross-provider frontier reviewer (default: Gemini) that independently audits all 15
 * required actuarial methodology dimensions. Rejects superficial general-agreement
 * responses; requires specific findings, objections, and recommended corrective actions.
 * Explicitly separate from formal human credentialed actuary approval.
 */

import type { Database } from '$lib/server/db';
import { methodologyReviews } from '$lib/server/db/schema';
import type { DataProcessingPolicy, FallbackPolicy, ProviderEnv } from '$lib/server/ai/router';
import { executeAgentTask } from './registry';
import type { ValidationResult } from './validation';

export interface ActuarialMethodologyReviewOutput {
	verdict: 'ACCEPTABLE_WITH_QUALIFICATIONS' | 'REVISIONS_REQUIRED' | 'METHODOLOGICALLY_UNSOUND';
	executiveAuditSummary: string;
	auditDimensions: {
		dataCompleteness: string;
		exposureDefinitions: string;
		claimFrequencyMethodology: string;
		severityMethodology: string;
		distributionSelection: string;
		censoringAndTruncation: string;
		lossDevelopment: string;
		trendAssumptions: string;
		credibility: string;
		parameterUncertainty: string;
		tailRisk: string;
		dependenceBetweenRisks: string;
		retentionCalculations: string;
		simulationResults: string;
		sensitivityAnalysis: string;
	};
	specificFindings: string[];
	objections: string[];
	recommendedCorrectiveActions: string[];
	requiresRevisionCycle: boolean;
	nonActuarialApprovalNotice: string;
}

export const ACTUARIAL_METHODOLOGY_REVIEW_SCHEMA = {
	name: 'independent_actuarial_methodology_review',
	strict: true,
	schema: {
		type: 'object',
		additionalProperties: false,
		required: [
			'verdict',
			'executiveAuditSummary',
			'auditDimensions',
			'specificFindings',
			'objections',
			'recommendedCorrectiveActions',
			'requiresRevisionCycle',
			'nonActuarialApprovalNotice'
		],
		properties: {
			verdict: {
				type: 'string',
				enum: ['ACCEPTABLE_WITH_QUALIFICATIONS', 'REVISIONS_REQUIRED', 'METHODOLOGICALLY_UNSOUND']
			},
			executiveAuditSummary: { type: 'string' },
			auditDimensions: {
				type: 'object',
				additionalProperties: false,
				required: [
					'dataCompleteness',
					'exposureDefinitions',
					'claimFrequencyMethodology',
					'severityMethodology',
					'distributionSelection',
					'censoringAndTruncation',
					'lossDevelopment',
					'trendAssumptions',
					'credibility',
					'parameterUncertainty',
					'tailRisk',
					'dependenceBetweenRisks',
					'retentionCalculations',
					'simulationResults',
					'sensitivityAnalysis'
				],
				properties: {
					dataCompleteness: { type: 'string' },
					exposureDefinitions: { type: 'string' },
					claimFrequencyMethodology: { type: 'string' },
					severityMethodology: { type: 'string' },
					distributionSelection: { type: 'string' },
					censoringAndTruncation: { type: 'string' },
					lossDevelopment: { type: 'string' },
					trendAssumptions: { type: 'string' },
					credibility: { type: 'string' },
					parameterUncertainty: { type: 'string' },
					tailRisk: { type: 'string' },
					dependenceBetweenRisks: { type: 'string' },
					retentionCalculations: { type: 'string' },
					simulationResults: { type: 'string' },
					sensitivityAnalysis: { type: 'string' }
				}
			},
			specificFindings: { type: 'array', items: { type: 'string' } },
			objections: { type: 'array', items: { type: 'string' } },
			recommendedCorrectiveActions: { type: 'array', items: { type: 'string' } },
			requiresRevisionCycle: { type: 'boolean' },
			nonActuarialApprovalNotice: { type: 'string' }
		}
	}
} as const;

/**
 * Runtime validator preventing rubber-stamp / general-agreement reviews.
 */
export function validateMethodologyReviewOutput(data: unknown): ValidationResult {
	const errors: string[] = [];
	if (!data || typeof data !== 'object') {
		return { valid: false, errors: ['Methodology review output must be a JSON object.'] };
	}
	const d = data as Record<string, unknown>;
	if (!Array.isArray(d.specificFindings) || d.specificFindings.length === 0) {
		errors.push('specificFindings must contain at least 1 substantive technical finding (rubber-stamp agreement prohibited).');
	}
	if (!Array.isArray(d.recommendedCorrectiveActions) || d.recommendedCorrectiveActions.length === 0) {
		errors.push('recommendedCorrectiveActions must contain at least 1 concrete recommendation.');
	}
	if (!d.auditDimensions || typeof d.auditDimensions !== 'object') {
		errors.push('auditDimensions must cover all 15 actuarial audit dimensions.');
	}
	return { valid: errors.length === 0, errors };
}

export async function runActuarialMethodologyReviewAgent(options: {
	db: Database | null;
	env?: ProviderEnv;
	runId: string;
	studyRunId?: string | null;
	engagementId: string;
	contextJson: string;
	deterministicToolOutputsJson: string;
	modellingOutputJson: string;
	dataProcessingPolicy?: DataProcessingPolicy;
	fallbackPolicy?: FallbackPolicy;
}) {
	const res = await executeAgentTask<ActuarialMethodologyReviewOutput>({
		db: options.db,
		env: options.env,
		agentId: 'independent_review', // cross-provider Gemini default
		runId: options.runId,
		engagementId: options.engagementId,
		userPrompt: [
			'You are the Independent Actuarial Methodology Review Agent (cross-provider peer auditor).',
			'Critically examine the Actuarial Modelling Agent’s methodology, assumptions, and deterministic Python calculation outputs across ALL 15 dimensions:',
			'1. Data completeness  2. Exposure definitions  3. Claim frequency methodology  4. Severity methodology  5. Distribution selection',
			'6. Censoring & truncation  7. Loss development / IBNR  8. Trend assumptions  9. Credibility  10. Parameter uncertainty',
			'11. Tail risk  12. Dependence between risks  13. Retention calculations  14. Simulation results  15. Sensitivity analysis',
			'',
			'CRITICAL AUDIT RULES:',
			'- Do NOT issue a superficial general statement of agreement. You MUST provide concrete `specificFindings`, `objections`, and `recommendedCorrectiveActions`.',
			'- Set `requiresRevisionCycle: true` if any material assumption is unsupported, censoring/immaturity was glossed over, or an alternative methodology should be tested.',
			'- Explicitly state in `nonActuarialApprovalNotice` that this AI methodology review is NOT formal professional actuarial approval (which requires a verified credentialed human actuary).',
			'',
			'=== ENGAGEMENT DATA & RESEARCH ===',
			options.contextJson,
			'',
			'=== DETERMINISTIC PYTHON CALCULATION OUTPUTS ===',
			options.deterministicToolOutputsJson,
			'',
			'=== ACTUARIAL MODELLING AGENT OUTPUT TO AUDIT ===',
			options.modellingOutputJson
		].join('\n'),
		jsonSchema: ACTUARIAL_METHODOLOGY_REVIEW_SCHEMA,
		validate: validateMethodologyReviewOutput,
		maxRepairRetries: 1,
		dataProcessingPolicy: options.dataProcessingPolicy,
		fallbackPolicy: options.fallbackPolicy
	});

	if (options.db) {
		await options.db.insert(methodologyReviews).values({
			id: crypto.randomUUID(),
			engagementId: options.engagementId,
			studyRunId: options.studyRunId ?? null,
			reviewerProvider: res.config.provider,
			reviewerModel: res.config.model,
			verdict: res.data.verdict,
			auditDimensionsJson: JSON.stringify(res.data.auditDimensions),
			specificFindingsJson: JSON.stringify(res.data.specificFindings),
			objectionsJson: JSON.stringify(res.data.objections),
			recommendedActionsJson: JSON.stringify(res.data.recommendedCorrectiveActions),
			revisionRequested: res.data.requiresRevisionCycle,
			createdAt: new Date().toISOString()
		});
	}

	return res;
}
