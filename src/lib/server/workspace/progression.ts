/**
 * Plain-English 9-Stage Engagement Progression & Role View Resolver (Phases 2 & 3).
 *
 * Derives stage statuses strictly from actual persisted records — never fabricates
 * progress and never displays unfinished feasibility stages as operational.
 */

import type { DataQualityGateResult } from '$lib/server/analytics/data-quality-gate';

export type WorkspaceRoleView = 'client' | 'consultant' | 'reviewer';

export type StageStatus =
	| 'pending'
	| 'in_progress'
	| 'complete'
	| 'awaiting_information'
	| 'qualified'
	| 'blocked'
	| 'upcoming';

export interface EngagementStageItem {
	stepNumber: number;
	key: string;
	label: string;
	status: StageStatus;
	statusLabel: string;
	summary: string;
	operational: boolean;
}

export interface ProgressionInput {
	hasClientProfile: boolean;
	totalDocuments: number;
	parsedDocuments: number;
	failedDocuments: number;
	canonicalPoliciesCount: number;
	openHighConflictsCount: number;
	totalClaimsCount: number;
	hasClaimsSnapshot: boolean;
	openRequiredQuestionsCount: number;
	dataQualityGate: DataQualityGateResult;
	hasSuitabilityDecision: boolean;
	retentionScenariosCount: number;
	hasIndependentAiReview: boolean;
	independentReviewVerdict: string | null;
	professionalReviews: Array<{
		reviewStatus: string;
		professionalRole: string;
		reviewerName: string;
	}>;
	hasRunningRun: boolean;
}

/**
 * Resolves the authorized default & allowed workspace views from the user's RBAC role.
 */
export function resolveWorkspacePermissions(role?: string | null): {
	defaultView: WorkspaceRoleView;
	allowedViews: WorkspaceRoleView[];
	canRunAutomatedAssessment: boolean;
	canManageReconciliation: boolean;
	canSubmitProfessionalReview: boolean;
	canAccessAdminAgents: boolean;
} {
	switch (role) {
		case 'Admin':
		case 'CaptiveStackAdministrator':
			return {
				defaultView: 'consultant',
				allowedViews: ['client', 'consultant', 'reviewer'],
				canRunAutomatedAssessment: true,
				canManageReconciliation: true,
				canSubmitProfessionalReview: true,
				canAccessAdminAgents: true
			};
		case 'AdviserReviewer':
			return {
				defaultView: 'reviewer',
				allowedViews: ['reviewer', 'client'],
				canRunAutomatedAssessment: false,
				canManageReconciliation: false,
				canSubmitProfessionalReview: true,
				canAccessAdminAgents: false
			};
		case 'AssociationAdministrator':
		case 'AssociationMember':
		default:
			return {
				defaultView: 'client',
				allowedViews: ['client'],
				canRunAutomatedAssessment: true,
				canManageReconciliation: false,
				canSubmitProfessionalReview: false,
				canAccessAdminAgents: false
			};
	}
}

function statusDisplayLabel(s: StageStatus): string {
	switch (s) {
		case 'complete':
			return 'Complete';
		case 'in_progress':
			return 'In Progress';
		case 'awaiting_information':
			return 'Awaiting Information';
		case 'qualified':
			return 'Qualified';
		case 'blocked':
			return 'Blocked';
		case 'upcoming':
			return 'Planned (Next Phase)';
		case 'pending':
		default:
			return 'Pending';
	}
}

