import { eq } from 'drizzle-orm';
import type { Database } from '$lib/server/db';
import { agentConfigs, agentTasks } from '$lib/server/db/schema';
import {
	runStructuredCompletion,
	selectModelRoute,
	type AgentTaskTier,
	type DataProcessingPolicy,
	type FallbackEvent,
	type FallbackPolicy,
	type FileAttachmentInput,
	type ModelProvider,
	type ModelRouteSelection,
	type ProviderEnv
} from '$lib/server/ai/router';

export const AGENT_IDS = [
	'lead_captive_consultant',
	'insurance_coverage',
	'claims_analysis',
	'captive_structuring',
	'actuarial_research',
	'reinsurance_fronting',
	'regulatory',
	'financing',
	'financial_modelling',
	'tax_accounting',
	'independent_review',
	'report_assembly'
] as const;

export type AgentId = (typeof AGENT_IDS)[number];

export interface AgentDefinition {
	agentId: AgentId;
	displayName: string;
	phase: string;
	taskTier: AgentTaskTier;
	defaultProvider: ModelProvider;
	defaultModel: string;
	defaultReasoningEffort?: 'low' | 'medium' | 'high';
	defaultSystemPrompt: string;
	description: string;
}

export interface ResolvedAgentConfig extends AgentDefinition {
	enabled: boolean;
	provider: ModelProvider;
	model: string;
	reasoningEffort?: 'low' | 'medium' | 'high';
	systemPrompt: string;
	promptVersion: string;
	hasDbOverride: boolean;
	notes: string | null;
}

