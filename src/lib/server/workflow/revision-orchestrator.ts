/**
 * Autonomous Revision Loop & Durable Orchestration Runner (Phases 9 & 10).
 *
 * Executes the complete 9-step autonomous revision cycle:
 *   1. Specialist submits findings
 *   2. Independent Actuarial Methodology Reviewer raises specific objections
 *   3. Lead Captive Consultant evaluates objections & separates analytical vs software defects
 *      (agents NEVER modify production calculation-engine source code)
 *   4. Lead Consultant delegates corrective research / recalculations
 *   5. Specialists execute corrective SERPAPI / Firecrawl / Python actuarial work
 *   6. Assumptions and findings are revised
 *   7. Dependent calculations are invalidated and recalculated
 *   8. Independent Methodology Review is repeated
 *   9. Reaches accepted-with-qualifications, qualified, blocked, or unresolved determination
 *      (NEVER forces approval merely because revision budget is exhausted)
 */

import type { Database } from '$lib/server/db';
import { agentRuns } from '$lib/server/db/schema';
import type { DataProcessingPolicy, FallbackPolicy, ProviderEnv } from '$lib/server/ai/router';
import { recordAgentExecutionEvent } from '$lib/server/observability/event-bus';
import {
	executeIdempotentCheckpoint,
	transitionStudyRunStatus
} from './durable-runner';
import {
	runActuarialModellingAgent,
	type ActuarialModellingOutput
} from '$lib/server/agents/actuarial-modelling';
import {
	runActuarialMethodologyReviewAgent,
	type ActuarialMethodologyReviewOutput
} from '$lib/server/agents/actuarial-methodology-review';

export type FinalStudyDetermination =
	| 'ACCEPTED_WITH_QUALIFICATIONS'
	| 'QUALIFIED_UNRESOLVED_OBJECTIONS'
	| 'BLOCKED_SOFTWARE_DEFECT'
	| 'BLOCKED_INSUFFICIENT_DATA';

export interface RevisionCycleResult {
	determination: FinalStudyDetermination;
	cyclesExecuted: number;
	softwareDefectsDetected: string[];
	unresolvedObjections: string[];
	finalModelling: ActuarialModellingOutput;
	finalReview: ActuarialMethodologyReviewOutput;
	totalCostUsd: number;
	cycleHistory: Array<{
		cycle: number;
		verdict: string;
		requiresRevision: boolean;
		objectionsCount: number;
		correctiveActionSummary: string;
	}>;
}

const SOFTWARE_DEFECT_PATTERN =
	/\b(engine\s+bug|software\s+defect|implementation\s+error|code\s+bug|formula\s+bug|mislabeled\s+scenario\s+implementation)\b/i;

export function classifyReviewerObjections(objections: string[]): {
	correctableAnalytical: string[];
	softwareDefects: string[];
} {
	const correctableAnalytical: string[] = [];
	const softwareDefects: string[] = [];
	for (const obj of objections) {
		if (SOFTWARE_DEFECT_PATTERN.test(obj)) {
			softwareDefects.push(obj);
		} else {
			correctableAnalytical.push(obj);
		}
	}
	return { correctableAnalytical, softwareDefects };
}

