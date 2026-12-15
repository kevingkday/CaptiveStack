/**
 * Persistent Agent Execution Event Bus & Live Graph State Builder (Phases 1, 2 & 3).
 *
 * Records actual observable events (zero fabricated events, zero private chain-of-thought),
 * enforces idempotent deduplication, preserves sequence ordering, links requests/results
 * via correlation IDs, and derives live or historical-replay Svelte Flow graph state.
 */

import { and, asc, desc, eq, lte } from 'drizzle-orm';
import type { Database } from '$lib/server/db';
import {
	agentExecutionEvents,
	type AgentEventType,
	type AgentVisualStatus
} from '$lib/server/db/schema';
import { AGENT_CATALOG, AGENT_IDS } from '$lib/server/agents/registry';

export interface RecordExecutionEventInput {
	organizationId?: string | null;
	engagementId: string;
	studyRunId?: string | null;
	taskId?: string | null;
	correlationId?: string;
	idempotencyKey?: string;
	eventType: AgentEventType;
	fromAgent: string;
	toAgent?: string | null;
	configVersion?: string;
	agentStatus?: AgentVisualStatus;
	summary: string;
	payload?: Record<string, unknown> | null;
	artifactRefs?: string[] | null;
	durationMs?: number;
	tokensUsed?: number;
	costUsd?: number;
}

export const OPERATIONAL_AGENT_IDS = new Set<string>([
	'lead_captive_consultant',
	'insurance_coverage',
	'claims_analysis',
	'captive_structuring',
	'actuarial_research',
	'independent_review'
]);

/**
 * Persists an observable agent execution event idempotently with monotonic sequence numbering.
 */
export async function recordAgentExecutionEvent(
	db: Database,
	input: RecordExecutionEventInput
): Promise<{ id: string; seq: number; deduplicated: boolean; correlationId: string }> {
	const correlationId = input.correlationId || crypto.randomUUID();
	const idempotencyKey =
		input.idempotencyKey ||
		`${input.studyRunId || 'eng'}:${input.eventType}:${input.fromAgent}:${input.toAgent || 'none'}:${correlationId}`;

	const existing = await db.query.agentExecutionEvents.findFirst({
		where: and(
			eq(agentExecutionEvents.engagementId, input.engagementId),
			eq(agentExecutionEvents.idempotencyKey, idempotencyKey)
		)
	});
	if (existing) {
		return {
			id: existing.id,
			seq: existing.seq,
			deduplicated: true,
			correlationId: existing.correlationId
		};
	}

	const lastEvent = await db.query.agentExecutionEvents.findFirst({
		where: input.studyRunId
			? eq(agentExecutionEvents.studyRunId, input.studyRunId)
			: eq(agentExecutionEvents.engagementId, input.engagementId),
		orderBy: [desc(agentExecutionEvents.seq)]
	});
	const nextSeq = (lastEvent?.seq ?? 0) + 1;
	const id = crypto.randomUUID();

	await db.insert(agentExecutionEvents).values({
		id,
		seq: nextSeq,
		organizationId: input.organizationId ?? null,
		engagementId: input.engagementId,
		studyRunId: input.studyRunId ?? null,
		taskId: input.taskId ?? null,
		correlationId,
		idempotencyKey,
		eventType: input.eventType,
		fromAgent: input.fromAgent,
		toAgent: input.toAgent ?? null,
		configVersion: input.configVersion || 'v1',
		agentStatus: input.agentStatus || 'working',
		summary: input.summary,
		payloadJson: input.payload ? JSON.stringify(input.payload) : null,
		artifactRefsJson: input.artifactRefs ? JSON.stringify(input.artifactRefs) : null,
		durationMs: input.durationMs ?? 0,
		tokensUsed: input.tokensUsed ?? 0,
		costUsd: input.costUsd ?? 0,
		createdAt: new Date().toISOString()
	});

	return { id, seq: nextSeq, deduplicated: false, correlationId };
}