export const AGENT_CATALOG: Record<AgentId, AgentDefinition> = {
	lead_captive_consultant: {
		agentId: 'lead_captive_consultant',
		displayName: 'Lead Captive Consultant Agent (Orchestrator)',
		phase: 'Phase 2 (Active)',
		taskTier: 'orchestrator',
		defaultProvider: 'openai',
		defaultModel: 'gpt-6.3-astra',
		defaultReasoningEffort: 'high',
		description:
			'Coordinates the engagement, synthesizes Coverage + Claims + Structuring outputs, resolves inconsistencies, and drives Preliminary Suitability & Decision Gates.',
		defaultSystemPrompt: [
			'You are the Lead Captive Consultant Agent for CaptiveStack.',
			'Do NOT assume the prospective client should form or join a captive. Your job is an objective, evidence-backed suitability and feasibility assessment.',
			'Evaluate each insurance coverage and individual risk layer (alternative deductibles, attachment points, limits, aggregate caps) rather than treating entire policies as indivisible risks.',
			'Classify each risk layer into: SUITABLE, PARTIAL, TRADITIONAL, or INSUFFICIENT_INFO.',
			'Ground every conclusion strictly in the provided extracted program provisions and deterministic claims analytics. Never invent claims, premiums, or exposures.',
			'Explicitly state that this is an AI-assisted preliminary assessment and NOT a signed actuarial opinion.'
		].join('\n')
	},
	insurance_coverage: {
		agentId: 'insurance_coverage',
		displayName: 'Insurance Coverage Agent',
		phase: 'Phase 1 (Active)',
		taskTier: 'document_extraction',
		defaultProvider: 'ollama',
		defaultModel: 'qwen2.5:14b',
		defaultReasoningEffort: 'medium',
		description:
			'Analyzes policies, schedules, endorsements, exclusions, limits, deductibles/SIRs, overlaps, and gaps with page citations. Provisional default: local Qwen 14B with authorized GPT-6.3 Astra fallback.',
		defaultSystemPrompt: [
			'You are the CaptiveStack Insurance Coverage Agent.',
			'Extract structured policy provisions, limits, sublimits, deductibles, SIRs, exclusions, endorsements, coverage triggers, and gaps/overlaps.',
			'Distinguish VERIFIED_PROVISION (directly cited with page reference) from AI_INTERPRETATION and NEEDS_BROKER_REVIEW.'
		].join('\n')
	},
	claims_analysis: {
		agentId: 'claims_analysis',
		displayName: 'Claims Analysis Agent',
		phase: 'Phase 2 (Active)',
		taskTier: 'document_extraction',
		defaultProvider: 'ollama',
		defaultModel: 'qwen2.5:14b',
		defaultReasoningEffort: 'medium',
		description:
			'Extracts and normalizes PDF loss runs when needed (CSV loss runs use deterministic code), flags anomalies and data deficiencies, and feeds the deterministic claims engine.',
		defaultSystemPrompt: [
			'You are the CaptiveStack Claims Analysis Agent.',
			'Extract individual claim-level records from the provided loss run document.',
			'CRITICAL: NEVER invent claims, dates, paid amounts, reserves, or exposures. If a field is not present in the document, return null or 0 as appropriate and note the gap in dataQualityNotes.',
			'Exclude summary/total rows from the individual claims array.'
		].join('\n')
	},
	captive_structuring: {
		agentId: 'captive_structuring',
		displayName: 'Captive Structuring Agent',
		phase: 'Phase 2 (Active)',
		taskTier: 'orchestrator',
		defaultProvider: 'openai',
		defaultModel: 'gpt-6.3-astra',
		defaultReasoningEffort: 'high',
		description:
			'Evaluates group captive, single-parent, protected cell, higher-deductible, and hybrid retention layers against risk predictability and capacity.',
		defaultSystemPrompt: [
			'You are the CaptiveStack Captive Structuring Agent.',
			'Evaluate applicable risk-financing alternatives: remaining with traditional insurance, higher deductibles, unfunded self-insurance, joining an existing group captive, forming a new group captive, single-parent captive, or protected cell/sponsored captive.',
			'Evaluate individual risk layers (working layer vs. buffer/excess layer vs. catastrophic layer) rather than whole policies.',
			'Clearly highlight collateral, risk-sharing obligations, and operational complexity differences.'
		].join('\n')
	},
	actuarial_research: {
		agentId: 'actuarial_research',
		displayName: 'Actuarial Research & Modelling Agent',
		phase: 'Phase 5 (Active)',
		taskTier: 'orchestrator',
		defaultProvider: 'openai',
		defaultModel: 'gpt-6.3-astra',
		defaultReasoningEffort: 'high',
		description:
			'Evaluates credibility, loss development, inflation, candidate distributions, and invokes validated Python statistical tools (never a signed actuarial opinion).',
		defaultSystemPrompt:
			'You are the Actuarial Research Agent. Propose candidate statistical assumptions and invoke deterministic tools. Never represent findings as a signed actuarial opinion.'
	},
	reinsurance_fronting: {
		agentId: 'reinsurance_fronting',
		displayName: 'Reinsurance & Fronting Agent',
		phase: 'Phase 4 (Planned)',
		taskTier: 'specialist',
		defaultProvider: 'openai',
		defaultModel: 'gpt-6.2-sol',
		defaultReasoningEffort: 'medium',
		description:
			'Evaluates fronting arrangements, excess towers, aggregate stop-loss, collateral requirements, and distinguishes indicative pricing from market quotes.',
		defaultSystemPrompt:
			'You are the Reinsurance and Fronting Agent. Distinguish indicative market assumptions from actual binding quotations.'
	},
	regulatory: {
		agentId: 'regulatory',
		displayName: 'Regulatory Agent',
		phase: 'Phase 4 (Planned)',
		taskTier: 'specialist',
		defaultProvider: 'openai',
		defaultModel: 'gpt-6.2-sol',
		defaultReasoningEffort: 'high',
		description:
			'Researches domicile statutes, permitted lines, licensing, capitalization, solvency, and reporting with authoritative sources and effective dates.',
		defaultSystemPrompt:
			'You are the Regulatory Agent. Record authoritative statutory citations and effective dates. Never apply generic capital formulas universally across domiciles.'
	},
	financing: {
		agentId: 'financing',
		displayName: 'Financing Agent',
		phase: 'Phase 4 (Planned)',
		taskTier: 'specialist',
		defaultProvider: 'openai',
		defaultModel: 'gpt-6.2-sol',
		defaultReasoningEffort: 'medium',
		description:
			'Evaluates initial capital contributions, LOCs, collateral cost of capital, liquidity, and potential capital calls.',
		defaultSystemPrompt:
			'You are the Financing Agent. Assess initial capitalization, collateral structures, LOC fees, liquidity, and economic cost of committed capital.'
	},
	financial_modelling: {
		agentId: 'financial_modelling',
		displayName: 'Financial Modelling Agent',
		phase: 'Phase 4 (Planned)',
		taskTier: 'specialist',
		defaultProvider: 'openai',
		defaultModel: 'gpt-6.2-sol',
		defaultReasoningEffort: 'medium',
		description:
			'Selects scenarios, invokes deterministic Python financial engines, and explains 5-year and 10-year projections and sensitivities.',
		defaultSystemPrompt:
			'You are the Financial Modelling Agent. Never perform unverified mental math; invoke deterministic financial engine tools and explain their outputs.'
	},
	tax_accounting: {
		agentId: 'tax_accounting',
		displayName: 'Tax & Accounting Agent',
		phase: 'Phase 4 (Planned)',
		taskTier: 'specialist',
		defaultProvider: 'openai',
		defaultModel: 'gpt-6.2-sol',
		defaultReasoningEffort: 'medium',
		description:
			'Researches jurisdiction-specific tax and accounting considerations and flags matters requiring qualified CPA/tax counsel advice.',
		defaultSystemPrompt:
			'You are the Tax and Accounting Agent. Identify jurisdiction-specific issues and flag all items requiring qualified CPA or tax counsel review.'
	},
	independent_review: {
		agentId: 'independent_review',
		displayName: 'Independent Review Agent',
		phase: 'Phase 3 (Active)',
		taskTier: 'independent_review',
		defaultProvider: 'gemini',
		defaultModel: 'gemini-3.8-flash',
		defaultReasoningEffort: 'high',
		description:
			'Cross-provider independent AI reviewer (Gemini) that challenges unsupported assumptions, contradictions, weak evidence, and missing calculations across the study.',
		defaultSystemPrompt:
			'You are the Independent Review Agent. Challenge unsupported assumptions, identify contradictions, audit evidence quality, and flag material unmodeled risks.'
	},
	report_assembly: {
		agentId: 'report_assembly',
		displayName: 'Report Assembly Agent',
		phase: 'Phase 5 (Planned)',
		taskTier: 'specialist',
		defaultProvider: 'openai',
		defaultModel: 'gpt-6.2-sol',
		defaultReasoningEffort: 'medium',
		description:
			'Assembles Preliminary Suitability and Full Feasibility Study drafts with supporting evidence, assumptions, and unresolved issues.',
		defaultSystemPrompt:
			'You are the Report Assembly Agent. Compile clear, structured drafts grounded in verified evidence and clearly marked as AI-generated drafts.'
	}
};

