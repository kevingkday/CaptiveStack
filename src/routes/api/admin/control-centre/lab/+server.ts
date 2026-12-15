import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { desc, eq } from 'drizzle-orm';
import { getDb } from '$lib/server/db';
import { agentConfigVersions, agentLabRuns, engagements } from '$lib/server/db/schema';
import { isPlatformAdminRole } from '$lib/server/auth/tenancy';
import { runStructuredCompletion, type ModelProvider } from '$lib/server/ai/router';
import { AGENT_CATALOG, isValidAgentId, type AgentId } from '$lib/server/agents/registry';
import {
	ensureBaseAgentConfigVersion,
	validateAgentInstructionsGuardrails
} from '$lib/server/agents/config-versions';
import {
	toolEvaluateSourceApplicability,
	toolRegisterResearchEvidence,
	toolRetrieveWebPage,
	toolSearchKnowledgeLibrary,
	toolSearchWeb
} from '$lib/server/research/tools';
import { invokeActuarialTool, type ActuarialToolName } from '$lib/server/analytics/actuarial-client';
import { recordAgentExecutionEvent } from '$lib/server/observability/event-bus';

const PLAN_SCHEMA = {
	name: 'agent_lab_tool_plan',
	strict: true,
	schema: {
		type: 'object',
		additionalProperties: false,
		required: ['rationale', 'searchQueries', 'shouldRetrieveTopPages', 'calculationRequest'],
		properties: {
			rationale: { type: 'string' },
			searchQueries: { type: 'array', items: { type: 'string' } },
			shouldRetrieveTopPages: { type: 'boolean' },
			calculationRequest: {
				type: 'object',
				additionalProperties: false,
				required: ['needed', 'toolName', 'parametersJson'],
				properties: {
					needed: { type: 'boolean' },
					toolName: { type: 'string' },
					parametersJson: { type: 'string' }
				}
			}
		}
	}
} as const;

const LAB_OUTPUT_SCHEMA = {
	name: 'agent_lab_test_output',
	strict: true,
	schema: {
		type: 'object',
		additionalProperties: false,
		required: ['summary', 'statedRationale', 'keyFindings', 'assumptions', 'limitations', 'recommendedActions'],
		properties: {
			summary: { type: 'string' },
			statedRationale: { type: 'string' },
			keyFindings: { type: 'array', items: { type: 'string' } },
			assumptions: { type: 'array', items: { type: 'string' } },
			limitations: { type: 'array', items: { type: 'string' } },
			recommendedActions: { type: 'array', items: { type: 'string' } }
		}
	}
} as const;

