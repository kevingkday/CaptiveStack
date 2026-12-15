/**
 * Actuarial Research Agent (Phase 6).
 *
 * Investigates insurance risks, actuarial literature, industry benchmarks, and analogous
 * risks using sanitized external search queries (SERPAPI / Firecrawl when configured,
 * never leaking confidential client identifiers).
 *
 * Persists findings into `research_artifacts` with explicit provenance and methodological
 * limitations — never treats search results or AI estimates as verified empirical evidence.
 */

import type { Database } from '$lib/server/db';
import { researchArtifacts } from '$lib/server/db/schema';
import type { DataProcessingPolicy, ProviderEnv } from '$lib/server/ai/router';
import {
	sanitizeExternalResearchQuery,
	type ConfidentialContext
} from '$lib/server/security/guards';
import { executeAgentTask } from './registry';

export interface ExternalSearchSnippet {
	title: string;
	url: string;
	snippet: string;
	publicationDate: string | null;
}

export interface ActuarialResearchOutput {
	researchSummary: string;
	recommendedExposureMeasure: string;
	findings: Array<{
		sourceTitle: string;
		sourceUrl: string;
		publicationDate: string | null;
		supportingExcerpt: string;
		populationBasis: string;
		geographicApplicability: string;
		methodologicalLimitations: string;
		credibilityRating: 'High' | 'Medium' | 'Low';
		relationshipToAssumption: string;
	}>;
	proposedBenchmarkAssumptions: Array<{
		parameterName: string;
		lowEstimate: string;
		baseEstimate: string;
		highEstimate: string;
		provenanceType: 'EXTERNAL_BENCHMARK' | 'AI_HYPOTHESIS';
		rationale: string;
		differencesFromInsuredPopulation: string;
	}>;
	evidenceGaps: string[];
}

export const ACTUARIAL_RESEARCH_SCHEMA = {
	name: 'actuarial_research_report',
	strict: true,
	schema: {
		type: 'object',
		additionalProperties: false,
		required: [
			'researchSummary',
			'recommendedExposureMeasure',
			'findings',
			'proposedBenchmarkAssumptions',
			'evidenceGaps'
		],
		properties: {
			researchSummary: { type: 'string' },
			recommendedExposureMeasure: { type: 'string' },
			findings: {
				type: 'array',
				items: {
					type: 'object',
					additionalProperties: false,
					required: [
						'sourceTitle',
						'sourceUrl',
						'publicationDate',
						'supportingExcerpt',
						'populationBasis',
						'geographicApplicability',
						'methodologicalLimitations',
						'credibilityRating',
						'relationshipToAssumption'
					],
					properties: {
						sourceTitle: { type: 'string' },
						sourceUrl: { type: 'string' },
						publicationDate: { type: ['string', 'null'] },
						supportingExcerpt: { type: 'string' },
						populationBasis: { type: 'string' },
						geographicApplicability: { type: 'string' },
						methodologicalLimitations: { type: 'string' },
						credibilityRating: { type: 'string', enum: ['High', 'Medium', 'Low'] },
						relationshipToAssumption: { type: 'string' }
					}
				}
			},
			proposedBenchmarkAssumptions: {
				type: 'array',
				items: {
					type: 'object',
					additionalProperties: false,
					required: [
						'parameterName',
						'lowEstimate',
						'baseEstimate',
						'highEstimate',
						'provenanceType',
						'rationale',
						'differencesFromInsuredPopulation'
					],
					properties: {
						parameterName: { type: 'string' },
						lowEstimate: { type: 'string' },
						baseEstimate: { type: 'string' },
						highEstimate: { type: 'string' },
						provenanceType: { type: 'string', enum: ['EXTERNAL_BENCHMARK', 'AI_HYPOTHESIS'] },
						rationale: { type: 'string' },
						differencesFromInsuredPopulation: { type: 'string' }
					}
				}
			},
			evidenceGaps: { type: 'array', items: { type: 'string' } }
		}
	}
} as const;

/**
 * Executes a sanitized external web search via SERPAPI when `SERPAPI_API_KEY` is configured.
 * Strictly strips all confidential client tokens before any outbound network request.
 */