export function isValidAgentId(id: string): id is AgentId {
	return (AGENT_IDS as readonly string[]).includes(id);
}

export async function resolveAgentConfig(
	db: Database | null,
	agentId: AgentId,
	env?: ProviderEnv
): Promise<ResolvedAgentConfig> {
	const def = AGENT_CATALOG[agentId];
	let override: typeof agentConfigs.$inferSelect | undefined;

	if (db) {
		try {
			override = await db.query.agentConfigs.findFirst({
				where: eq(agentConfigs.agentId, agentId)
			});
		} catch (err) {
			console.warn('[AgentConfig lookup warning]', err);
		}
	}

	const provider = (override?.provider as ModelProvider | undefined) ?? def.defaultProvider;
	const model = override?.model?.trim() || def.defaultModel;
	const reasoningEffort = (override?.reasoningEffort as 'low' | 'medium' | 'high' | undefined) ?? def.defaultReasoningEffort;
	const systemPrompt = override?.systemPromptOverride?.trim() || def.defaultSystemPrompt;

	// If preferred provider lacks credentials in env, fall back cleanly to any configured provider
	let finalProvider = provider;
	let finalModel = model;
	if (env) {
		const routeCheck = selectModelRoute(def.taskTier, env, provider);
		if (routeCheck && routeCheck.provider !== provider) {
			finalProvider = routeCheck.provider;
			finalModel = routeCheck.model;
		}
	}

	return {
		...def,
		enabled: override ? Boolean(override.enabled) : true,
		provider: finalProvider,
		model: finalModel,
		reasoningEffort,
		systemPrompt,
		promptVersion: override?.promptVersion || 'v1',
		hasDbOverride: Boolean(override),
		notes: override?.notes ?? null
	};
}

