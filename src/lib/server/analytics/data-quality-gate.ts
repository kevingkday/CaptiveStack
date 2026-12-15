/**
 * Refined 3-Tier Engagement & Coverage-Level Data-Quality Decision Gate.
 *
 * Classifications:
 *  - Blocking errors: prevent engagement-level suitability execution.
 *  - Conditional assessment limitations: allow an explicitly qualified preliminary
 *    assessment of adequately documented lines while constraining affected lines.
 *  - Informational warnings: recorded for audit transparency without blocking.
 */

import type { DeterministicClaimsAnalytics } from './claims';

export type DataQualityGateStatus = 'PASS' | 'QUALIFIED_PASS' | 'BLOCKED';
export type CoverageAssessabilityStatus = 'ASSESSABLE' | 'QUALIFIED' | 'INSUFFICIENT_DATA';

export interface DataQualityIssue {
	code: string;
	dimension:
		| 'document_completeness'
		| 'policy_reconciliation'
		| 'premium_completeness'
		| 'claims_reconciliation'
		| 'exposure_completeness'
		| 'unresolved_conflicts'
		| 'missing_required_info'
		| 'agent_execution';
	tier: 'Blocking' | 'ConditionalLimitation' | 'InformationalWarning';
	severity: 'Blocking' | 'Warning';
	affectedLineOfBusiness?: string | null;
	message: string;
}

export interface CoverageAssessability {
	lineOfBusiness: string;
	status: CoverageAssessabilityStatus;
	hasPolicyDeclaration: boolean;
	hasClaimsHistory: boolean;
	hasHistoricalPremiums: boolean;
	unresolvedHighConflicts: number;
	limitations: string[];
}

export interface DataQualityGateInput {
	documents: Array<{ fileName: string; documentCategory: string; parseStatus: string }>;
	canonicalPolicyCount: number;
	canonicalLinesOfBusiness?: string[];
	historicalPremiums: Array<{ policyYear: number; lineOfBusiness: string; isMissing: boolean }>;
	historicalExposures: Array<{ policyYear: number; exposureType: string; isMissing: boolean }>;
	claimsAnalytics: DeterministicClaimsAnalytics | null;
	conflicts: Array<{
		conflictType: string;
		lineOfBusiness?: string | null;
		severity: string;
		status: string;
		description: string;
	}>;
	missingInfoRequests: Array<{ priority: string; status: string; question: string }>;
	failedAgentTasks: Array<{ agentId: string; errorMessage: string | null }>;
}

export interface DataQualityGateResult {
	gateStatus: DataQualityGateStatus;
	canRunDefinitiveSuitability: boolean;
	canRunQualifiedPreliminary: boolean;
	blockingErrors: DataQualityIssue[];
	conditionalLimitations: DataQualityIssue[];
	informationalWarnings: DataQualityIssue[];
	/** Combined non-blocking items (`conditionalLimitations` + `informationalWarnings`) for backward compatibility. */
	warnings: DataQualityIssue[];
	coverageAssessability: CoverageAssessability[];
	summary: string;
}

const CORE_DOCUMENT_CATEGORIES = new Set(['policy', 'loss_run']);

