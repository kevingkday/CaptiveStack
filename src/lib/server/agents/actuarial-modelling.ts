/**
 * Actuarial Modelling Agent (Phase 7).
 *
 * Uses frontier reasoning to examine available data (Existing Program OR New Program),
 * select appropriate actuarial methodologies, interpret deterministic Python calculation
 * outputs (never performing authoritative arithmetic in LLM prose), persist material
 * assumptions with provenance taxonomy, and identify limitations requiring human judgment.
 */

import type { Database } from '$lib/server/db';
import { studyAssumptions } from '$lib/server/db/schema';
import type { DataProcessingPolicy, ProviderEnv } from '$lib/server/ai/router';
import { executeAgentTask } from './registry';

export interface ActuarialModellingOutput {
	methodologySelectionRationale: string;
	selectedFrequencyModel: string;
	selectedSeverityModel: string;
	alternativeModelsConsidered: string[];
	diagnosticInterpretation: string;
	prospectiveLossSummary: string;
	uncertaintyAndTailAssessment: string;
	retentionComparisonInsights: string;
	materialAssumptions: Array<{
		category: string;
		title: string;
		valueText: string;
		provenanceType:
			| 'OBSERVED_EMPIRICAL'
			| 'EXTERNAL_BENCHMARK'
			| 'CLIENT_ESTIMATE'
			| 'CONSULTANT_ASSUMPTION'
			| 'AI_HYPOTHESIS';
		rationale: string;
		sensitivityRange: string;
	}>;
	limitationsRequiringActuarialJudgment: string[];
	additionalResearchOrDataNeeded: string[];
}

export const ACTUARIAL_MODELLING_SCHEMA = {
	name: 'actuarial_modelling_analysis',
	strict: true,
	schema: {
		type: 'object',
		additionalProperties: false,
		required: [
			'methodologySelectionRationale',
			'selectedFrequencyModel',
			'selectedSeverityModel',
			'alternativeModelsConsidered',
			'diagnosticInterpretation',
			'prospectiveLossSummary',
			'uncertaintyAndTailAssessment',
			'retentionComparisonInsights',
			'materialAssumptions',
			'limitationsRequiringActuarialJudgment',
			'additionalResearchOrDataNeeded'
		],
		properties: {
			methodologySelectionRationale: { type: 'string' },
			selectedFrequencyModel: { type: 'string' },
			selectedSeverityModel: { type: 'string' },
			alternativeModelsConsidered: { type: 'array', items: { type: 'string' } },
			diagnosticInterpretation: { type: 'string' },
			prospectiveLossSummary: { type: 'string' },
			uncertaintyAndTailAssessment: { type: 'string' },
			retentionComparisonInsights: { type: 'string' },
			materialAssumptions: {
				type: 'array',
				items: {
					type: 'object',
					additionalProperties: false,
					required: [
						'category',
						'title',
						'valueText',
						'provenanceType',
						'rationale',
						'sensitivityRange'
					],
					properties: {
						category: { type: 'string' },
						title: { type: 'string' },
						valueText: { type: 'string' },
						provenanceType: {
							type: 'string',
							enum: [
								'OBSERVED_EMPIRICAL',
								'EXTERNAL_BENCHMARK',
								'CLIENT_ESTIMATE',
								'CONSULTANT_ASSUMPTION',
								'AI_HYPOTHESIS'
							]
						},
						rationale: { type: 'string' },
						sensitivityRange: { type: 'string' }
					}
				}
			},
			limitationsRequiringActuarialJudgment: { type: 'array', items: { type: 'string' } },
			additionalResearchOrDataNeeded: { type: 'array', items: { type: 'string' } }
		}
	}
} as const;

export async function runActuarialModellingAgent(options: {
	db: Database | null;
	env?: ProviderEnv;
	runId: string;
	engagementId: string;
	engagementType: 'existing_program' | 'new_program';
	contextJson: string;
	deterministicToolOutputsJson: string;
	priorReviewerObjections?: string[];
	dataProcessingPolicy?: DataProcessingPolicy;
}) {
	const revisionBlock =
		options.priorReviewerObjections && options.priorReviewerObjections.length > 0
			? [
					'=== INDEPENDENT METHODOLOGY REVIEWER OBJECTIONS TO ADDRESS IN THIS REVISION ===',
					...options.priorReviewerObjections.map((o, i) => `${i + 1}. ${o}`),
					''
				]
			: [];

	const res = await executeAgentTask<ActuarialModellingOutput>({
		db: options.db,
		env: options.env,
		agentId: 'actuarial_research', // uses frontier high-reasoning config (or override)
		runId: options.runId,
		engagementId: options.engagementId,
		userPrompt: [
			'You are the CaptiveStack Actuarial Modelling Agent.',
			`Engagement Pathway: ${options.engagementType}`,
			'',
			'CRITICAL RULES:',
			'1. NEVER perform authoritative actuarial arithmetic in prose. Cite ONLY the verified numbers produced by the deterministic Python Actuarial Service below.',
			'2. Select a methodology tailored to the specific risk structure (e.g., exact Binomial/Bernoulli for discrete event prize indemnity; Compound Poisson/Negative Binomial + Lognormal/Gamma for commercial casualty/auto). Do NOT force one methodology onto every risk.',
			'3. Explicitly address censoring, truncation, missing triangles, open-reserve immaturity, credibility limits, and parameter uncertainty.',
			'4. Distinguish OBSERVED_EMPIRICAL, EXTERNAL_BENCHMARK, CLIENT_ESTIMATE, CONSULTANT_ASSUMPTION, and AI_HYPOTHESIS for every material assumption.',
			'5. NEVER represent this analysis as a signed actuarial opinion or claim market reinsurance availability.',
			'',
			...revisionBlock,
			'=== ENGAGEMENT & RESEARCH CONTEXT ===',
			options.contextJson,
			'',
			'=== DETERMINISTIC PYTHON ACTUARIAL SERVICE OUTPUTS (AUTHORITATIVE NUMBERS) ===',
			options.deterministicToolOutputsJson
		].join('\n'),
		jsonSchema: ACTUARIAL_MODELLING_SCHEMA,
		maxRepairRetries: 1,
		dataProcessingPolicy: options.dataProcessingPolicy
	});

	if (options.db) {
		const now = new Date().toISOString();
		for (const a of res.data.materialAssumptions || []) {
			await options.db.insert(studyAssumptions).values({
				id: crypto.randomUUID(),
				engagementId: options.engagementId,
				studyVersion: 'v1',
				category: a.category,
				title: a.title,
				valueText: `${a.valueText} (Range: ${a.sensitivityRange})`,
				rationale: a.rationale,
				isMaterial: true,
				sourceType: a.provenanceType,
				status: 'Proposed',
				updatedAt: now
			});
		}
	}

	return res;
}
