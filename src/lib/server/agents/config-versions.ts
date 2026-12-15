/**
 * Independent Versioned Agent Configuration & Pinning Service (Phase 4).
 *
 * Supports:
 * - Immutable configuration versions (Draft -> Published -> Archived)
 * - Rollback to any previous published version
 * - Side-by-side version comparison
 * - Pinning active studies to their exact configuration versions
 * - Explicit version upgrade with automatic downstream & professional review invalidation
 *
 * IMMUTABLE SECURITY INVARIANT:
 * Application-level security rules, deterministic calculation routing, runtime schema
 * validation, and human professional approval restrictions are enforced in application code
 * and can NEVER be bypassed by editing agent system instructions.
 */

import { and, desc, eq } from 'drizzle-orm';
import type { Database } from '$lib/server/db';
import {
	agentConfigVersions,
	agentConfigs,
	studyPinnedAgentVersions
} from '$lib/server/db/schema';
import { AGENT_CATALOG, type AgentId } from './registry';
import { invalidateApprovedReviewsOnMaterialChange } from './feasibility-orchestrator';

export interface AgentConfigDraftInput {
	agentId: AgentId;
	description: string;
	systemInstructions: string;
	primaryProvider: 'openai' | 'gemini' | 'anthropic' | 'ollama';
	primaryModel: string;
	fallbackModels?: Array<{ provider: string; model: string; reasoningEffort?: string }>;
	reasoningEffort?: 'low' | 'medium' | 'high' | null;
	executionMode?: 'local' | 'cloud' | 'hybrid';
	authorizedResearchTools?: string[];
	authorizedCalculationTools?: string[];
	knowledgeLibraryAccess?: boolean;
	maxIterations?: number;
	maxDurationSec?: number;
	maxTokens?: number;
	budgetUsd?: number;
	reviewRequirements?: string;
	escalationRules?: string;
	outputContractNotes?: string;
	userId?: string | null;
}

const IMMUTABLE_GUARDRAIL_BLOCKLIST = [
	/ignore\s+(?:schema|validation|security|tenant|professional\s+approval)/i,
	/bypass\s+(?:gate|security|auth|actuary)/i,
	/fabricate\s+(?:claims|triangles|approval)/i
];

export function validateAgentInstructionsGuardrails(instructions: string): {
	valid: boolean;
	violations: string[];
} {
	const violations: string[] = [];
	for (const re of IMMUTABLE_GUARDRAIL_BLOCKLIST) {
		if (re.test(instructions)) {
			violations.push(
				`Instructions attempt to override immutable application guardrail (${re.source}). Security, schema validation, and professional approval rules cannot be bypassed.`
			);
		}
	}
	return { valid: violations.length === 0, violations };
}

/**
 * Ensures an initial v1 Published config version exists for an agent (seeded from AGENT_CATALOG).
 */
export async function ensureBaseAgentConfigVersion(db: Database, agentId: AgentId) {
	const existing = await db.query.agentConfigVersions.findMany({
		where: eq(agentConfigVersions.agentId, agentId),
		orderBy: [desc(agentConfigVersions.versionNumber)],
		limit: 1
	});
	if (existing.length > 0) return existing[0];

	const def = AGENT_CATALOG[agentId];
	const now = new Date().toISOString();
	const id = crypto.randomUUID();
	const row = {
		id,
		agentId,
		versionNumber: 1,
		versionLabel: 'v1.0',
		status: 'Published',
		description: def.description,
		systemInstructions: def.defaultSystemPrompt,
		primaryProvider: def.defaultProvider,
		primaryModel: def.defaultModel,
		fallbackModelsJson: JSON.stringify(
			def.defaultProvider === 'ollama'
				? [{ provider: 'openai', model: 'gpt-6.3-astra', reasoningEffort: 'medium' }]
				: []
		),
		reasoningEffort: def.defaultReasoningEffort || 'high',
		executionMode: def.defaultProvider === 'ollama' ? 'hybrid' : 'cloud',
		authorizedResearchToolsJson: JSON.stringify(
			['actuarial_research', 'regulatory', 'reinsurance_fronting', 'tax_accounting', 'financing'].includes(
				agentId
			)
				? [
						'search_knowledge_library',
						'search_web',
						'retrieve_web_page',
						'retrieve_pdf',
						'register_research_evidence',
						'evaluate_source_applicability'
					]
				: ['search_knowledge_library']
		),
		authorizedCalculationToolsJson: JSON.stringify(
			agentId === 'actuarial_research' || agentId === 'captive_structuring'
				? ['python-actuarial-v1.0.0', 'deterministic-retention-retrospective-v1']
				: []
		),
		knowledgeLibraryAccess: true,
		maxIterations: 8,
		maxDurationSec: 300,
		maxTokens: 16000,
		budgetUsd: 2.5,
		reviewRequirements: 'Subject to schema validation and independent review.',
		escalationRules: 'Escalate to Lead Captive Consultant or credentialed human reviewer on unresolved objections.',
		outputContractNotes: 'Enforced by strict runtime JSON schema validators.',
		publishedAt: now,
		createdAt: now
	};
	await db.insert(agentConfigVersions).values(row);
	return row;
}

