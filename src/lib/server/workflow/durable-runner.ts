/**
 * Durable Background Study Orchestration & Dynamic Lead Consultant Engine (Phases 1, 3 & 4).
 *
 * Designed for Cloudflare Pages + Cloudflare Workflows / Queues + D1:
 * - Never holds a single HTTP request open for the duration of a feasibility study.
 * - Persists every run, checkpoint, idempotency key, heartbeat, budget, and specialist DAG node in D1.
 * - Supports both `existing_program` and `new_program` engagement pathways.
 * - Supports pause, resume, cancel, waiting-for-client, stale-heartbeat recovery, and bounded budgets.
 * - Exposes structured callable tools for dynamic Lead Consultant orchestration.
 */

import { and, desc, eq } from 'drizzle-orm';
import type { Database } from '$lib/server/db';
import {
	engagements,
	feasibilityStudies,
	missingInfoRequests,
	studyCheckpoints,
	studyRuns,
	studyTaskNodes,
	type StudyRunStatus
} from '$lib/server/db/schema';
import {
	FEASIBILITY_DAG_TEMPLATE,
	invalidateApprovedReviewsOnMaterialChange,
	recordActivityEvent,
	requestSpecialistTaskRevision,
	type FeasibilitySpecialistRole
} from '$lib/server/agents/feasibility-orchestrator';

export type EngagementPathway = 'existing_program' | 'new_program';

export interface NewProgramSpecification {
	productName: string;
	riskDescription: string;
	proposedCoverageAndEligibility: string;
	expectedInsuredPopulation: string;
	exposureUnitsDescription: string;
	estimatedAnnualExposureUnits: number;
	proposedPolicyLimit: number;
	proposedDeductible?: number;
	potentialExclusions: string[];
	estimatedAnnualVolumeOrPremium?: number | null;
	supportingNotes?: string;
}

export interface DurableStudyBudgets {
	maxIterations?: number;
	maxRevisions?: number;
	budgetUsd?: number;
	maxDurationSec?: number;
}

export interface BudgetCheckResult {
	withinBudget: boolean;
	breachedLimit?: 'iterations' | 'revisions' | 'spend_usd' | 'duration_sec';
	reason?: string;
}

/**
 * Evaluates whether a durable study run is still within configured execution budgets.
 */
export function evaluateStudyBudget(run: {
	iterationCount: number;
	maxIterations: number;
	revisionCount: number;
	maxRevisions: number;
	spentUsd: number;
	budgetUsd: number;
	startedAt: string;
	maxDurationSec: number;
}): BudgetCheckResult {
	if (run.iterationCount >= run.maxIterations) {
		return {
			withinBudget: false,
			breachedLimit: 'iterations',
			reason: `Maximum orchestration iterations (${run.maxIterations}) reached.`
		};
	}
	if (run.revisionCount > run.maxRevisions) {
		return {
			withinBudget: false,
			breachedLimit: 'revisions',
			reason: `Maximum revision cycles (${run.maxRevisions}) reached; escalating to human reviewer.`
		};
	}
	if (run.spentUsd >= run.budgetUsd) {
		return {
			withinBudget: false,
			breachedLimit: 'spend_usd',
			reason: `Configured API spend budget ($${run.budgetUsd.toFixed(2)}) reached ($${run.spentUsd.toFixed(4)} spent).`
		};
	}
	const elapsedSec = (Date.now() - new Date(run.startedAt).getTime()) / 1000;
	if (Number.isFinite(elapsedSec) && elapsedSec > run.maxDurationSec) {
		return {
			withinBudget: false,
			breachedLimit: 'duration_sec',
			reason: `Maximum execution window (${run.maxDurationSec}s) exceeded.`
		};
	}
	return { withinBudget: true };
}

/**
 * Starts a durable, non-blocking feasibility study run in D1 (returns immediately;
 * safe for browser disconnection). Automatically selects the appropriate specialist DAG
 * for `existing_program` vs `new_program` (new programs do NOT require historical policies/loss runs).
 */