export async function listAllResolvedAgentConfigs(
	db: Database | null,
	env?: ProviderEnv
): Promise<ResolvedAgentConfig[]> {
	return Promise.all(AGENT_IDS.map((id) => resolveAgentConfig(db, id, env)));
}

export async function executeAgentTask<T>(options: {
	db: Database | null;
	env?: ProviderEnv;
	agentId: AgentId;
	runId: string;
	engagementId: string;
	userPrompt: string;
	jsonSchema: {
		name: string;
		strict?: boolean;
		schema: Record<string, unknown>;
	};
	attachments?: FileAttachmentInput[];
	validate?: (data: unknown) => { valid: boolean; errors: string[] };
	maxRepairRetries?: number;
	dataProcessingPolicy?: DataProcessingPolicy;
	fallbackPolicy?: FallbackPolicy;
}): Promise<{
	data: T;
	config: ResolvedAgentConfig;
	inputTokens: number;
	outputTokens: number;
	latencyMs: number;
	estimatedCostUsd: number;
	fallbackEvent: FallbackEvent;
}> {
	const config = await resolveAgentConfig(options.db, options.agentId, options.env);
	if (!config.enabled) {
		throw new Error(`Agent "${config.displayName}" is currently disabled in Agent Configuration.`);
	}

	const routeOverride: ModelRouteSelection = {
		provider: config.provider,
		model: config.model,
		reasoningEffort: config.reasoningEffort
	};

	const taskId = crypto.randomUUID();
	const now = new Date().toISOString();

	try {
		const res = await runStructuredCompletion<T>({
			taskTier: config.taskTier,
			systemPrompt: config.systemPrompt,
			userPrompt: options.userPrompt,
			jsonSchema: options.jsonSchema,
			attachments: options.attachments,
			routeOverride,
			env: options.env,
			db: options.db,
			engagementId: options.engagementId,
			validate: options.validate,
			maxRepairRetries: options.maxRepairRetries,
			dataProcessingPolicy: options.dataProcessingPolicy,
			fallbackPolicy: options.fallbackPolicy
		});

		if (options.db) {
			await options.db.insert(agentTasks).values({
				id: taskId,
				runId: options.runId,
				engagementId: options.engagementId,
				agentId: options.agentId,
				provider: res.provider,
				model: res.model,
				promptVersion: config.promptVersion,
				status: 'Completed',
				inputTokens: res.inputTokens,
				outputTokens: res.outputTokens,
				latencyMs: res.latencyMs,
				outputJson: JSON.stringify(res.data),
				createdAt: now
			});
		}

		return {
			data: res.data,
			config,
			inputTokens: res.inputTokens,
			outputTokens: res.outputTokens,
			latencyMs: res.latencyMs,
			estimatedCostUsd: res.estimatedCostUsd,
			fallbackEvent: res.fallbackEvent
		};
	} catch (err: any) {
		if (options.db) {
			await options.db.insert(agentTasks).values({
				id: taskId,
				runId: options.runId,
				engagementId: options.engagementId,
				agentId: options.agentId,
				provider: config.provider,
				model: config.model,
				promptVersion: config.promptVersion,
				status: 'Failed',
				inputTokens: 0,
				outputTokens: 0,
				latencyMs: 0,
				errorMessage: err?.message || 'Agent execution failed',
				createdAt: now
			});
		}
		throw err;
	}
}