export function evaluateDataQualityGate(input: DataQualityGateInput): DataQualityGateResult {
	const blockingErrors: DataQualityIssue[] = [];
	const conditionalLimitations: DataQualityIssue[] = [];
	const informationalWarnings: DataQualityIssue[] = [];

	// 1. Document processing completeness (distinguish core vs supplementary documents)
	const failedCoreDocs = input.documents.filter(
		(d) => d.parseStatus === 'Failed' && CORE_DOCUMENT_CATEGORIES.has(d.documentCategory)
	);
	const failedSupplementaryDocs = input.documents.filter(
		(d) => d.parseStatus === 'Failed' && !CORE_DOCUMENT_CATEGORIES.has(d.documentCategory)
	);
	const pendingDocs = input.documents.filter(
		(d) => d.parseStatus === 'Pending' && d.documentCategory !== 'loss_run'
	);

	if (failedCoreDocs.length > 0) {
		blockingErrors.push({
			code: 'CORE_DOC_PARSE_FAILED',
			dimension: 'document_completeness',
			tier: 'Blocking',
			severity: 'Blocking',
			message: `${failedCoreDocs.length} core document(s) failed extraction (${failedCoreDocs.map((d) => d.fileName).join(', ')}). Reprocess core policy/loss-run documents before suitability assessment.`
		});
	}
	if (failedSupplementaryDocs.length > 0) {
		conditionalLimitations.push({
			code: 'SUPPLEMENTARY_DOC_PARSE_FAILED',
			dimension: 'document_completeness',
			tier: 'ConditionalLimitation',
			severity: 'Warning',
			message: `${failedSupplementaryDocs.length} supplementary document(s) failed extraction (${failedSupplementaryDocs.map((d) => `${d.fileName} [${d.documentCategory}]`).join(', ')}). Cross-document checks against those supplementary files are incomplete; preliminary assessment must be explicitly qualified.`
		});
	}
	if (pendingDocs.length > 0) {
		informationalWarnings.push({
			code: 'DOC_PARSE_PENDING',
			dimension: 'document_completeness',
			tier: 'InformationalWarning',
			severity: 'Warning',
			message: `${pendingDocs.length} non-loss-run document(s) have not yet been analyzed.`
		});
	}

	// 2. Policy reconciliation status
	if (input.canonicalPolicyCount === 0) {
		blockingErrors.push({
			code: 'NO_CANONICAL_POLICIES',
			dimension: 'policy_reconciliation',
			tier: 'Blocking',
			severity: 'Blocking',
			message: 'No canonical insurance policies have been reconciled for this engagement.'
		});
	}

	// 3. Premium completeness
	const missingPrems = input.historicalPremiums.filter((p) => p.isMissing);
	if (input.historicalPremiums.length === 0) {
		conditionalLimitations.push({
			code: 'NO_HISTORICAL_PREMIUMS',
			dimension: 'premium_completeness',
			tier: 'ConditionalLimitation',
			severity: 'Warning',
			message: 'No multi-year historical premium records extracted; earned-premium historical loss ratio is unavailable.'
		});
	} else if (missingPrems.length > 0) {
		conditionalLimitations.push({
			code: 'PARTIAL_HISTORICAL_PREMIUMS',
			dimension: 'premium_completeness',
			tier: 'ConditionalLimitation',
			severity: 'Warning',
			message: `${missingPrems.length} historical premium cell(s) are missing (${missingPrems
				.slice(0, 4)
				.map((p) => `PY ${p.policyYear} ${p.lineOfBusiness}`)
				.join(', ')}). Affected lines must be qualified.`
		});
	}

	// 4. Claims reconciliation
	if (!input.claimsAnalytics || input.claimsAnalytics.totalClaims === 0) {
		blockingErrors.push({
			code: 'NO_NORMALIZED_CLAIMS',
			dimension: 'claims_reconciliation',
			tier: 'Blocking',
			severity: 'Blocking',
			message: 'No normalized claim-level loss runs are available. Upload and normalize carrier loss runs first.'
		});
	} else {
		if (input.claimsAnalytics.confirmedDuplicateCount > 0) {
			informationalWarnings.push({
				code: 'DUPLICATE_CLAIMS_EXCLUDED',
				dimension: 'claims_reconciliation',
				tier: 'InformationalWarning',
				severity: 'Warning',
				message: `${input.claimsAnalytics.confirmedDuplicateCount} confirmed duplicate claim record(s) were detected and excluded from aggregate totals.`
			});
		}
		if (input.claimsAnalytics.ambiguousDuplicateCount > 0) {
			conditionalLimitations.push({
				code: 'AMBIGUOUS_DUPLICATE_CLAIMS',
				dimension: 'claims_reconciliation',
				tier: 'ConditionalLimitation',
				severity: 'Warning',
				message: `${input.claimsAnalytics.ambiguousDuplicateCount} ambiguous duplicate claim record(s) remain active pending broker/claims verification.`
			});
		}
		if (input.claimsAnalytics.suspectedMisclassifications.length > 0) {
			conditionalLimitations.push({
				code: 'SUSPECTED_LOB_MISCLASSIFICATION',
				dimension: 'claims_reconciliation',
				tier: 'ConditionalLimitation',
				severity: 'Warning',
				message: `${input.claimsAnalytics.suspectedMisclassifications.length} claim(s) show suspected line-of-business misclassification requiring manual review.`
			});
		}
		if (input.claimsAnalytics.lossRatioBasis === 'unavailable') {
			conditionalLimitations.push({
				code: 'LOSS_RATIO_UNAVAILABLE',
				dimension: 'premium_completeness',
				tier: 'ConditionalLimitation',
				severity: 'Warning',
				message: 'Historical loss ratio is unavailable due to unlinked historical earned premiums.'
			});
		}
	}

	// 5. Exposure completeness
	const missingExposures = input.historicalExposures.filter((e) => e.isMissing);
	if (missingExposures.length > 0) {
		conditionalLimitations.push({
			code: 'MISSING_EXPOSURE_DATA',
			dimension: 'exposure_completeness',
			tier: 'ConditionalLimitation',
			severity: 'Warning',
			message: `${missingExposures.length} historical exposure field(s) are missing (${missingExposures
				.slice(0, 4)
				.map((e) => `PY ${e.policyYear} ${e.exposureType}`)
				.join(', ')}).`
		});
	}

	// 6. Unresolved conflicts (distinguish engagement-wide vs line-scoped High conflicts)
	const openHighConflicts = input.conflicts.filter((c) => c.status === 'Open' && c.severity === 'High');
	const openOtherConflicts = input.conflicts.filter((c) => c.status === 'Open' && c.severity !== 'High');

	const lineScopedHighConflicts = openHighConflicts.filter((c) => Boolean(c.lineOfBusiness));
	const globalHighConflicts = openHighConflicts.filter((c) => !c.lineOfBusiness);

	// Block entire engagement if global High conflicts exist OR if >= half of canonical lines have unresolved High conflicts
	const affectedHighLines = new Set(lineScopedHighConflicts.map((c) => c.lineOfBusiness as string));
	const allLinesBlocked =
		input.canonicalPolicyCount > 0 && affectedHighLines.size >= Math.max(1, Math.ceil(input.canonicalPolicyCount / 2));

	if (globalHighConflicts.length > 0 || allLinesBlocked) {
		blockingErrors.push({
			code: 'UNRESOLVED_MATERIAL_CONFLICTS',
			dimension: 'unresolved_conflicts',
			tier: 'Blocking',
			severity: 'Blocking',
			message: `${openHighConflicts.length} unresolved High-severity document conflict(s) remain open: ${openHighConflicts
				.map((c) => c.description)
				.join(' | ')}`
		});
	} else if (lineScopedHighConflicts.length > 0) {
		for (const c of lineScopedHighConflicts) {
			conditionalLimitations.push({
				code: 'LINE_SCOPED_MATERIAL_CONFLICT',
				dimension: 'unresolved_conflicts',
				tier: 'ConditionalLimitation',
				severity: 'Warning',
				affectedLineOfBusiness: c.lineOfBusiness,
				message: `Unresolved High-severity conflict affecting ${c.lineOfBusiness}: ${c.description}. Do NOT issue a definitive recommendation for ${c.lineOfBusiness} until resolved.`
			});
		}
	}

	if (openOtherConflicts.length > 0) {
		conditionalLimitations.push({
			code: 'UNRESOLVED_NONBLOCKING_CONFLICTS',
			dimension: 'unresolved_conflicts',
			tier: 'ConditionalLimitation',
			severity: 'Warning',
			message: `${openOtherConflicts.length} unresolved Medium/Low document conflict(s) require confirmation (${openOtherConflicts.map((c) => c.description).join(' | ')}).`
		});
	}

	// 7. Missing required information
	const openRequiredMissing = input.missingInfoRequests.filter(
		(m) => m.status === 'Open' && m.priority === 'Required'
	);
	if (openRequiredMissing.length > 0) {
		conditionalLimitations.push({
			code: 'OPEN_REQUIRED_MISSING_INFO',
			dimension: 'missing_required_info',
			tier: 'ConditionalLimitation',
			severity: 'Warning',
			message: `${openRequiredMissing.length} Required missing-information item(s) remain open.`
		});
	}

	// 8. Prior agent failures
	if (input.failedAgentTasks.length > 0) {
		informationalWarnings.push({
			code: 'PRIOR_AGENT_FAILURES',
			dimension: 'agent_execution',
			tier: 'InformationalWarning',
			severity: 'Warning',
			message: `${input.failedAgentTasks.length} prior agent task failure(s) logged in this engagement.`
		});
	}

	// 9. Coverage-level assessability evaluation
	const allLines = Array.from(
		new Set([
			...(input.canonicalLinesOfBusiness || []),
			...(input.claimsAnalytics?.byLineOfBusiness.map((l) => l.lineOfBusiness) || [])
		])
	).filter(Boolean);

	const coverageAssessability: CoverageAssessability[] = allLines.map((lob) => {
		const hasPolicyDeclaration =
			!input.canonicalLinesOfBusiness || input.canonicalLinesOfBusiness.includes(lob);
		const lobClaims = input.claimsAnalytics?.byLineOfBusiness.find((l) => l.lineOfBusiness === lob);
		const hasClaimsHistory = Boolean(lobClaims && lobClaims.claimCount > 0);
		const lobPrems = input.historicalPremiums.filter((p) => p.lineOfBusiness === lob);
		const lobMissingPrems = lobPrems.filter((p) => p.isMissing);
		const hasHistoricalPremiums = lobPrems.length > 0 && lobMissingPrems.length < lobPrems.length;
		const lobHighConflicts = openHighConflicts.filter((c) => c.lineOfBusiness === lob);

		const limitations: string[] = [];
		if (!hasPolicyDeclaration) limitations.push('No canonical policy declaration on file.');
		if (lobHighConflicts.length > 0) {
			limitations.push(
				`${lobHighConflicts.length} unresolved High-severity conflict(s): ${lobHighConflicts.map((c) => c.description).join('; ')}`
			);
		}
		if (lobMissingPrems.length > 0) {
			limitations.push(`Missing historical premiums for ${lobMissingPrems.length} policy year(s).`);
		}
		if (!hasClaimsHistory) {
			limitations.push('Zero or very low historical claim count; standalone experience has low credibility.');
		}

		let status: CoverageAssessabilityStatus = 'ASSESSABLE';
		if (!hasPolicyDeclaration || lobHighConflicts.length > 0) {
			status = 'INSUFFICIENT_DATA';
		} else if (lobMissingPrems.length > 0 || !hasHistoricalPremiums || failedSupplementaryDocs.length > 0) {
			status = 'QUALIFIED';
		}

		return {
			lineOfBusiness: lob,
			status,
			hasPolicyDeclaration,
			hasClaimsHistory,
			hasHistoricalPremiums,
			unresolvedHighConflicts: lobHighConflicts.length,
			limitations
		};
	});

	const warnings = [...conditionalLimitations, ...informationalWarnings];

	if (blockingErrors.length > 0) {
		return {
			gateStatus: 'BLOCKED',
			canRunDefinitiveSuitability: false,
			canRunQualifiedPreliminary: false,
			blockingErrors,
			conditionalLimitations,
			informationalWarnings,
			warnings,
			coverageAssessability,
			summary: `Data-Quality Gate BLOCKED (${blockingErrors.length} blocking error(s), ${conditionalLimitations.length} conditional limitation(s), ${informationalWarnings.length} informational warning(s)).`
		};
	}

	if (conditionalLimitations.length > 0) {
		return {
			gateStatus: 'QUALIFIED_PASS',
			canRunDefinitiveSuitability: false,
			canRunQualifiedPreliminary: true,
			blockingErrors: [],
			conditionalLimitations,
			informationalWarnings,
			warnings,
			coverageAssessability,
			summary: `Data-Quality Gate QUALIFIED PASS (0 blocking errors, ${conditionalLimitations.length} conditional limitation(s), ${informationalWarnings.length} informational warning(s)). Preliminary suitability permitted with explicit coverage-level qualifications.`
		};
	}

	return {
		gateStatus: 'PASS',
		canRunDefinitiveSuitability: true,
		canRunQualifiedPreliminary: true,
		blockingErrors: [],
		conditionalLimitations: [],
		informationalWarnings,
		warnings,
		coverageAssessability,
		summary: `Data-Quality Gate PASSED (0 blocking errors, 0 conditional limitations, ${informationalWarnings.length} informational warning(s)).`
	};
}
