/**
 * Feasibility Study Orchestration & Governance Engine (Phase 4 & Phase 3).
 *
 * Implements:
 * 1. Persistent study state, 12-specialist task dependency graph, versioned findings,
 *    dynamic revision loops, and resumable execution contracts.
 * 2. Human-readable engagement activity event logger (`engagement_activity_events`).
 * 3. Deterministic professional review invalidation whenever material assumptions
 *    or study versions change.
 */

import { and, eq, inArray } from 'drizzle-orm';
import type { Database } from '$lib/server/db';
import {
	engagementActivityEvents,
	feasibilityStudies,
	professionalReviews,
	studyAssumptions,
	studyTaskNodes
} from '$lib/server/db/schema';

export const FEASIBILITY_SPECIALIST_ROLES = [
	'insurance_coverage_analysis',
	'claims_and_exposure_analysis',
	'actuarial_research',
	'actuarial_modelling',
	'independent_actuarial_methodology_review',
	'captive_structuring',
	'reinsurance_and_fronting',
	'capital_and_financing',
	'regulatory_and_domicile_research',
	'tax_and_accounting',
	'financial_modelling',
	'independent_overall_feasibility_review'
] as const;

export type FeasibilitySpecialistRole = (typeof FEASIBILITY_SPECIALIST_ROLES)[number];

export interface SpecialistNodeTemplate {
	role: FeasibilitySpecialistRole;
	title: string;
	dependsOn: FeasibilitySpecialistRole[];
	deterministicServicesRequired: string[];
	operationalNow: boolean;
}

export const FEASIBILITY_DAG_TEMPLATE: SpecialistNodeTemplate[] = [
	{
		role: 'insurance_coverage_analysis',
		title: 'Insurance Coverage & Endorsement Analysis',
		dependsOn: [],
		deterministicServicesRequired: ['reconciliation/program.ts'],
		operationalNow: true
	},
	{
		role: 'claims_and_exposure_analysis',
		title: 'Historical Claims & Exposure Analysis',
		dependsOn: ['insurance_coverage_analysis'],
		deterministicServicesRequired: ['analytics/claims.ts', 'analytics/data-quality-gate.ts'],
		operationalNow: true
	},
	{
		role: 'captive_structuring',
		title: 'Captive Structuring & Retention Layer Design',
		dependsOn: ['insurance_coverage_analysis', 'claims_and_exposure_analysis'],
		deterministicServicesRequired: ['analytics/retention-model.ts'],
		operationalNow: true
	},
	{
		role: 'actuarial_research',
		title: 'Actuarial Research (Credibility, LDF & Trend Selection)',
		dependsOn: ['claims_and_exposure_analysis'],
		deterministicServicesRequired: ['prospective-actuarial-service (Phase 6)'],
		operationalNow: false
	},
	{
		role: 'actuarial_modelling',
		title: 'Prospective Actuarial & Stochastic Loss Modelling',
		dependsOn: ['actuarial_research', 'captive_structuring'],
		deterministicServicesRequired: ['stochastic-simulation-service (Phase 6)'],
		operationalNow: false
	},
	{
		role: 'independent_actuarial_methodology_review',
		title: 'Independent Actuarial Methodology Review',
		dependsOn: ['actuarial_modelling'],
		deterministicServicesRequired: ['actuarial-audit-checks (Phase 6)'],
		operationalNow: false
	},
	{
		role: 'reinsurance_and_fronting',
		title: 'Reinsurance, Fronting & Collateral Structuring',
		dependsOn: ['captive_structuring', 'actuarial_modelling'],
		deterministicServicesRequired: ['reinsurance-layer-pricing-inputs (Phase 6)'],
		operationalNow: false
	},
	{
		role: 'regulatory_and_domicile_research',
		title: 'Regulatory & Domicile Feasibility Research',
		dependsOn: ['captive_structuring'],
		deterministicServicesRequired: ['domicile-statute-registry (Phase 6)'],
		operationalNow: false
	},
	{
		role: 'tax_and_accounting',
		title: 'Tax & Accounting Implications Review',
		dependsOn: ['captive_structuring', 'regulatory_and_domicile_research'],
		deterministicServicesRequired: ['tax-citation-registry (Phase 6)'],
		operationalNow: false
	},
	{
		role: 'capital_and_financing',
		title: 'Capital, Collateral & Liquidity Assessment',
		dependsOn: ['reinsurance_and_fronting', 'regulatory_and_domicile_research'],
		deterministicServicesRequired: ['capital-adequacy-engine (Phase 6)'],
		operationalNow: false
	},
	{
		role: 'financial_modelling',
		title: 'Multi-Year Pro Forma & Comparative TCOR Modelling',
		dependsOn: [
			'independent_actuarial_methodology_review',
			'reinsurance_and_fronting',
			'capital_and_financing',
			'tax_and_accounting'
		],
		deterministicServicesRequired: ['pro-forma-tcor-engine (Phase 6)'],
		operationalNow: false
	},
	{
		role: 'independent_overall_feasibility_review',
		title: 'Independent Overall Feasibility Review',
		dependsOn: ['financial_modelling'],
		deterministicServicesRequired: ['cross-study-consistency-checker'],
		operationalNow: true
	}
];

