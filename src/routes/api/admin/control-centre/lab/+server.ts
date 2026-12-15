import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getDb } from '$lib/server/db';
import { agentLabRuns } from '$lib/server/db/schema';
import { isPlatformAdminRole } from '$lib/server/auth/tenancy';
import { runStructuredCompletion, type ModelProvider } from '$lib/server/ai/router';
import { isValidAgentId, type AgentId } from '$lib/server/agents/registry';
import { validateAgentInstructionsGuardrails } from '$lib/server/agents/config-versions';

const LAB_OUTPUT_SCHEMA = {
	name: 'agent_lab_test_output',
	strict: true,
	schema: {
		type: 'object',
		additionalProperties: false,
		required: ['summary', 'keyFindings', 'assumptions', 'limitations', 'recommendedActions'],
		properties: {
			summary: { type: 'string' },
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
		datasetLabel?: string;
		provider?: ModelProvider;
		model?: string;
		reasoningEffort?: 'low' | 'medium' | 'high';
		draftInstructions?: string;
		inputSnapshotJson?: string;
	};

	if (!body.agentId || !isValidAgentId(body.agentId)) {
		return json({ error: 'Invalid agentId.' }, { status: 400 });
	}
	const instructions = (body.draftInstructions || '').trim();
	if (!instructions) {
		return json({ error: 'Draft system instructions are required.' }, { status: 400 });
	}
	const guardrail = validateAgentInstructionsGuardrails(instructions);
	if (!guardrail.valid) {
		return json({ error: guardrail.violations.join(' ') }, { status: 400 });
	}

	const provider: ModelProvider = body.provider || 'openai';
	const model = body.model || 'gpt-6.3-astra';
	const reasoningEffort = body.reasoningEffort || 'high';
	const datasetLabel = body.datasetLabel || 'Synthetic Lab Test';
	const inputSnapshotJson = body.inputSnapshotJson || '{}';
	const db = getDb(platform.env.DB);
	const started = Date.now();
	const runId = crypto.randomUUID();

	try {
		const completion = await runStructuredCompletion<{
			summary: string;
			keyFindings: string[];
			assumptions: string[];
			limitations: string[];
			recommendedActions: string[];
		}>({
			taskTier: 'specialist',
			systemPrompt: `${instructions}\n\nISOLATED LABORATORY MODE: Analyze the synthetic test snapshot and return structured findings strictly grounded in the input.`,
			userPrompt: `Benchmark Dataset: ${datasetLabel}\n\nInput Snapshot:\n${inputSnapshotJson}`,
			jsonSchema: LAB_OUTPUT_SCHEMA,
			routeOverride: { provider, model, reasoningEffort },
			env: platform.env,
			db: null, // Isolated from active client engagements!
			dataProcessingPolicy: { allowExternalProviders: provider !== 'ollama' }
		});

		const durationMs = Date.now() - started;
		const evaluation = {
			schemaCompliant: true,
			findingsCount: completion.data.keyFindings.length,
			assumptionsCount: completion.data.assumptions.length,
			limitationsDisclosed: completion.data.limitations.length > 0,
			completenessScore:
				completion.data.summary.length > 20 &&
				completion.data.keyFindings.length > 0 &&
				completion.data.limitations.length > 0
					? 'PASS'
					: 'QUALIFIED'
		};

		await db.insert(agentLabRuns).values({
			id: runId,
			agentId: body.agentId as AgentId,
			configVersionId: body.configVersionId ?? null,
			datasetLabel,
			provider: completion.provider,
			model: completion.model,
			reasoningEffort,
			draftInstructions: instructions,
			inputSnapshotJson,
			outputJson: JSON.stringify(completion.data),
			toolCallsJson: JSON.stringify([]),
			evaluationJson: JSON.stringify(evaluation),
			status: 'Completed',
			inputTokens: completion.inputTokens,
			outputTokens: completion.outputTokens,
			costUsd: completion.estimatedCostUsd,
			durationMs,
			triggeredByUserId: locals.user.id,
			createdAt: new Date().toISOString()
		});

		return json({
			ok: true,
			labRunId: runId,
			provider: completion.provider,
			model: completion.model,
			durationMs,
			inputTokens: completion.inputTokens,
			outputTokens: completion.outputTokens,
			costUsd: completion.estimatedCostUsd,
			evaluation,
			output: completion.data
		});
	} catch (err: any) {
		const durationMs = Date.now() - started;
		await db.insert(agentLabRuns).values({
			id: runId,
			agentId: body.agentId as AgentId,
			configVersionId: body.configVersionId ?? null,
			datasetLabel,
			provider,
			model,
			reasoningEffort,
			draftInstructions: instructions,
			inputSnapshotJson,
			status: 'Failed',
			errorMessage: err?.message || 'Lab execution failed',
			durationMs,
			triggeredByUserId: locals.user.id,
			createdAt: new Date().toISOString()
		});
		return json({ error: err?.message || 'Lab execution failed', labRunId: runId }, { status: 502 });
	}
};