export async function startDurableStudyRun(
	db: Database,
	options: {
		engagementId: string;
		engagementType: EngagementPathway;
		newProgramSpec?: NewProgramSpecification | null;
		triggeredByUserId?: string | null;
		budgets?: DurableStudyBudgets;
	}
) {
	const now = new Date().toISOString();

	// Persist pathway & new program spec if provided
	await db
		.update(engagements)
		.set({
			engagementType: options.engagementType,
			...(options.newProgramSpec
				? { newProgramSpecJson: JSON.stringify(options.newProgramSpec) }
				: {}),
			updatedAt: now
		})
		.where(eq(engagements.id, options.engagementId));

	// Ensure persistent feasibility study record exists
	let study = await db.query.feasibilityStudies.findFirst({
		where: eq(feasibilityStudies.engagementId, options.engagementId)
	});
	if (!study) {
		const studyId = crypto.randomUUID();
		await db.insert(feasibilityStudies).values({
			id: studyId,
			engagementId: options.engagementId,
			studyVersion: 'v1',
			currentStage:
				options.engagementType === 'new_program' ? 'actuarial_research' : 'claims_analysis',
			status: 'Active',
			leadSummary:
				options.engagementType === 'new_program'
					? 'New Insurance Program feasibility study initialized (no historical policies/loss runs required).'
					: 'Existing Insurance Program feasibility study initialized.',
			createdAt: now,
			updatedAt: now
		});
		study = (await db.query.feasibilityStudies.findFirst({
			where: eq(feasibilityStudies.id, studyId)
		}))!;

		// Seed pathway-appropriate specialist DAG nodes
		const existingNodes = await db.query.studyTaskNodes.findMany({
			where: eq(studyTaskNodes.studyId, study.id)
		});
		if (existingNodes.length === 0) {
			for (const tpl of FEASIBILITY_DAG_TEMPLATE) {
				// For New Insurance Program: skip historical policy/claims dependency requirements
				const isHistoricalOnly =
					options.engagementType === 'new_program' &&
					(tpl.role === 'insurance_coverage_analysis' ||
						tpl.role === 'claims_and_exposure_analysis');
				const adjustedDeps =
					options.engagementType === 'new_program'
						? tpl.dependsOn.filter(
								(d) =>
									d !== 'insurance_coverage_analysis' &&
									d !== 'claims_and_exposure_analysis'
							)
						: tpl.dependsOn;
				await db.insert(studyTaskNodes).values({
					id: crypto.randomUUID(),
					engagementId: options.engagementId,
					studyId: study.id,
					specialistRole: tpl.role,
					title: tpl.title,
					status: isHistoricalOnly
						? 'Skipped'
						: adjustedDeps.length === 0
							? 'Ready'
							: 'Pending',
					dependsOnJson: JSON.stringify(adjustedDeps),
					revisionCount: 0,
					updatedAt: now
				});
			}
		}
	}

	const runId = crypto.randomUUID();
	const runRow = {
		id: runId,
		engagementId: options.engagementId,
		studyId: study.id,
		engagementType: options.engagementType,
		status: 'Queued' as StudyRunStatus,
		checkpointSeq: 0,
		iterationCount: 0,
		maxIterations: options.budgets?.maxIterations ?? 12,
		revisionCount: 0,
		maxRevisions: options.budgets?.maxRevisions ?? 3,
		spentUsd: 0,
		budgetUsd: options.budgets?.budgetUsd ?? 5.0,
		maxDurationSec: options.budgets?.maxDurationSec ?? 900,
		currentStepLabel:
			options.engagementType === 'new_program'
				? 'Researching comparable insurance risks'
				: 'Reviewing historical claims and insurance program',
		waitingReason: null,
		triggeredByUserId: options.triggeredByUserId ?? null,
		startedAt: now,
		lastHeartbeatAt: now,
		completedAt: null,
		errorMessage: null
	};

	await db.insert(studyRuns).values(runRow);

	await recordActivityEvent(db, {
		engagementId: options.engagementId,
		stage: 'financial_feasibility',
		eventType: 'durable_study_queued',
		headline:
			options.engagementType === 'new_program'
				? 'Started new insurance program feasibility study in the background.'
				: 'Started prospective feasibility study in the background.',
		detail: 'You can safely close this page and return later; progress is saved automatically.',
		severity: 'info'
	});

	return runRow;
}

/**
 * Executes a single checkpointed step idempotently. If `idempotencyKey` was already
 * completed for this study run, returns the persisted output without re-executing.
 */