/**
 * Records a plain-English, human-readable activity event derived from actual execution.
 * Never logs raw tokens, prompts, JSON, or technical model identifiers.
 */
export async function recordActivityEvent(
	db: Database,
	params: {
		engagementId: string;
		stage: string;
		eventType: string;
		headline: string;
		detail?: string | null;
		severity?: 'info' | 'success' | 'warning' | 'action_required';
	}
): Promise<void> {
	await db.insert(engagementActivityEvents).values({
		id: crypto.randomUUID(),
		engagementId: params.engagementId,
		stage: params.stage,
		eventType: params.eventType,
		headline: params.headline,
		detail: params.detail ?? null,
		severity: params.severity ?? 'info',
		createdAt: new Date().toISOString()
	});
}

/**
 * Deterministically invalidates any previously Approved or ApprovedWithQualifications
 * professional review records whenever a material assumption, canonical program record,
 * or study version changes.
 */
export async function invalidateApprovedReviewsOnMaterialChange(
	db: Database,
	engagementId: string,
	reason: string
): Promise<number> {
	const existing = await db.query.professionalReviews.findMany({
		where: and(
			eq(professionalReviews.engagementId, engagementId),
			inArray(professionalReviews.reviewStatus, ['Approved', 'ApprovedWithQualifications'])
		)
	});

	if (existing.length === 0) return 0;

	const now = new Date().toISOString();
	for (const rev of existing) {
		await db
			.update(professionalReviews)
			.set({
				reviewStatus: 'Invalidated',
				invalidatedAt: now,
				invalidationReason: reason,
				updatedAt: now
			})
			.where(eq(professionalReviews.id, rev.id));
	}

	await recordActivityEvent(db, {
		engagementId,
		stage: 'professional_approval',
		eventType: 'review_invalidated',
		headline: `Prior professional approval (${existing.length} record${existing.length > 1 ? 's' : ''}) invalidated due to material study update.`,
		detail: reason,
		severity: 'warning'
	});

	return existing.length;
}

/**
 * Initializes or retrieves a persistent feasibility study and its 12-node specialist DAG.
 */
export async function ensureFeasibilityStudyInitialized(
	db: Database,
	engagementId: string,
	studyVersion = 'v1'
) {
	const existing = await db.query.feasibilityStudies.findFirst({
		where: eq(feasibilityStudies.engagementId, engagementId)
	});
	if (existing) {
		const nodes = await db.query.studyTaskNodes.findMany({
			where: eq(studyTaskNodes.studyId, existing.id)
		});
		return { study: existing, nodes };
	}

	const now = new Date().toISOString();
	const studyId = crypto.randomUUID();
	await db.insert(feasibilityStudies).values({
		id: studyId,
		engagementId,
		studyVersion,
		currentStage: 'preliminary_suitability',
		status: 'Active',
		leadSummary: 'Initialized feasibility study dependency graph awaiting Lead Consultant orchestration.',
		createdAt: now,
		updatedAt: now
	});

	const nodesToInsert = FEASIBILITY_DAG_TEMPLATE.map((tpl) => ({
		id: crypto.randomUUID(),
		engagementId,
		studyId,
		specialistRole: tpl.role,
		title: tpl.title,
		status: tpl.dependsOn.length === 0 ? 'Ready' : 'Pending',
		dependsOnJson: JSON.stringify(tpl.dependsOn),
		inputSnapshotJson: null,
		outputFindingJson: null,
		revisionCount: 0,
		revisionFeedback: null,
		updatedAt: now
	}));

	for (const n of nodesToInsert) {
		await db.insert(studyTaskNodes).values(n);
	}

	const study = await db.query.feasibilityStudies.findFirst({
		where: eq(feasibilityStudies.id, studyId)
	});
	return { study: study!, nodes: nodesToInsert };
}