export async function runSanitizedExternalSearch(
	rawQuery: string,
	confidentialContext: ConfidentialContext,
	env?: Record<string, string | undefined>
): Promise<{
	sanitizedQuery: string;
	redactedItems: string[];
	results: ExternalSearchSnippet[];
	searchProviderUsed: 'serpapi' | 'none';
}> {
	const { sanitizedQuery, redactedItems } = sanitizeExternalResearchQuery(
		rawQuery,
		confidentialContext
	);
	const serpKey = env?.SERPAPI_API_KEY || process.env.SERPAPI_API_KEY;
	if (!serpKey || !sanitizedQuery) {
		return { sanitizedQuery, redactedItems, results: [], searchProviderUsed: 'none' };
	}

	try {
		const url = `https://serpapi.com/search.json?q=${encodeURIComponent(sanitizedQuery)}&num=5&api_key=${encodeURIComponent(serpKey)}`;
		const res = await fetch(url);
		if (!res.ok) {
			return { sanitizedQuery, redactedItems, results: [], searchProviderUsed: 'serpapi' };
		}
		const payload = (await res.json()) as any;
		const organic = Array.isArray(payload?.organic_results) ? payload.organic_results : [];
		const results: ExternalSearchSnippet[] = organic.slice(0, 5).map((item: any) => ({
			title: String(item.title || 'Untitled Source'),
			url: String(item.link || ''),
			snippet: String(item.snippet || ''),
			publicationDate: item.date ? String(item.date) : null
		}));
		return { sanitizedQuery, redactedItems, results, searchProviderUsed: 'serpapi' };
	} catch {
		return { sanitizedQuery, redactedItems, results: [], searchProviderUsed: 'serpapi' };
	}
}

export async function runActuarialResearchAgent(options: {
	db: Database | null;
	env?: ProviderEnv;
	runId: string;
	studyRunId?: string | null;
	engagementId: string;
	researchTopic: string;
	riskContextJson: string;
	confidentialContext?: ConfidentialContext;
	dataProcessingPolicy?: DataProcessingPolicy;
}) {
	const search = await runSanitizedExternalSearch(
		options.researchTopic,
		options.confidentialContext || {},
		options.env as Record<string, string | undefined>
	);

	const res = await executeAgentTask<ActuarialResearchOutput>({
		db: options.db,
		env: options.env,
		agentId: 'actuarial_research',
		runId: options.runId,
		engagementId: options.engagementId,
		userPrompt: [
			'You are the CaptiveStack Actuarial Research Agent.',
			'Investigate the proposed or existing insurance risk, identify relevant actuarial literature, industry benchmarks, exposure definitions, frequency/severity evidence, and uncertainty ranges.',
			'',
			'CRITICAL EPISTEMIC & DATA INTEGRITY RULES:',
			'1. NEVER treat an external search snippet, unsupported industry estimate, or AI-generated probability as verified empirical client evidence.',
			'2. Explicitly label every proposed benchmark range as `EXTERNAL_BENCHMARK` (when grounded in cited published statistics) or `AI_HYPOTHESIS` (when inferred without direct empirical source).',
			'3. Explicitly identify differences between external benchmark populations and this insured population, plus methodological limitations and evidence gaps.',
			'4. NEVER fabricate URLs. If no live external search results are provided below, cite only well-known canonical actuarial/industry reference bodies (e.g., USGA, NGA, CAS, IBC, ISO) with URL `"internal-literature-reference-requires-verification"` and flag the gap in `evidenceGaps`.',
			'',
			`Sanitized Research Topic: ${search.sanitizedQuery}`,
			`External Search Results (${search.searchProviderUsed}):`,
			JSON.stringify(search.results, null, 2),
			'',
			'Anonymized Risk Context:',
			options.riskContextJson
		].join('\n'),
		jsonSchema: ACTUARIAL_RESEARCH_SCHEMA,
		maxRepairRetries: 1,
		dataProcessingPolicy: options.dataProcessingPolicy
	});

	if (options.db) {
		const now = new Date().toISOString();
		for (const f of res.data.findings || []) {
			await options.db.insert(researchArtifacts).values({
				id: crypto.randomUUID(),
				engagementId: options.engagementId,
				studyRunId: options.studyRunId ?? null,
				querySanitized: search.sanitizedQuery,
				sourceTitle: f.sourceTitle,
				sourceUrl: f.sourceUrl,
				publicationDate: f.publicationDate,
				retrievalDate: now.slice(0, 10),
				supportingExcerpt: f.supportingExcerpt,
				populationBasis: f.populationBasis,
				geographicApplicability: f.geographicApplicability,
				methodologicalLimitations: f.methodologicalLimitations,
				credibilityRating: f.credibilityRating,
				createdAt: now
			});
		}
	}

	return { ...res, sanitizedQuery: search.sanitizedQuery, redactedItems: search.redactedItems };
}