export async function executeIdempotentCheckpoint<T>(
	db: Database,
	options: {
		studyRunId: string;
		engagementId: string;
		stepKey: string;
		idempotencyKey: string;
		humanStepLabel: string;
		inputHash?: string;
		executor: () => Promise<{ output: T; costUsd?: number }>;
	}
): Promise<{ output: T; fromCache: boolean; checkpointSeq: number }> {
	const existing = await db.query.studyCheckpoints.findFirst({
		where: and(
			eq(studyCheckpoints.studyRunId, options.studyRunId),
			eq(studyCheckpoints.idempotencyKey, options.idempotencyKey),
			eq(studyCheckpoints.status, 'Completed')
		)
	});
	if (existing && existing.outputJson) {
		return {
			output: JSON.parse(existing.outputJson) as T,
			fromCache: true,
			checkpointSeq: existing.seq
		};
	}

	const run = await db.query.studyRuns.findFirst({
		where: eq(studyRuns.id, options.studyRunId)
	});
	if (!run) throw new Error(`Study run ${options.studyRunId} not found.`);
	if (run.status === 'Cancelled' || run.status === 'Paused') {
		throw new Error(`Study run is ${run.status}; cannot execute step "${options.stepKey}".`);
	}

	const budgetCheck = evaluateStudyBudget(run);
	if (!budgetCheck.withinBudget) {
		const now = new Date().toISOString();
		await db
			.update(studyRuns)
			.set({
				status: 'Paused',
				waitingReason: budgetCheck.reason,
				lastHeartbeatAt: now
			})
			.where(eq(studyRuns.id, run.id));
		await recordActivityEvent(db, {
			engagementId: options.engagementId,
			stage: 'financial_feasibility',
			eventType: 'budget_limit_reached',
			headline: 'Study paused after reaching configured execution budget.',
			detail: budgetCheck.reason,
			severity: 'warning'
		});
		throw new Error(budgetCheck.reason || 'Study budget exceeded.');
	}

	const startedMs = Date.now();
	const nowStart = new Date().toISOString();
	await db
		.update(studyRuns)
		.set({
			status: 'Running',
			currentStepLabel: options.humanStepLabel,
			lastHeartbeatAt: nowStart
		})
		.where(eq(studyRuns.id, run.id));

	const { output, costUsd = 0 } = await options.executor();
	const durationMs = Date.now() - startedMs;
	const nextSeq = run.checkpointSeq + 1;
	const nowEnd = new Date().toISOString();

	await db.insert(studyCheckpoints).values({
		id: crypto.randomUUID(),
		studyRunId: run.id,
		engagementId: options.engagementId,
		seq: nextSeq,
		stepKey: options.stepKey,
		idempotencyKey: options.idempotencyKey,
		status: 'Completed',
		inputHash: options.inputHash ?? null,
		outputJson: JSON.stringify(output),
		durationMs,
		costUsd,
		createdAt: nowEnd
	});

	await db
		.update(studyRuns)
		.set({
			checkpointSeq: nextSeq,
			iterationCount: run.iterationCount + 1,
			spentUsd: Number((run.spentUsd + costUsd).toFixed(6)),
			lastHeartbeatAt: nowEnd
		})
		.where(eq(studyRuns.id, run.id));

	return { output, fromCache: false, checkpointSeq: nextSeq };
}

export async function transitionStudyRunStatus(
	db: Database,
	studyRunId: string,
	status: StudyRunStatus,
	options: { reason?: string | null; errorMessage?: string | null } = {}
): Promise<void> {
	const run = await db.query.studyRuns.findFirst({
		where: eq(studyRuns.id, studyRunId)
	});
	if (!run) throw new Error(`Study run ${studyRunId} not found.`);
	const now = new Date().toISOString();
	await db
		.update(studyRuns)
		.set({
			status,
			waitingReason: options.reason ?? null,
			errorMessage: options.errorMessage ?? run.errorMessage,
			lastHeartbeatAt: now,
			completedAt:
				status === 'Completed' || status === 'Cancelled' || status === 'Failed' ? now : null
		})
		.where(eq(studyRuns.id, studyRunId));

	const headlineMap: Record<StudyRunStatus, string> = {
		Queued: 'Feasibility study queued for background execution.',
		Running: 'Feasibility study resumed.',
		WaitingForClient: 'Additional information is required before continuing.',
		Paused: 'Feasibility study paused.',
		Completed: 'Feasibility study analysis completed and ready for review.',
		Failed: 'Feasibility study encountered an error and can be safely resumed.',
		Cancelled: 'Feasibility study cancelled.'
	};

	await recordActivityEvent(db, {
		engagementId: run.engagementId,
		stage: 'financial_feasibility',
		eventType: `study_${status.toLowerCase()}`,
		headline: headlineMap[status],
		detail: options.reason || options.errorMessage || null,
		severity:
			status === 'Completed'
				? 'success'
				: status === 'WaitingForClient' || status === 'Failed'
					? 'action_required'
					: 'info'
	});
}

/**
 * Recovers study runs left in `Running` state after an infrastructure interruption
 * (e.g. Worker restart or timeout) by requeuing them from their last completed checkpoint.
 */
export async function recoverInterruptedStudyRuns(
	db: Database,
	engagementId: string,
	staleThresholdMs = 120_000
): Promise<string[]> {
	const runs = await db.query.studyRuns.findMany({
		where: and(eq(studyRuns.engagementId, engagementId), eq(studyRuns.status, 'Running')),
		orderBy: [desc(studyRuns.startedAt)]
	});
	const recovered: string[] = [];
	const cutoff = Date.now() - staleThresholdMs;

	for (const r of runs) {
		const hb = new Date(r.lastHeartbeatAt).getTime();
		if (Number.isFinite(hb) && hb < cutoff) {
			const now = new Date().toISOString();
			await db
				.update(studyRuns)
				.set({
					status: 'Queued',
					lastHeartbeatAt: now,
					currentStepLabel: `Recovering from checkpoint #${r.checkpointSeq}`
				})
				.where(eq(studyRuns.id, r.id));
			await recordActivityEvent(db, {
				engagementId,
				stage: 'financial_feasibility',
				eventType: 'study_recovered',
				headline: `Recovered interrupted study from checkpoint #${r.checkpointSeq}.`,
				detail: 'Prior completed work was preserved automatically.',
				severity: 'info'
			});
			recovered.push(r.id);
		}
	}
	return recovered;
}