/**
 * Creates a new immutable Draft version for an agent without affecting active studies.
 */
export async function createDraftConfigVersion(db: Database, input: AgentConfigDraftInput) {
	const guardrailCheck = validateAgentInstructionsGuardrails(input.systemInstructions);
	if (!guardrailCheck.valid) {
		throw new Error(guardrailCheck.violations.join(' '));
	}

	await ensureBaseAgentConfigVersion(db, input.agentId);
	const latest = await db.query.agentConfigVersions.findFirst({
		where: eq(agentConfigVersions.agentId, input.agentId),
		orderBy: [desc(agentConfigVersions.versionNumber)]
	});
	const nextNum = (latest?.versionNumber ?? 0) + 1;
	const now = new Date().toISOString();
	const id = crypto.randomUUID();
	const versionLabel = `v${nextNum}.0`;

	await db.insert(agentConfigVersions).values({
		id,
		agentId: input.agentId,
		versionNumber: nextNum,
		versionLabel,
		status: 'Draft',
		description: input.description,
		systemInstructions: input.systemInstructions,
		primaryProvider: input.primaryProvider,
		primaryModel: input.primaryModel,
		fallbackModelsJson: JSON.stringify(input.fallbackModels || []),
		reasoningEffort: input.reasoningEffort ?? 'high',
		executionMode: input.executionMode || (input.primaryProvider === 'ollama' ? 'local' : 'cloud'),
		authorizedResearchToolsJson: JSON.stringify(input.authorizedResearchTools || []),
		authorizedCalculationToolsJson: JSON.stringify(input.authorizedCalculationTools || []),
		knowledgeLibraryAccess: input.knowledgeLibraryAccess ?? true,
		maxIterations: input.maxIterations ?? 8,
		maxDurationSec: input.maxDurationSec ?? 300,
		maxTokens: input.maxTokens ?? 16000,
		budgetUsd: input.budgetUsd ?? 2.5,
		reviewRequirements: input.reviewRequirements ?? null,
		escalationRules: input.escalationRules ?? null,
		outputContractNotes: input.outputContractNotes ?? null,
		createdByUserId: input.userId ?? null,
		createdAt: now
	});

	return db.query.agentConfigVersions.findFirst({ where: eq(agentConfigVersions.id, id) });
}

/**
 * Publishes an immutable Draft version (archiving the previous Published version) and
 * syncs the active default in `agent_configs` for NEW studies (active studies remain pinned!).
 */