export function computeEngagementProgression(input: ProgressionInput): {
	stages: EngagementStageItem[];
	currentStageLabel: string;
	overallProgressPct: number;
	recommendedNextAction: string;
} {
	const stages: EngagementStageItem[] = [];

	// 1. Company information
	stages.push({
		stepNumber: 1,
		key: 'company_information',
		label: 'Company information',
		status: input.hasClientProfile ? 'complete' : 'awaiting_information',
		statusLabel: statusDisplayLabel(input.hasClientProfile ? 'complete' : 'awaiting_information'),
		summary: input.hasClientProfile
			? 'Client profile, jurisdiction, and industry details recorded.'
			: 'Add company profile details to begin.',
		operational: true
	});

	// 2. Insurance document review
	let docStatus: StageStatus = 'pending';
	let docSummary = 'Upload policies, endorsements, and loss runs to start review.';
	if (input.totalDocuments > 0) {
		if (input.hasRunningRun) {
			docStatus = 'in_progress';
			docSummary = `Reviewing uploaded insurance documents (${input.parsedDocuments} of ${input.totalDocuments} processed).`;
		} else if (input.parsedDocuments === 0 && input.failedDocuments > 0) {
			docStatus = 'blocked';
			docSummary = `${input.failedDocuments} document(s) could not be processed. Retry or upload clearer files.`;
		} else if (input.parsedDocuments < input.totalDocuments) {
			docStatus = 'in_progress';
			docSummary = `${input.parsedDocuments} of ${input.totalDocuments} documents reviewed; ready to complete remaining files.`;
		} else if (input.openHighConflictsCount > 0) {
			docStatus = 'qualified';
			docSummary = `${input.canonicalPoliciesCount} coverages reconciled with ${input.openHighConflictsCount} material document conflict(s) flagged for review.`;
		} else {
			docStatus = 'complete';
			docSummary = `${input.canonicalPoliciesCount} coverages reconciled across ${input.parsedDocuments} documents.`;
		}
	}
	stages.push({
		stepNumber: 2,
		key: 'insurance_document_review',
		label: 'Insurance document review',
		status: docStatus,
		statusLabel: statusDisplayLabel(docStatus),
		summary: docSummary,
		operational: true
	});

	// 3. Claims analysis
	let claimsStatus: StageStatus = 'pending';
	let claimsSummary = 'Upload loss runs to analyze historical claims experience.';
	if (input.hasClaimsSnapshot && input.totalClaimsCount > 0) {
		if (input.dataQualityGate.gateStatus === 'BLOCKED') {
			claimsStatus = 'blocked';
			claimsSummary = 'Claims imported, but blocking data quality issues must be resolved.';
		} else if (input.dataQualityGate.conditionalLimitations.length > 0) {
			claimsStatus = 'qualified';
			claimsSummary = `${input.totalClaimsCount} claims analyzed with documented historical data limitations.`;
		} else {
			claimsStatus = 'complete';
			claimsSummary = `${input.totalClaimsCount} claims normalized and reconciled with historical premiums.`;
		}
	}
	stages.push({
		stepNumber: 3,
		key: 'claims_analysis',
		label: 'Claims analysis',
		status: claimsStatus,
		statusLabel: statusDisplayLabel(claimsStatus),
		summary: claimsSummary,
		operational: true
	});

	// 4. Captive suitability
	let suitStatus: StageStatus = 'pending';
	let suitSummary = 'Run the assessment to evaluate which coverages may suit captive retention.';
	if (input.hasRunningRun) {
		suitStatus = 'in_progress';
		suitSummary = 'Evaluating coverage-level suitability and alternative risk-financing options.';
	} else if (input.hasSuitabilityDecision) {
		const hasInsufficient = input.dataQualityGate.coverageAssessability.some(
			(c) => c.status === 'INSUFFICIENT_DATA'
		);
		if (hasInsufficient || input.openRequiredQuestionsCount > 0) {
			suitStatus = 'qualified';
			suitSummary =
				'Preliminary suitability completed with qualifications on coverages missing complete data.';
		} else {
			suitStatus = 'complete';
			suitSummary = 'Coverage-by-coverage preliminary captive suitability assessment completed.';
		}
	} else if (input.dataQualityGate.gateStatus === 'BLOCKED' && input.totalDocuments > 0) {
		suitStatus = 'blocked';
		suitSummary = 'Blocked until required program or claims information is provided.';
	}
	stages.push({
		stepNumber: 4,
		key: 'captive_suitability',
		label: 'Captive suitability',
		status: suitStatus,
		statusLabel: statusDisplayLabel(suitStatus),
		summary: suitSummary,
		operational: true
	});

	// 5. Risk retention analysis (Retrospective engine operational!)
	const retStatus: StageStatus =
		input.retentionScenariosCount > 0
			? 'qualified'
			: input.hasClaimsSnapshot
				? 'pending'
				: 'pending';
	stages.push({
		stepNumber: 5,
		key: 'risk_retention_analysis',
		label: 'Risk retention analysis',
		status: retStatus,
		statusLabel:
			input.retentionScenariosCount > 0 ? 'Retrospective Modelled' : statusDisplayLabel(retStatus),
		summary:
			input.retentionScenariosCount > 0
				? `${input.retentionScenariosCount} historical retention scenario(s) evaluated (retrospective only; prospective actuarial modelling required before final structure).`
				: 'Compare historical retained vs. transferred losses across alternative deductible and layer structures.',
		operational: true
	});

	// 6. Financial feasibility (Explicitly NOT yet operational — Phase 6 roadmap!)
	stages.push({
		stepNumber: 6,
		key: 'financial_feasibility',
		label: 'Financial feasibility',
		status: 'upcoming',
		statusLabel: 'Not Yet Operational',
		summary:
			'Prospective actuarial simulation, multi-year pro forma financial projections, and capital/collateral modelling are scheduled for the next development phase.',
		operational: false
	});

	// 7. Independent review
	let revStatus: StageStatus = 'pending';
	let revSummary = 'Automated independent quality review runs after preliminary suitability.';
	if (input.hasIndependentAiReview) {
		if (input.independentReviewVerdict === 'MATERIAL_DEFICIENCIES') {
			revStatus = 'blocked';
			revSummary = 'Independent review identified material deficiencies requiring revision.';
		} else if (input.independentReviewVerdict === 'REVISIONS_REQUIRED') {
			revStatus = 'awaiting_information';
			revSummary = 'Independent review requested revisions before advancing.';
		} else {
			revStatus = 'qualified';
			revSummary = 'Independent AI review completed with qualifications.';
		}
	}
	stages.push({
		stepNumber: 7,
		key: 'independent_review',
		label: 'Independent review',
		status: revStatus,
		statusLabel: statusDisplayLabel(revStatus),
		summary: revSummary,
		operational: true
	});

	// 8. Professional approval
	const activeApproved = input.professionalReviews.filter(
		(r) => r.reviewStatus === 'Approved' || r.reviewStatus === 'ApprovedWithQualifications'
	);
	const invalidated = input.professionalReviews.filter((r) => r.reviewStatus === 'Invalidated');
	const revisionsReq = input.professionalReviews.filter(
		(r) => r.reviewStatus === 'RevisionsRequested'
	);
	let profStatus: StageStatus = 'pending';
	let profSummary = 'Awaiting qualified actuarial, brokerage, legal, or captive manager review.';
	if (activeApproved.length > 0) {
		profStatus = activeApproved.some((r) => r.reviewStatus === 'ApprovedWithQualifications')
			? 'qualified'
			: 'complete';
		profSummary = `${activeApproved.length} professional review sign-off(s) recorded on current study version.`;
	} else if (invalidated.length > 0) {
		profStatus = 'awaiting_information';
		profSummary =
			'Prior professional approval was invalidated by a material study change and requires re-review.';
	} else if (revisionsReq.length > 0) {
		profStatus = 'awaiting_information';
		profSummary = 'Professional reviewer requested revisions before sign-off.';
	}
	stages.push({
		stepNumber: 8,
		key: 'professional_approval',
		label: 'Professional approval',
		status: profStatus,
		statusLabel: statusDisplayLabel(profStatus),
		summary: profSummary,
		operational: true
	});

	// 9. Final report
	const finalStatus: StageStatus =
		activeApproved.length > 0
			? 'complete'
			: input.hasSuitabilityDecision
				? 'qualified'
				: 'pending';
	stages.push({
		stepNumber: 9,
		key: 'final_report',
		label: 'Final report',
		status: finalStatus,
		statusLabel:
			activeApproved.length > 0
				? 'Professionally Reviewed'
				: input.hasSuitabilityDecision
					? 'Preliminary Draft Ready'
					: 'Pending',
		summary:
			activeApproved.length > 0
				? 'Professionally reviewed preliminary suitability report is available for download.'
				: input.hasSuitabilityDecision
					? 'Downloadable preliminary suitability report is ready (clearly marked as AI-assisted draft awaiting professional sign-off).'
					: 'Report will be generated once preliminary suitability assessment completes.',
		operational: true
	});

	// Progress across operational stages (8 operational stages; stage 6 is explicitly upcoming)
	const operationalStages = stages.filter((s) => s.operational);
	const completedWeight = operationalStages.reduce((acc, s) => {
		if (s.status === 'complete') return acc + 1;
		if (s.status === 'qualified') return acc + 0.85;
		if (s.status === 'in_progress') return acc + 0.4;
		return acc;
	}, 0);
	const overallProgressPct = Math.round((completedWeight / operationalStages.length) * 100);

	// Current stage & plain-English next action
	const activeStage =
		operationalStages.find((s) =>
			['in_progress', 'blocked', 'awaiting_information', 'pending'].includes(s.status)
		) || operationalStages[operationalStages.length - 1];

	let recommendedNextAction = 'Upload insurance policies and loss runs, then click Start Assessment.';
	if (input.totalDocuments > 0 && input.parsedDocuments < input.totalDocuments) {
		recommendedNextAction = 'Click Start Assessment to process remaining insurance documents and run suitability analysis.';
	} else if (input.openRequiredQuestionsCount > 0) {
		recommendedNextAction = `Answer ${input.openRequiredQuestionsCount} outstanding required question(s) so all insurance lines can be fully assessed.`;
	} else if (!input.hasSuitabilityDecision && input.totalDocuments > 0) {
		recommendedNextAction = 'Click Start Assessment to run claims reconciliation and preliminary captive suitability.';
	} else if (input.hasSuitabilityDecision && input.retentionScenariosCount === 0) {
		recommendedNextAction = 'Explore alternative deductible and retention layers in the Risk Retention tab.';
	} else if (activeApproved.length === 0 && input.hasSuitabilityDecision) {
		recommendedNextAction = 'Share the preliminary report with a qualified casualty actuary and commercial broker for professional review.';
	} else if (activeApproved.length > 0) {
		recommendedNextAction = 'Download the reviewed preliminary report and prepare for full actuarial feasibility modelling.';
	}

	return {
		stages,
		currentStageLabel: activeStage.label,
		overallProgressPct,
		recommendedNextAction
	};
}