export interface GraphAgentNodeData {
	agentId: string;
	label: string;
	roleTier: 'orchestrator' | 'specialist' | 'reviewer' | 'tool';
	operational: boolean;
	status: AgentVisualStatus;
	currentTask: string | null;
	provider: string;
	model: string;
	reasoningEffort: string;
	configVersion: string;
	totalDurationMs: number;
	totalTokens: number;
	totalCostUsd: number;
	eventCount: number;
	objectionCount: number;
	retryCount: number;
}

export interface GraphEdgeData {
	id: string;
	source: string;
	target: string;
	label: string;
	animated: boolean;
	correlationId: string;
	eventType: AgentEventType;
	seq: number;
	summary: string;
	payloadJson: string | null;
	createdAt: string;
}

/**
 * Derives the complete Svelte Flow node & edge graph from actual persisted execution events,
 * supporting both live view (`maxSeq` omitted) and historical execution replay (`maxSeq = N`).
 */
export async function buildAgentGraphSnapshot(
	db: Database,
	options: {
		engagementId?: string | null;
		studyRunId?: string | null;
		maxSeq?: number | null;
	}
): Promise<{
	nodes: Array<{ id: string; type: string; position: { x: number; y: number }; data: GraphAgentNodeData }>;
	edges: Array<{ id: string; source: string; target: string; label: string; animated: boolean; data: GraphEdgeData }>;
	events: Array<typeof agentExecutionEvents.$inferSelect>;
	maxAvailableSeq: number;
}> {
	let events: Array<typeof agentExecutionEvents.$inferSelect> = [];
	if (options.studyRunId) {
		events = await db.query.agentExecutionEvents.findMany({
			where:
				options.maxSeq != null
					? and(
							eq(agentExecutionEvents.studyRunId, options.studyRunId),
							lte(agentExecutionEvents.seq, options.maxSeq)
						)
					: eq(agentExecutionEvents.studyRunId, options.studyRunId),
			orderBy: [asc(agentExecutionEvents.seq)]
		});
	} else if (options.engagementId) {
		events = await db.query.agentExecutionEvents.findMany({
			where:
				options.maxSeq != null
					? and(
							eq(agentExecutionEvents.engagementId, options.engagementId),
							lte(agentExecutionEvents.seq, options.maxSeq)
						)
					: eq(agentExecutionEvents.engagementId, options.engagementId),
			orderBy: [asc(agentExecutionEvents.seq)]
		});
	}

	const maxAvailableSeq = events.reduce((m, e) => Math.max(m, e.seq), 0);

	// Initialize node states from AGENT_CATALOG + shared tool nodes
	const stateByAgent = new Map<string, GraphAgentNodeData>();
	for (const id of AGENT_IDS) {
		const def = AGENT_CATALOG[id];
		stateByAgent.set(id, {
			agentId: id,
			label: def.displayName.replace(' Agent', ''),
			roleTier:
				id === 'lead_captive_consultant'
					? 'orchestrator'
					: id === 'independent_review'
						? 'reviewer'
						: 'specialist',
			operational: OPERATIONAL_AGENT_IDS.has(id),
			status: 'idle',
			currentTask: null,
			provider: def.defaultProvider,
			model: def.defaultModel,
			reasoningEffort: def.defaultReasoningEffort || 'medium',
			configVersion: 'v1',
			totalDurationMs: 0,
			totalTokens: 0,
			totalCostUsd: 0,
			eventCount: 0,
			objectionCount: 0,
			retryCount: 0
		});
	}

	// Shared deterministic & research tool hub nodes
	stateByAgent.set('tool_python_actuarial', {
		agentId: 'tool_python_actuarial',
		label: 'Python Actuarial Engine (17 Tools)',
		roleTier: 'tool',
		operational: true,
		status: 'idle',
		currentTask: null,
		provider: 'deterministic',
		model: 'python-actuarial-v1.0.0',
		reasoningEffort: 'n/a',
		configVersion: 'v1.0.0',
		totalDurationMs: 0,
		totalTokens: 0,
		totalCostUsd: 0,
		eventCount: 0,
		objectionCount: 0,
		retryCount: 0
	});
	stateByAgent.set('tool_external_research', {
		agentId: 'tool_external_research',
		label: 'External Research (SERPAPI + Firecrawl)',
		roleTier: 'tool',
		operational: true,
		status: 'idle',
		currentTask: null,
		provider: 'serpapi+firecrawl',
		model: 'sanitized-web-tools',
		reasoningEffort: 'n/a',
		configVersion: 'v1',
		totalDurationMs: 0,
		totalTokens: 0,
		totalCostUsd: 0,
		eventCount: 0,
		objectionCount: 0,
		retryCount: 0
	});

	const edges: Array<{
		id: string;
		source: string;
		target: string;
		label: string;
		animated: boolean;
		data: GraphEdgeData;
	}> = [];

	const recentWindowSeq = Math.max(0, maxAvailableSeq - 3);

	for (const ev of events) {
		const fromState = stateByAgent.get(ev.fromAgent);
		if (fromState) {
			fromState.status = ev.agentStatus;
			fromState.currentTask = ev.summary;
			fromState.configVersion = ev.configVersion;
			fromState.totalDurationMs += ev.durationMs || 0;
			fromState.totalTokens += ev.tokensUsed || 0;
			fromState.totalCostUsd = Number((fromState.totalCostUsd + (ev.costUsd || 0)).toFixed(6));
			fromState.eventCount += 1;
			if (ev.eventType === 'review_objection_raised') fromState.objectionCount += 1;
			if (ev.eventType === 'task_retried') fromState.retryCount += 1;
		}
		if (ev.toAgent) {
			const toState = stateByAgent.get(ev.toAgent);
			if (toState) {
				if (ev.eventType === 'task_delegated' || ev.eventType === 'revision_requested') {
					toState.status = ev.eventType === 'revision_requested' ? 'revising' : 'working';
					toState.currentTask = ev.summary;
				} else if (ev.eventType === 'calculation_requested') {
					toState.status = 'calculating';
					toState.currentTask = ev.summary;
				} else if (ev.eventType === 'research_query_submitted' || ev.eventType === 'website_retrieved') {
					toState.status = 'researching';
					toState.currentTask = ev.summary;
				}
			}
			const edgeData: GraphEdgeData = {
				id: `edge-${ev.seq}-${ev.fromAgent}-${ev.toAgent}`,
				source: ev.fromAgent,
				target: ev.toAgent,
				label: ev.eventType.replace(/_/g, ' '),
				animated:
					ev.seq >= recentWindowSeq &&
					['task_delegated', 'agent_communication', 'revision_requested', 'research_query_submitted', 'calculation_requested', 'finding_submitted'].includes(
						ev.eventType
					),
				correlationId: ev.correlationId,
				eventType: ev.eventType,
				seq: ev.seq,
				summary: ev.summary,
				payloadJson: ev.payloadJson,
				createdAt: ev.createdAt
			};
			edges.push({
				id: edgeData.id,
				source: edgeData.source,
				target: edgeData.target,
				label: edgeData.label,
				animated: edgeData.animated,
				data: edgeData
			});
		}
	}

	// Deterministic tiered layout (Lead Consultant top -> Active Specialists middle -> Planned Specialists lower -> Shared Tools bottom)
	const layoutPositions: Record<string, { x: number; y: number }> = {
		lead_captive_consultant: { x: 420, y: 20 },
		insurance_coverage: { x: 40, y: 170 },
		claims_analysis: { x: 260, y: 170 },
		actuarial_research: { x: 480, y: 170 },
		captive_structuring: { x: 700, y: 170 },
		independent_review: { x: 920, y: 170 },
		reinsurance_fronting: { x: 40, y: 330 },
		regulatory: { x: 240, y: 330 },
		financing: { x: 440, y: 330 },
		financial_modelling: { x: 640, y: 330 },
		tax_accounting: { x: 840, y: 330 },
		report_assembly: { x: 1040, y: 330 },
		tool_external_research: { x: 260, y: 490 },
		tool_python_actuarial: { x: 620, y: 490 }
	};

	const nodes = Array.from(stateByAgent.values()).map((data) => ({
		id: data.agentId,
		type: 'default',
		position: layoutPositions[data.agentId] || { x: 100, y: 100 },
		data
	}));

	return { nodes, edges, events, maxAvailableSeq };
}