/**
 * Structured callable tools for dynamic Lead Captive Consultant orchestration (Phase 4).
 */
export async function executeLeadConsultantTool(
	db: Database,
	params: {
		studyRunId: string;
		engagementId: string;
		studyId: string;
		toolName:
			| 'create_specialist_task'
			| 'request_client_information'
			| 'challenge_and_revise_task'
			| 'escalate_to_human_professional';
		args: Record<string, unknown>;
	}
): Promise<Record<string, unknown>> {
	const now = new Date().toISOString();
	if (params.toolName === 'create_specialist_task') {
		const id = crypto.randomUUID();
		const role = String(params.args.specialistRole || 'actuarial_research');
		const title = String(params.args.title || 'Dynamic Specialist Investigation');
		const dependsOn = Array.isArray(params.args.dependsOn) ? params.args.dependsOn : [];
		await db.insert(studyTaskNodes).values({
			id,
			engagementId: params.engagementId,
			studyId: params.studyId,
			specialistRole: role,
			title,
			status: dependsOn.length === 0 ? 'Ready' : 'Pending',
			dependsOnJson: JSON.stringify(dependsOn),
			inputSnapshotJson: JSON.stringify(params.args.instructions || {}),
			revisionCount: 0,
			updatedAt: now
		});
		await recordActivityEvent(db, {
			engagementId: params.engagementId,
			stage: 'financial_feasibility',
			eventType: 'dynamic_task_created',
			headline: `Added specialist analysis task: ${title}.`,
			severity: 'info'
		});
		return { createdTaskId: id, role, title };
	}

	if (params.toolName === 'request_client_information') {
		const id = crypto.randomUUID();
		const question = String(params.args.question || 'Additional underwriting data required.');
		const rationale = String(params.args.rationale || 'Required to refine actuarial assumptions.');
		const blocking = Boolean(params.args.blocking);
		await db.insert(missingInfoRequests).values({
			id,
			engagementId: params.engagementId,
			category: String(params.args.category || 'Actuarial Data'),
			question,
			rationale,
			priority: blocking ? 'Required' : 'Recommended',
			status: 'Open',
			affectedArea: String(params.args.affectedArea || 'Prospective Actuarial Analysis'),
			canContinueWithout: !blocking,
			createdAt: now
		});
		if (blocking) {
			await transitionStudyRunStatus(db, params.studyRunId, 'WaitingForClient', {
				reason: question
			});
		}
		return { questionId: id, waitingForClient: blocking };
	}

	if (params.toolName === 'challenge_and_revise_task') {
		const run = await db.query.studyRuns.findFirst({ where: eq(studyRuns.id, params.studyRunId) });
		if (run && run.revisionCount >= run.maxRevisions) {
			await transitionStudyRunStatus(db, params.studyRunId, 'WaitingForClient', {
				reason: `Revision limit (${run.maxRevisions}) reached; requires human professional review.`
			});
			return { escalated: true, reason: 'Revision limit reached' };
		}
		const res = await requestSpecialistTaskRevision(db, {
			studyId: params.studyId,
			engagementId: params.engagementId,
			specialistRole: String(params.args.specialistRole) as FeasibilitySpecialistRole,
			feedback: String(params.args.feedback || 'Methodology revision requested.')
		});
		if (run) {
			await db
				.update(studyRuns)
				.set({ revisionCount: run.revisionCount + 1, lastHeartbeatAt: now })
				.where(eq(studyRuns.id, run.id));
		}
		const invalidatedReviews = await invalidateApprovedReviewsOnMaterialChange(
			db,
			params.engagementId,
			`Dynamic revision triggered for ${params.args.specialistRole}: ${params.args.feedback}`
		);
		return { ...res, invalidatedReviews };
	}

	// escalate_to_human_professional
	const issue = String(params.args.issue || 'Requires credentialed actuarial judgment.');
	await recordActivityEvent(db, {
		engagementId: params.engagementId,
		stage: 'professional_approval',
		eventType: 'professional_escalation',
		headline: 'Escalated an unresolved actuarial judgment item for professional review.',
		detail: issue,
		severity: 'action_required'
	});
	return { escalated: true, issue };
}