export const POST: RequestHandler = async ({ request, locals, platform }) => {
	if (!locals.user || !isPlatformAdminRole(locals.user.role)) {
		return json({ error: 'Administrator access required.' }, { status: 403 });
	}
	if (!platform?.env?.DB) {
		return json({ error: 'Database binding unavailable.' }, { status: 503 });
	}

	const body = (await request.json().catch(() => ({}))) as {
		agentId?: string;
		configVersionId?: string | null;
		mode?: 'custom_assignment' | 'benchmark';
		customAssignment?: string;
		datasetLabel?: string;
		provider?: ModelProvider;
		model?: string;
		reasoningEffort?: 'low' | 'medium' | 'high';
		draftInstructions?: string;
		inputSnapshotJson?: string;
		engagementId?: string | null;
		useAuthorizedTools?: boolean;
	};

	if (!body.agentId || !isValidAgentId(body.agentId)) {
		return json({ error: 'Invalid agentId.' }, { status: 400 });
	}
	const agentId = body.agentId as AgentId;
	const db = getDb(platform.env.DB);
	const mode = body.mode === 'custom_assignment' ? 'custom_assignment' : 'benchmark';
	const customAssignment = (body.customAssignment || '').trim();

	if (mode === 'custom_assignment' && !customAssignment) {
		return json({ error: 'Please enter a plain-English Task / Assignment.' }, { status: 400 });
	}

	// Resolve published version for default instructions & authorized tools
	const baseVersion = await ensureBaseAgentConfigVersion(db, agentId);
	const publishedVer =
		(await db.query.agentConfigVersions.findFirst({
			where: eq(agentConfigVersions.agentId, agentId),
			orderBy: [desc(agentConfigVersions.versionNumber)]
		})) || baseVersion;

	const instructions =
		(body.draftInstructions || '').trim() ||
		publishedVer.systemInstructions ||
		AGENT_CATALOG[agentId].defaultSystemPrompt;

	const guardrail = validateAgentInstructionsGuardrails(instructions);
	if (!guardrail.valid) {
		return json({ error: guardrail.violations.join(' ') }, { status: 400 });
	}

	const provider: ModelProvider = body.provider || (publishedVer.primaryProvider as ModelProvider) || 'openai';
	const model = body.model || publishedVer.primaryModel || 'gpt-6.3-astra';
	const reasoningEffort =
		body.reasoningEffort || (publishedVer.reasoningEffort as 'low' | 'medium' | 'high') || 'high';
	const datasetLabel =
		mode === 'custom_assignment'
			? `Custom Assignment: ${customAssignment.slice(0, 72)}`
			: body.datasetLabel || 'Synthetic Lab Test';
	const inputSnapshotJson =
		mode === 'custom_assignment'
			? JSON.stringify({ assignment: customAssignment, optionalContext: body.inputSnapshotJson || null })
			: body.inputSnapshotJson || '{}';

	const authorizedResearchTools: string[] = JSON.parse(publishedVer.authorizedResearchToolsJson || '[]');
	const authorizedCalcTools: string[] = JSON.parse(publishedVer.authorizedCalculationToolsJson || '[]');
	const useAuthorizedTools = body.useAuthorizedTools !== false;

	// Pick an engagementId only for Live Agent Graph observability (never modifies engagement business tables)
	let graphEngagementId = body.engagementId || null;
	if (!graphEngagementId) {
		const latestEng = await db.query.engagements.findFirst({
			orderBy: [desc(engagements.updatedAt)]
		});
		graphEngagementId = latestEng?.id ?? null;
	}

	const started = Date.now();
	const runId = crypto.randomUUID();
	const envMap = platform.env as unknown as Record<string, string | undefined>;
	const toolCalls: Array<{
		step: number;
		tool: string;
		status: 'Success' | 'Skipped' | 'Failed';
		summary: string;
		detail?: unknown;
		durationMs?: number;
	}> = [];
	const retrievedSources: Array<{
		title: string;
		url: string;
		sourceType: 'knowledge_library' | 'serpapi' | 'firecrawl';
		excerpt: string;
	}> = [];
	const executedQueries: string[] = [];
	let totalInputTokens = 0;
	let totalOutputTokens = 0;
	let totalCostUsd = 0;
	let planRationale = '';

	const emitGraphEvent = async (
		eventType: any,
		fromAgent: string,
		toAgent: string | null,
		agentStatus: any,
		summary: string,
		payload?: Record<string, unknown>
	) => {
		if (!graphEngagementId) return;
		await recordAgentExecutionEvent(db, {
			engagementId: graphEngagementId,
			correlationId: runId,
			eventType,
			fromAgent,
			toAgent,
			configVersion: publishedVer.versionLabel,
			agentStatus,
			summary,
			payload: payload ?? null
		});
	};

	try {
		await emitGraphEvent(
			'agent_invoked',
			'lead_captive_consultant',
			agentId,
			'working',
			`Lab ${mode === 'custom_assignment' ? 'Custom Assignment' : 'Benchmark'}: ${datasetLabel}`
		);

		const toolEvidenceContext: Record<string, unknown> = {};

		// Step 1: If authorized tools are enabled, search Knowledge Library + plan & run SERPAPI / Firecrawl / Calculations
		if (useAuthorizedTools && mode === 'custom_assignment') {
			// 1a. Always search reusable Insurance Knowledge Library first
			if (publishedVer.knowledgeLibraryAccess) {
				const kbStart = Date.now();
				const kbRes = await toolSearchKnowledgeLibrary(db, customAssignment);
				toolCalls.push({
					step: toolCalls.length + 1,
					tool: 'search_knowledge_library',
					status: 'Success',
					summary: `Searched reusable Insurance Knowledge Library (${kbRes.count} matching entries).`,
					detail: { matchCount: kbRes.count },
					durationMs: Date.now() - kbStart
				});
				toolEvidenceContext.knowledgeLibraryMatches = kbRes.entries.slice(0, 5).map((e) => ({
					title: e.sourceTitle,
					url: e.sourceUrl,
					credibility: e.credibilityRating,
					excerpts: JSON.parse(e.excerptsJson || '[]')
				}));
				for (const e of kbRes.entries.slice(0, 3)) {
					retrievedSources.push({
						title: e.sourceTitle,
						url: e.sourceUrl,
						sourceType: 'knowledge_library',
						excerpt: (JSON.parse(e.excerptsJson || '[]')[0] || '').slice(0, 260)
					});
				}
			}

			// 1b. Let the agent decide which external searches or deterministic calculations it needs
			const canSearch =
				authorizedResearchTools.includes('search_web') &&
				Boolean(envMap.SERPAPI_API_KEY || process.env.SERPAPI_API_KEY);
			const canFirecrawl =
				authorizedResearchTools.includes('retrieve_web_page') &&
				Boolean(envMap.FIRECRAWL_API_KEY || process.env.FIRECRAWL_API_KEY);
			const canCalc = authorizedCalcTools.length > 0;

			if (canSearch || canCalc) {
				const planStart = Date.now();
				const planRes = await runStructuredCompletion<{
					rationale: string;
					searchQueries: string[];
					shouldRetrieveTopPages: boolean;
					calculationRequest: { needed: boolean; toolName: string; parametersJson: string };
				}>({
					taskTier: 'specialist',
					systemPrompt: [
						`You are planning tool calls for the "${agentId}" agent.`,
						`Authorized research tools: ${canSearch ? 'search_web (SERPAPI)' : 'none'}, ${canFirecrawl ? 'retrieve_web_page (Firecrawl)' : 'none'}.`,
						`Authorized calculation tools: ${canCalc ? 'bernoulli_binomial_model, credibility_assessment, prospective_frequency_severity_model, aggregate_loss_simulation' : 'none'}.`,
						'Return at most 2 concise, non-confidential external search queries (never include client names or PII) only if external evidence helps answer the assignment.'
					].join('\n'),
					userPrompt: `Plain-English Assignment:\n${customAssignment}\n\nExisting Knowledge Library Matches:\n${JSON.stringify(toolEvidenceContext.knowledgeLibraryMatches || [])}`,
					jsonSchema: PLAN_SCHEMA,
					routeOverride: { provider, model, reasoningEffort: 'low' },
					env: platform.env,
					db: null,
					dataProcessingPolicy: { allowExternalProviders: provider !== 'ollama' }
				});
				totalInputTokens += planRes.inputTokens;
				totalOutputTokens += planRes.outputTokens;
				totalCostUsd += planRes.estimatedCostUsd;
				planRationale = planRes.data.rationale;
				toolCalls.push({
					step: toolCalls.length + 1,
					tool: 'agent_plan',
					status: 'Success',
					summary: planRes.data.rationale,
					detail: {
						searchQueries: planRes.data.searchQueries,
						calculationNeeded: planRes.data.calculationRequest.needed
					},
					durationMs: Date.now() - planStart
				});

				// 1c. Execute live SERPAPI searches (capped at 2 queries)
				const discoveredUrls: Array<{ title: string; url: string; snippet: string }> = [];
				if (canSearch) {
					for (const q of (planRes.data.searchQueries || []).slice(0, 2)) {
						try {
							const sStart = Date.now();
							const sRes = await toolSearchWeb(
								q,
								{
									db,
									engagementId: graphEngagementId,
									agentId,
									correlationId: runId,
									env: envMap
								},
								4
							);
							executedQueries.push(sRes.sanitizedQuery);
							toolCalls.push({
								step: toolCalls.length + 1,
								tool: 'search_web (SERPAPI)',
								status: 'Success',
								summary: `Query "${sRes.sanitizedQuery}" → ${sRes.results.length} results${sRes.fromCache ? ' (cached)' : ''}.`,
								detail: sRes.results.slice(0, 3),
								durationMs: Date.now() - sStart
							});
							for (const r of sRes.results.slice(0, 3)) {
								if (r.url) discoveredUrls.push(r);
								retrievedSources.push({
									title: r.title,
									url: r.url,
									sourceType: 'serpapi',
									excerpt: (r.snippet || '').slice(0, 260)
								});
							}
						} catch (err: any) {
							toolCalls.push({
								step: toolCalls.length + 1,
								tool: 'search_web (SERPAPI)',
								status: 'Failed',
								summary: err?.message || 'SERPAPI search failed'
							});
						}
					}
				}
				toolEvidenceContext.serpApiResults = discoveredUrls;

				// 1d. Execute live Firecrawl page retrievals (capped at 2 URLs)
				const crawledPages: Array<{ title: string; url: string; excerpt: string }> = [];
				if (canFirecrawl && planRes.data.shouldRetrieveTopPages && discoveredUrls.length > 0) {
					for (const item of discoveredUrls.slice(0, 2)) {
						try {
							const fStart = Date.now();
							const page = await toolRetrieveWebPage(item.url, {
								db,
								engagementId: graphEngagementId,
								agentId,
								correlationId: runId,
								env: envMap
							});
							const app = toolEvaluateSourceApplicability({
								sourceTitle: page.title,
								sourceUrl: item.url,
								targetJurisdiction: 'North America',
								sourceJurisdiction: 'North America',
								hasEmpiricalDenominator: /\d/.test(page.rawExcerpt || ''),
								isPeerReviewedOrOfficialBody: /\.gov|\.org|casact|ibc|pga|usga/i.test(item.url)
							});
							await toolRegisterResearchEvidence(db, {
								sourceTitle: page.title,
								sourceUrl: item.url,
								excerpts: [(page.rawExcerpt || '').slice(0, 400)],
								insuranceCategory: 'Lab Research',
								riskCategory: agentId,
								credibilityRating: app.credibilityRating,
								engagementId: graphEngagementId,
								agentId
							});
							crawledPages.push({
								title: page.title,
								url: item.url,
								excerpt: (page.rawExcerpt || '').slice(0, 1200)
							});
							retrievedSources.push({
								title: page.title,
								url: item.url,
								sourceType: 'firecrawl',
								excerpt: (page.rawExcerpt || '').slice(0, 260)
							});
							toolCalls.push({
								step: toolCalls.length + 1,
								tool: 'retrieve_web_page (Firecrawl)',
								status: 'Success',
								summary: `Retrieved "${page.title}" (${page.charCount} chars)${page.fromCache ? ' (cached)' : ''}.`,
								detail: { url: item.url, credibility: app.credibilityRating },
								durationMs: Date.now() - fStart
							});
						} catch (err: any) {
							toolCalls.push({
								step: toolCalls.length + 1,
								tool: 'retrieve_web_page (Firecrawl)',
								status: 'Failed',
								summary: `Could not retrieve ${item.url}: ${err?.message?.slice(0, 120)}`
							});
						}
					}
				}
				toolEvidenceContext.firecrawlPages = crawledPages;

				// 1e. Execute deterministic Python Actuarial Tool if requested
				if (canCalc && planRes.data.calculationRequest.needed && planRes.data.calculationRequest.toolName) {
					const cStart = Date.now();
					try {
						const parsedParams = JSON.parse(planRes.data.calculationRequest.parametersJson || '{}');
						await emitGraphEvent(
							'calculation_requested',
							agentId,
							'tool_python_actuarial',
							'calculating',
							`Requested ${planRes.data.calculationRequest.toolName}`
						);
						const calcRes = await invokeActuarialTool({
							toolName: planRes.data.calculationRequest.toolName as ActuarialToolName,
							parameters: parsedParams,
							serviceUrl: envMap.ACTUARIAL_SERVICE_URL,
							serviceToken: envMap.ACTUARIAL_SERVICE_TOKEN
						});
						toolEvidenceContext.deterministicCalculation = calcRes;
						toolCalls.push({
							step: toolCalls.length + 1,
							tool: `python_actuarial:${planRes.data.calculationRequest.toolName}`,
							status: 'Success',
							summary: `Deterministic ${calcRes.tool_name} completed (${calcRes.engine_version}).`,
							detail: calcRes.output,
							durationMs: Date.now() - cStart
						});
						await emitGraphEvent(
							'calculation_completed',
							'tool_python_actuarial',
							agentId,
							'calculating',
							`Completed ${calcRes.tool_name} (${calcRes.status})`
						);
					} catch (err: any) {
						toolCalls.push({
							step: toolCalls.length + 1,
							tool: `python_actuarial:${planRes.data.calculationRequest.toolName}`,
							status: 'Skipped',
							summary: `Python Actuarial Service unavailable in this runtime (${err?.message?.slice(0, 100)}).`
						});
					}
				}
			}
		}

		// Step 2: Final structured reasoning grounded strictly in assignment + gathered evidence
		const finalUserPrompt =
			mode === 'custom_assignment'
				? [
						'=== PLAIN-ENGLISH TASK / ASSIGNMENT ===',
						customAssignment,
						'',
						body.inputSnapshotJson && body.inputSnapshotJson.trim() !== '{}'
							? `=== OPTIONAL SUPPLEMENTAL CONTEXT (JSON) ===\n${body.inputSnapshotJson}\n`
							: '',
						'=== OBSERVED TOOL RESULTS & RETRIEVED EVIDENCE ===',
						JSON.stringify(toolEvidenceContext, null, 2)
					]
						.filter(Boolean)
						.join('\n')
				: `Benchmark Dataset: ${datasetLabel}\n\nInput Snapshot:\n${inputSnapshotJson}`;

		const completion = await runStructuredCompletion<{
			summary: string;
			statedRationale: string;
			keyFindings: string[];
			assumptions: string[];
			limitations: string[];
			recommendedActions: string[];
		}>({
			taskTier: 'specialist',
			systemPrompt: `${instructions}\n\nISOLATED LABORATORY MODE: Complete the assigned task strictly grounded in the provided inputs and retrieved tool evidence. Clearly state your rationale, findings, assumptions, limitations, and recommended actions. Never invent citations or claim professional actuarial approval.`,
			userPrompt: finalUserPrompt,
			jsonSchema: LAB_OUTPUT_SCHEMA,
			routeOverride: { provider, model, reasoningEffort },
			env: platform.env,
			db: null, // Strictly isolated from active client engagement business records
			dataProcessingPolicy: { allowExternalProviders: provider !== 'ollama' }
		});

		totalInputTokens += completion.inputTokens;
		totalOutputTokens += completion.outputTokens;
		totalCostUsd += completion.estimatedCostUsd;
		const durationMs = Date.now() - started;

		const evaluation = {
			schemaCompliant: true,
			findingsCount: completion.data.keyFindings.length,
			assumptionsCount: completion.data.assumptions.length,
			limitationsDisclosed: completion.data.limitations.length > 0,
			toolCallsExecuted: toolCalls.length,
			sourcesRetrieved: retrievedSources.length,
			completenessScore:
				completion.data.summary.length > 20 &&
				completion.data.keyFindings.length > 0 &&
				completion.data.limitations.length > 0
					? 'PASS'
					: 'QUALIFIED'
		};

		await db.insert(agentLabRuns).values({
			id: runId,
			agentId,
			configVersionId: body.configVersionId ?? publishedVer.id,
			datasetLabel,
			provider: completion.provider,
			model: completion.model,
			reasoningEffort,
			draftInstructions: instructions,
			inputSnapshotJson,
			outputJson: JSON.stringify(completion.data),
			toolCallsJson: JSON.stringify(toolCalls),
			evaluationJson: JSON.stringify(evaluation),
			status: 'Completed',
			inputTokens: totalInputTokens,
			outputTokens: totalOutputTokens,
			costUsd: Number(totalCostUsd.toFixed(6)),
			durationMs,
			triggeredByUserId: locals.user.id,
			createdAt: new Date().toISOString()
		});

		await emitGraphEvent(
			'task_completed',
			agentId,
			'lead_captive_consultant',
			'completed',
			`Lab run completed (${toolCalls.length} tool steps, ${retrievedSources.length} sources).`,
			{ summary: completion.data.summary, evaluation }
		);

		return json({
			ok: true,
			labRunId: runId,
			mode,
			provider: completion.provider,
			model: completion.model,
			durationMs,
			inputTokens: totalInputTokens,
			outputTokens: totalOutputTokens,
			costUsd: Number(totalCostUsd.toFixed(6)),
			planRationale,
			executedQueries,
			retrievedSources,
			toolCalls,
			evaluation,
			output: completion.data
		});
	} catch (err: any) {
		const durationMs = Date.now() - started;
		await emitGraphEvent(
			'task_completed',
			agentId,
			'lead_captive_consultant',
			'failed',
			`Lab run failed: ${err?.message || 'Unknown error'}`
		);
		await db.insert(agentLabRuns).values({
			id: runId,
			agentId,
			configVersionId: body.configVersionId ?? publishedVer.id,
			datasetLabel,
			provider,
			model,
			reasoningEffort,
			draftInstructions: instructions,
			inputSnapshotJson,
			toolCallsJson: JSON.stringify(toolCalls),
			status: 'Failed',
			errorMessage: err?.message || 'Lab execution failed',
			durationMs,
			triggeredByUserId: locals.user.id,
			createdAt: new Date().toISOString()
		});
		return json({ error: err?.message || 'Lab execution failed', labRunId: runId, toolCalls }, { status: 502 });
	}
};