/**
 * Computes which specialist nodes are currently unblocked and ready to execute,
 * respecting dependency completion and Lead Consultant revision requests.
 */
export function getReadySpecialistNodes(
	nodes: Array<{
		id: string;
		specialistRole: string;
		status: string;
		dependsOnJson: string | null;
	}>
): string[] {
	const completedRoles = new Set(
		nodes.filter((n) => n.status === 'Completed').map((n) => n.specialistRole)
	);
	const ready: string[] = [];
	for (const node of nodes) {
		if (node.status === 'Completed' || node.status === 'InProgress' || node.status === 'Blocked') {
			continue;
		}
		const deps: string[] = node.dependsOnJson ? JSON.parse(node.dependsOnJson) : [];
		if (deps.every((d) => completedRoles.has(d))) {
			ready.push(node.specialistRole);
		}
	}
	return ready;
}

/**
 * Sends a specialist task back for revision (dynamic Lead Consultant or Reviewer challenge),
 * incrementing revisionCount and invalidating downstream dependent tasks.
 */
export async function requestSpecialistTaskRevision(
	db: Database,
	options: {
		studyId: string;
		engagementId: string;
		specialistRole: FeasibilitySpecialistRole;
		feedback: string;
	}
): Promise<{ revisedNodeId: string; invalidatedDownstreamRoles: string[] }> {
	const nodes = await db.query.studyTaskNodes.findMany({
		where: eq(studyTaskNodes.studyId, options.studyId)
	});
	const target = nodes.find((n) => n.specialistRole === options.specialistRole);
	if (!target) {
		throw new Error(`Specialist task "${options.specialistRole}" not found in study.`);
	}

	const now = new Date().toISOString();
	await db
		.update(studyTaskNodes)
		.set({
			status: 'NeedsRevision',
			revisionCount: target.revisionCount + 1,
			revisionFeedback: options.feedback,
			updatedAt: now
		})
		.where(eq(studyTaskNodes.id, target.id));

	// Find all transitive downstream nodes depending on this role
	const invalidatedRoles = new Set<string>();
	let changed = true;
	while (changed) {
		changed = false;
		for (const n of nodes) {
			if (invalidatedRoles.has(n.specialistRole)) continue;
			const deps: string[] = n.dependsOnJson ? JSON.parse(n.dependsOnJson) : [];
			if (deps.includes(options.specialistRole) || deps.some((d) => invalidatedRoles.has(d))) {
				invalidatedRoles.add(n.specialistRole);
				changed = true;
				await db
					.update(studyTaskNodes)
					.set({ status: 'Pending', updatedAt: now })
					.where(eq(studyTaskNodes.id, n.id));
			}
		}
	}

	await recordActivityEvent(db, {
		engagementId: options.engagementId,
		stage: 'independent_review',
		eventType: 'revision_requested',
		headline: `Revision requested for ${target.title}.`,
		detail: options.feedback,
		severity: 'action_required'
	});

	return {
		revisedNodeId: target.id,
		invalidatedDownstreamRoles: Array.from(invalidatedRoles)
	};
}

/**
 * Upserts a study assumption and automatically invalidates prior professional approvals
 * if the assumption is material.
 */
export async function saveStudyAssumption(
	db: Database,
	params: {
		engagementId: string;
		studyVersion?: string;
		category: string;
		title: string;
		valueText: string;
		rationale: string;
		isMaterial: boolean;
		sourceType?: string;
		status?: string;
		userId?: string | null;
	}
): Promise<{ assumptionId: string; invalidatedReviewsCount: number }> {
	const now = new Date().toISOString();
	const id = crypto.randomUUID();
	await db.insert(studyAssumptions).values({
		id,
		engagementId: params.engagementId,
		studyVersion: params.studyVersion || 'v1',
		category: params.category,
		title: params.title,
		valueText: params.valueText,
		rationale: params.rationale,
		isMaterial: params.isMaterial,
		sourceType: params.sourceType || 'CONSULTANT_INPUT',
		status: params.status || 'ConsultantVerified',
		createdByUserId: params.userId ?? null,
		updatedAt: now
	});

	let invalidatedReviewsCount = 0;
	if (params.isMaterial) {
		invalidatedReviewsCount = await invalidateApprovedReviewsOnMaterialChange(
			db,
			params.engagementId,
			`Material assumption "${params.title}" updated to "${params.valueText}".`
		);
	}

	return { assumptionId: id, invalidatedReviewsCount };
}