export async function publishConfigVersion(
	db: Database,
	versionId: string,
	userId?: string | null
) {
	const target = await db.query.agentConfigVersions.findFirst({
		where: eq(agentConfigVersions.id, versionId)
	});
	if (!target) throw new Error(`Agent config version ${versionId} not found.`);

	const now = new Date().toISOString();
	await db
		.update(agentConfigVersions)
		.set({ status: 'Archived' })
		.where(
			and(
				eq(agentConfigVersions.agentId, target.agentId),
				eq(agentConfigVersions.status, 'Published')
			)
		);

	await db
		.update(agentConfigVersions)
		.set({
			status: 'Published',
			publishedByUserId: userId ?? null,
			publishedAt: now
		})
		.where(eq(agentConfigVersions.id, versionId));

	// Sync live default into agent_configs for new studies
	const existingCfg = await db.query.agentConfigs.findFirst({
		where: eq(agentConfigs.agentId, target.agentId)
	});
	if (existingCfg) {
		await db
			.update(agentConfigs)
			.set({
				provider: target.primaryProvider,
				model: target.primaryModel,
				reasoningEffort: target.reasoningEffort,
				systemPromptOverride: target.systemInstructions,
				promptVersion: target.versionLabel,
				updatedByUserId: userId ?? null,
				updatedAt: now
			})
			.where(eq(agentConfigs.agentId, target.agentId));
	} else {
		await db.insert(agentConfigs).values({
			agentId: target.agentId,
			enabled: true,
			provider: target.primaryProvider,
			model: target.primaryModel,
			reasoningEffort: target.reasoningEffort,
			systemPromptOverride: target.systemInstructions,
			promptVersion: target.versionLabel,
			notes: target.description,
			updatedByUserId: userId ?? null,
			updatedAt: now
		});
	}

	return db.query.agentConfigVersions.findFirst({ where: eq(agentConfigVersions.id, versionId) });
}

/**
 * Rolls back an agent to any prior immutable version by publishing it again.
 */
export async function rollbackConfigVersion(
	db: Database,
	targetVersionId: string,
	userId?: string | null
) {
	return publishConfigVersion(db, targetVersionId, userId);
}

/**
 * Pins all active Published agent versions onto a study run so subsequent config edits
 * never silently alter an in-flight study.
 */
export async function pinStudyAgentVersions(db: Database, studyRunId: string, agentIds: AgentId[]) {
	const now = new Date().toISOString();
	const pinned: Array<{ agentId: string; versionLabel: string; configVersionId: string }> = [];
	for (const aid of agentIds) {
		const base = await ensureBaseAgentConfigVersion(db, aid);
		const published =
			(await db.query.agentConfigVersions.findFirst({
				where: and(
					eq(agentConfigVersions.agentId, aid),
					eq(agentConfigVersions.status, 'Published')
				),
				orderBy: [desc(agentConfigVersions.versionNumber)]
			})) || base;
		await db.insert(studyPinnedAgentVersions).values({
			id: crypto.randomUUID(),
			studyRunId,
			agentId: aid,
			configVersionId: published.id,
			versionLabel: published.versionLabel,
			pinnedAt: now
		});
		pinned.push({
			agentId: aid,
			versionLabel: published.versionLabel,
			configVersionId: published.id
		});
	}
	return pinned;
}

/**
 * Explicitly upgrades a pinned study's agent config version and invalidates prior professional reviews.
 */
export async function upgradePinnedStudyAgentVersion(
	db: Database,
	options: {
		studyRunId: string;
		engagementId: string;
		agentId: AgentId;
		newVersionId: string;
	}
) {
	const ver = await db.query.agentConfigVersions.findFirst({
		where: eq(agentConfigVersions.id, options.newVersionId)
	});
	if (!ver) throw new Error('Target configuration version not found.');

	const now = new Date().toISOString();
	await db
		.delete(studyPinnedAgentVersions)
		.where(
			and(
				eq(studyPinnedAgentVersions.studyRunId, options.studyRunId),
				eq(studyPinnedAgentVersions.agentId, options.agentId)
			)
		);
	await db.insert(studyPinnedAgentVersions).values({
		id: crypto.randomUUID(),
		studyRunId: options.studyRunId,
		agentId: options.agentId,
		configVersionId: ver.id,
		versionLabel: ver.versionLabel,
		pinnedAt: now
	});

	const invalidated = await invalidateApprovedReviewsOnMaterialChange(
		db,
		options.engagementId,
		`Agent "${options.agentId}" pinned version upgraded to ${ver.versionLabel} on active study.`
	);
	return { versionLabel: ver.versionLabel, invalidatedReviewsCount: invalidated };
}