export async function runAutonomousRevisionWorkflow(options: {
	db: Database | null;
	env?: ProviderEnv;
	engagementId: string;
	studyRunId: string;
	engagementType: 'existing_program' | 'new_program';
	contextJson: string;
	initialToolOutputsJson: string;
	recalculateCorrectiveTools?: (
		objections: string[],
		cycle: number
	) => Promise<Record<string, unknown>>;
	maxRevisionCycles?: number;
	dataProcessingPolicy?: DataProcessingPolicy;
	reviewFallbackPolicy?: FallbackPolicy;
}): Promise<RevisionCycleResult> {
	const maxCycles = Math.min(Math.max(1, options.maxRevisionCycles ?? 2), 3);
	let totalCostUsd = 0;
	let currentToolsJson = options.initialToolOutputsJson;
	let priorObjections: string[] = [];
	let latestModelling!: ActuarialModellingOutput;
	let latestReview!: ActuarialMethodologyReviewOutput;
	const cycleHistory: RevisionCycleResult['cycleHistory'] = [];
	const allSoftwareDefects: string[] = [];

	for (let cycle = 1; cycle <= maxCycles; cycle++) {
		const corrId = `${options.studyRunId}-cycle-${cycle}`;

		if (options.db) {
			try {
				await options.db.insert(agentRuns).values({
					id: corrId,
					engagementId: options.engagementId,
					workflowType: 'full_feasibility',
					status: 'Running',
					summary: `Autonomous revision cycle #${cycle}`,
					startedAt: new Date().toISOString()
				});
			} catch {
				// Ignore if already exists on checkpoint retry
			}
			await recordAgentExecutionEvent(options.db, {
				engagementId: options.engagementId,
				studyRunId: options.studyRunId,
				correlationId: corrId,
				idempotencyKey: `${corrId}:delegate-modelling`,
				eventType: cycle === 1 ? 'task_delegated' : 'revision_requested',
				fromAgent: 'lead_captive_consultant',
				toAgent: 'actuarial_research',
				agentStatus: cycle === 1 ? 'working' : 'revising',
				summary:
					cycle === 1
						? 'Lead Consultant delegated prospective actuarial modelling.'
						: `Lead Consultant delegated revision cycle #${cycle} addressing ${priorObjections.length} reviewer objection(s).`,
				payload: { cycle, priorObjections }
			});
		}

		// Step 1/5/6: Specialist Actuarial Modelling (checkpointed if DB present)
		const runMod = async () => {
			const res = await runActuarialModellingAgent({
				db: options.db,
				env: options.env,
				runId: corrId,
				engagementId: options.engagementId,
				engagementType: options.engagementType,
				contextJson: options.contextJson,
				deterministicToolOutputsJson: currentToolsJson,
				priorReviewerObjections: priorObjections,
				dataProcessingPolicy: options.dataProcessingPolicy
			});
			return {
				output: res.data,
				costUsd: res.estimatedCostUsd || 0,
				tokens: (res.inputTokens || 0) + (res.outputTokens || 0)
			};
		};

		let modCost = 0;
		if (options.db) {
			const ck = await executeIdempotentCheckpoint(options.db, {
				studyRunId: options.studyRunId,
				engagementId: options.engagementId,
				stepKey: `actuarial_modelling_cycle_${cycle}`,
				idempotencyKey: `${corrId}:modelling`,
				humanStepLabel:
					cycle === 1
						? 'Estimating future claims costs'
						: 'Revising loss estimates following independent review',
				executor: async () => {
					const r = await runMod();
					return { output: r.output, costUsd: r.costUsd };
				}
			});
			latestModelling = ck.output;
		} else {
			const r = await runMod();
			latestModelling = r.output;
			modCost = r.costUsd;
			totalCostUsd += modCost;
		}

		if (options.db) {
			await recordAgentExecutionEvent(options.db, {
				engagementId: options.engagementId,
				studyRunId: options.studyRunId,
				correlationId: corrId,
				idempotencyKey: `${corrId}:finding-submitted`,
				eventType: 'finding_submitted',
				fromAgent: 'actuarial_research',
				toAgent: 'independent_review',
				agentStatus: 'awaiting_review',
				summary: `Submitted prospective modelling (${latestModelling.selectedFrequencyModel}) for independent review.`,
				payload: {
					frequencyModel: latestModelling.selectedFrequencyModel,
					severityModel: latestModelling.selectedSeverityModel,
					assumptionsCount: latestModelling.materialAssumptions.length
				}
			});
		}

		// Step 2/8: Independent Actuarial Methodology Review
		const runRev = async () => {
			const res = await runActuarialMethodologyReviewAgent({
				db: options.db,
				env: options.env,
				runId: corrId,
				studyRunId: options.studyRunId,
				engagementId: options.engagementId,
				contextJson: options.contextJson,
				deterministicToolOutputsJson: currentToolsJson,
				modellingOutputJson: JSON.stringify(latestModelling),
				dataProcessingPolicy: options.dataProcessingPolicy,
				fallbackPolicy: options.reviewFallbackPolicy
			});
			return { output: res.data, costUsd: res.estimatedCostUsd || 0 };
		};

		if (options.db) {
			const ck = await executeIdempotentCheckpoint(options.db, {
				studyRunId: options.studyRunId,
				engagementId: options.engagementId,
				stepKey: `methodology_review_cycle_${cycle}`,
				idempotencyKey: `${corrId}:review`,
				humanStepLabel: 'Reviewing the actuarial assumptions independently',
				executor: runRev
			});
			latestReview = ck.output;
		} else {
			const r = await runRev();
			latestReview = r.output;
			totalCostUsd += r.costUsd;
		}

		const { correctableAnalytical, softwareDefects } = classifyReviewerObjections(
			latestReview.objections || []
		);
		allSoftwareDefects.push(...softwareDefects);

		if (options.db) {
			await recordAgentExecutionEvent(options.db, {
				engagementId: options.engagementId,
				studyRunId: options.studyRunId,
				correlationId: corrId,
				idempotencyKey: `${corrId}:review-result`,
				eventType:
					latestReview.objections.length > 0 ? 'review_objection_raised' : 'task_completed',
				fromAgent: 'independent_review',
				toAgent: 'lead_captive_consultant',
				agentStatus: latestReview.requiresRevisionCycle ? 'revising' : 'completed',
				summary: `Independent audit verdict: ${latestReview.verdict} (${latestReview.objections.length} objections).`,
				payload: {
					verdict: latestReview.verdict,
					objections: latestReview.objections,
					softwareDefects
				}
			});
		}

		if (!latestReview.requiresRevisionCycle || latestReview.verdict === 'ACCEPTABLE_WITH_QUALIFICATIONS') {
			cycleHistory.push({
				cycle,
				verdict: latestReview.verdict,
				requiresRevision: false,
				objectionsCount: latestReview.objections.length,
				correctiveActionSummary: 'Accepted with documented qualifications.'
			});
			if (options.db) {
				await transitionStudyRunStatus(options.db, options.studyRunId, 'Completed', {
					reason: 'Independent methodology review accepted with qualifications.'
				});
			}
			return {
				determination: 'ACCEPTED_WITH_QUALIFICATIONS',
				cyclesExecuted: cycle,
				softwareDefectsDetected: allSoftwareDefects,
				unresolvedObjections: [],
				finalModelling: latestModelling,
				finalReview: latestReview,
				totalCostUsd: Number(totalCostUsd.toFixed(6)),
				cycleHistory
			};
		}

		// If software defect detected: escalate to developer (agents NEVER modify production engine code!)
		if (softwareDefects.length > 0 && correctableAnalytical.length === 0) {
			cycleHistory.push({
				cycle,
				verdict: latestReview.verdict,
				requiresRevision: true,
				objectionsCount: latestReview.objections.length,
				correctiveActionSummary: 'Escalated calculation-engine defect to human developer.'
			});
			return {
				determination: 'BLOCKED_SOFTWARE_DEFECT',
				cyclesExecuted: cycle,
				softwareDefectsDetected: allSoftwareDefects,
				unresolvedObjections: latestReview.objections,
				finalModelling: latestModelling,
				finalReview: latestReview,
				totalCostUsd: Number(totalCostUsd.toFixed(6)),
				cycleHistory
			};
		}

		// Step 4 & 7: If another cycle remains, run corrective recalculations & loop!
		priorObjections = correctableAnalytical.length > 0 ? correctableAnalytical : latestReview.objections;
		let correctiveSummary = `Queued corrective recalculations for ${priorObjections.length} objection(s).`;

		if (cycle < maxCycles && options.recalculateCorrectiveTools) {
			const updatedTools = await options.recalculateCorrectiveTools(priorObjections, cycle);
			currentToolsJson = JSON.stringify(updatedTools);
			correctiveSummary = `Executed corrective Python recalculations (${Object.keys(updatedTools).length} tool outputs refreshed) and passed objections to revision cycle #${cycle + 1}.`;
			if (options.db) {
				await recordAgentExecutionEvent(options.db, {
					engagementId: options.engagementId,
					studyRunId: options.studyRunId,
					correlationId: corrId,
					idempotencyKey: `${corrId}:recalc-complete`,
					eventType: 'calculation_completed',
					fromAgent: 'tool_python_actuarial',
					toAgent: 'actuarial_research',
					agentStatus: 'calculating',
					summary: correctiveSummary
				});
			}
		}

		cycleHistory.push({
			cycle,
			verdict: latestReview.verdict,
			requiresRevision: true,
			objectionsCount: latestReview.objections.length,
			correctiveActionSummary: correctiveSummary
		});
	}

	// Budget / revision cycle cap reached — NEVER force approval!
	if (options.db) {
		await transitionStudyRunStatus(options.db, options.studyRunId, 'WaitingForClient', {
			reason: `Reached maximum autonomous revision cycles (${maxCycles}) with ${priorObjections.length} unresolved methodology objection(s). Escalated for human actuarial judgment.`
		});
	}

	return {
		determination: 'QUALIFIED_UNRESOLVED_OBJECTIONS',
		cyclesExecuted: maxCycles,
		softwareDefectsDetected: allSoftwareDefects,
		unresolvedObjections: priorObjections,
		finalModelling: latestModelling,
		finalReview: latestReview,
		totalCostUsd: Number(totalCostUsd.toFixed(6)),
		cycleHistory
	};
}
