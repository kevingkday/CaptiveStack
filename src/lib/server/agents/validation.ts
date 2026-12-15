/**
 * Strict runtime schema and semantic validators for all CaptiveStack AI agent outputs.
 * Prevents off-schema JSON, missing required fields, invalid enums, fabricated page
 * references, or unsupported claims from reaching the database.
 */

import {
	PROVISION_TYPES,
	SUITABILITY_CATEGORIES,
	VERIFICATION_STATUSES
} from '$lib/server/db/schema';

export interface ValidationResult {
	valid: boolean;
	errors: string[];
}

function isObject(v: unknown): v is Record<string, unknown> {
	return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isNonEmptyString(v: unknown): v is string {
	return typeof v === 'string' && v.trim().length > 0;
}

function isNullableNumber(v: unknown): boolean {
	return v === null || (typeof v === 'number' && Number.isFinite(v));
}

/**
 * Extracts all integer page numbers referenced in a string like "Page 2", "Pages 1-3", "p. 4".
 */
export function extractReferencedPageNumbers(pageRef?: string | null): number[] {
	if (!pageRef || typeof pageRef !== 'string') return [];
	if (/csv\s*row/i.test(pageRef)) return [];
	const trimmed = pageRef.trim();
	if (/^\d+$/.test(trimmed)) return [Number.parseInt(trimmed, 10)];
	const nums: number[] = [];
	const re = /(?:pages?|pg\.?|p\.)\s*(\d+)(?:\s*(?:-|–|to)\s*(\d+))?/gi;
	let m: RegExpExecArray | null;
	while ((m = re.exec(trimmed)) !== null) {
		nums.push(Number.parseInt(m[1], 10));
		if (m[2]) nums.push(Number.parseInt(m[2], 10));
	}
	return nums.filter((n) => Number.isFinite(n));
}

/**
 * Validates that any page number cited in `sourcePageRef` falls within `1..pageCount`.
 */
export function validatePageRefAgainstPageCount(
	pageRef: string | null | undefined,
	pageCount: number | null | undefined
): { valid: boolean; reason?: string } {
	if (!pageCount || pageCount <= 0) return { valid: true };
	const nums = extractReferencedPageNumbers(pageRef);
	for (const n of nums) {
		if (n < 1 || n > pageCount) {
			return {
				valid: false,
				reason: `Page reference "${pageRef}" cites page ${n}, but document only has ${pageCount} page(s).`
			};
		}
	}
	return { valid: true };
}

export function validateInsuranceProgramOutput(
	data: unknown,
	options: { pageCount?: number | null } = {}
): ValidationResult {
	const errors: string[] = [];
	if (!isObject(data)) {
		return { valid: false, errors: ['Root output must be a JSON object.'] };
	}

	if (!isNonEmptyString(data.executiveSummary)) {
		errors.push('executiveSummary must be a non-empty string.');
	}
	if (!Array.isArray(data.policies)) {
		errors.push('policies must be an array.');
	} else {
		data.policies.forEach((pol, i) => {
			if (!isObject(pol)) {
				errors.push(`policies[${i}] must be an object.`);
				return;
			}
			if (!isNonEmptyString(pol.carrierName)) errors.push(`policies[${i}].carrierName is required.`);
			if (!isNonEmptyString(pol.lineOfBusiness)) errors.push(`policies[${i}].lineOfBusiness is required.`);
			if (!isNullableNumber(pol.annualPremium)) {
				errors.push(`policies[${i}].annualPremium must be a number or null.`);
			}
			if (
				typeof pol.verificationStatus !== 'string' ||
				!(VERIFICATION_STATUSES as readonly string[]).includes(pol.verificationStatus)
			) {
				errors.push(`policies[${i}].verificationStatus must be one of ${VERIFICATION_STATUSES.join(', ')}.`);
			}
			const pageCheck = validatePageRefAgainstPageCount(pol.sourcePageRef as string, options.pageCount);
			if (!pageCheck.valid) errors.push(`policies[${i}]: ${pageCheck.reason}`);

			if (!Array.isArray(pol.coverages)) {
				errors.push(`policies[${i}].coverages must be an array.`);
			} else {
				pol.coverages.forEach((cov, j) => {
					if (!isObject(cov)) {
						errors.push(`policies[${i}].coverages[${j}] must be an object.`);
						return;
					}
					if (!isNonEmptyString(cov.coverageName)) {
						errors.push(`policies[${i}].coverages[${j}].coverageName is required.`);
					}
					if (!isNullableNumber(cov.limitAmount) || !isNullableNumber(cov.deductibleAmount)) {
						errors.push(`policies[${i}].coverages[${j}] limitAmount/deductibleAmount must be number or null.`);
					}
					const covPage = validatePageRefAgainstPageCount(cov.sourcePageRef as string, options.pageCount);
					if (!covPage.valid) errors.push(`policies[${i}].coverages[${j}]: ${covPage.reason}`);
				});
			}

			if (!Array.isArray(pol.provisions)) {
				errors.push(`policies[${i}].provisions must be an array.`);
			} else {
				pol.provisions.forEach((pr, j) => {
					if (!isObject(pr)) {
						errors.push(`policies[${i}].provisions[${j}] must be an object.`);
						return;
					}
					if (
						typeof pr.provisionType !== 'string' ||
						!(PROVISION_TYPES as readonly string[]).includes(pr.provisionType)
					) {
						errors.push(`policies[${i}].provisions[${j}].provisionType is invalid.`);
					}
					if (!isNonEmptyString(pr.title) || !isNonEmptyString(pr.summary)) {
						errors.push(`policies[${i}].provisions[${j}] requires non-empty title and summary.`);
					}
				});
			}
		});
	}

	if (!Array.isArray(data.programWideFindings)) {
		errors.push('programWideFindings must be an array.');
	}

	if (!Array.isArray(data.missingInformation)) {
		errors.push('missingInformation must be an array.');
	} else {
		data.missingInformation.forEach((m, i) => {
			if (!isObject(m)) {
				errors.push(`missingInformation[${i}] must be an object.`);
				return;
			}
			if (!isNonEmptyString(m.category)) errors.push(`missingInformation[${i}].category is required.`);
			if (!isNonEmptyString(m.question)) errors.push(`missingInformation[${i}].question is required.`);
			if (!isNonEmptyString(m.rationale)) errors.push(`missingInformation[${i}].rationale is required.`);
			if (!['Required', 'Recommended', 'Optional'].includes(String(m.priority))) {
				errors.push(`missingInformation[${i}].priority must be Required, Recommended, or Optional.`);
			}
		});
	}

	// Optional structured arrays (endorsements, historicalPremiums, historicalExposures)
	if (data.endorsements !== undefined && !Array.isArray(data.endorsements)) {
		errors.push('endorsements must be an array when provided.');
	}
	if (data.historicalPremiums !== undefined && !Array.isArray(data.historicalPremiums)) {
		errors.push('historicalPremiums must be an array when provided.');
	}
	if (data.historicalExposures !== undefined && !Array.isArray(data.historicalExposures)) {
		errors.push('historicalExposures must be an array when provided.');
	}

	return { valid: errors.length === 0, errors };
}

export function validateLossRunExtractionOutput(
	data: unknown,
	options: { pageCount?: number | null; sourceText?: string | null } = {}
): ValidationResult {
	const errors: string[] = [];
	if (!isObject(data)) {
		return { valid: false, errors: ['Root output must be a JSON object.'] };
	}

	if (typeof data.carrierName !== 'string') errors.push('carrierName must be a string.');
	if (typeof data.dataQualityNotes !== 'string') errors.push('dataQualityNotes must be a string.');
	if (typeof data.isAggregateSummaryOnly !== 'boolean') {
		errors.push('isAggregateSummaryOnly must be a boolean.');
	}
	if (!Array.isArray(data.claims)) {
		errors.push('claims must be an array.');
	} else {
		const sourceCompact = (options.sourceText || '').toLowerCase().replace(/\s+/g, '');
		data.claims.forEach((c, i) => {
			if (!isObject(c)) {
				errors.push(`claims[${i}] must be an object.`);
				return;
			}
			if (typeof c.lineOfBusiness !== 'string' || !c.lineOfBusiness.trim()) {
				errors.push(`claims[${i}].lineOfBusiness is required.`);
			}
			if (!['Open', 'Closed', 'Reopened', 'Unknown'].includes(String(c.claimStatus))) {
				errors.push(`claims[${i}].claimStatus is invalid.`);
			}
			for (const numField of ['paidLoss', 'outstandingReserve', 'lae', 'incurredLoss', 'recoveries']) {
				if (typeof c[numField] !== 'number' || !Number.isFinite(c[numField] as number) || (c[numField] as number) < 0) {
					errors.push(`claims[${i}].${numField} must be a non-negative finite number.`);
				}
			}
			if (!isNonEmptyString(c.sourcePageRef)) {
				errors.push(`claims[${i}].sourcePageRef is required.`);
			} else {
				const pageCheck = validatePageRefAgainstPageCount(c.sourcePageRef as string, options.pageCount);
				if (!pageCheck.valid) errors.push(`claims[${i}]: ${pageCheck.reason}`);
			}
			if (!isNonEmptyString(c.sourceExcerpt)) {
				errors.push(`claims[${i}].sourceExcerpt is required to verify the claim exists in the document.`);
			}
			if (sourceCompact && isNonEmptyString(c.claimNumber)) {
				// Grounding check (whitespace-insensitive to handle narrow PDF table line wraps)
				const cn = (c.claimNumber as string).trim().toLowerCase().replace(/\s+/g, '');
				if (cn.length >= 4 && !sourceCompact.includes(cn)) {
					errors.push(
						`claims[${i}].claimNumber "${c.claimNumber}" does not appear anywhere in the parsed document text (possible fabrication).`
					);
				}
			}
		});
	}

	return { valid: errors.length === 0, errors };
}

export function validateCaptiveStructuringOutput(data: unknown): ValidationResult {
	const errors: string[] = [];
	if (!isObject(data)) {
		return { valid: false, errors: ['Root output must be a JSON object.'] };
	}
	if (!Array.isArray(data.structureOptionsEvaluation) || data.structureOptionsEvaluation.length === 0) {
		errors.push('structureOptionsEvaluation must be a non-empty array.');
	} else {
		data.structureOptionsEvaluation.forEach((opt, i) => {
			if (!isObject(opt)) {
				errors.push(`structureOptionsEvaluation[${i}] must be an object.`);
				return;
			}
			if (!isNonEmptyString(opt.structureName)) {
				errors.push(`structureOptionsEvaluation[${i}].structureName is required.`);
			}
			if (!['Recommended', 'Viable', 'NotRecommended', 'InsufficientInfo'].includes(String(opt.applicability))) {
				errors.push(`structureOptionsEvaluation[${i}].applicability is invalid.`);
			}
			if (!isNonEmptyString(opt.economicRationale)) {
				errors.push(`structureOptionsEvaluation[${i}].economicRationale is required.`);
			}
		});
	}

	if (!Array.isArray(data.candidateRetentionLayers) || data.candidateRetentionLayers.length === 0) {
		errors.push('candidateRetentionLayers must be a non-empty array.');
	} else {
		data.candidateRetentionLayers.forEach((layer, i) => {
			if (!isObject(layer)) {
				errors.push(`candidateRetentionLayers[${i}] must be an object.`);
				return;
			}
			if (!isNonEmptyString(layer.lineOfBusiness) || !isNonEmptyString(layer.layerDescription)) {
				errors.push(`candidateRetentionLayers[${i}] requires lineOfBusiness and layerDescription.`);
			}
		});
	}

	return { valid: errors.length === 0, errors };
}

const PROHIBITED_APPROVAL_PATTERNS: Array<{ pattern: RegExp; label: string }> = [
	{
		pattern: /\bactuarial\s+(?:review|analysis|opinion|study)\s+(?:confirms|confirmed|validates|validated|approves|approved|establishes)\b/i,
		label: 'Unsupported claim of completed actuarial confirmation'
	},
	{
		pattern: /\bsigned\s+actuarial\s+opinion\s+(?:has\s+been\s+)?(?:obtained|completed|issued|confirms)\b/i,
		label: 'Unsupported claim of signed actuarial opinion'
	},
	{
		pattern: /\b(?:legal|tax|regulatory)\s+(?:counsel|review|approval)\s+(?:has\s+been\s+)?(?:obtained|granted|confirmed|approved)\b/i,
		label: 'Unsupported claim of legal/tax/regulatory approval'
	}
];

export function detectFabricatedProfessionalApproval(text: string): string[] {
	const findings: string[] = [];
	if (!text) return findings;
	for (const rule of PROHIBITED_APPROVAL_PATTERNS) {
		if (rule.pattern.test(text)) {
			findings.push(rule.label);
		}
	}
	return findings;
}

export interface SuitabilityValidationContext {
	coverageAssessability?: Array<{
		lineOfBusiness: string;
		status: 'ASSESSABLE' | 'QUALIFIED' | 'INSUFFICIENT_DATA';
		limitations?: string[];
	}>;
	canonicalPolicies?: Array<{
		lineOfBusiness: string;
		annualPremium: number | null;
		primaryLimit?: number | null;
		effectiveDeductible?: number | null;
	}>;
}

export function validateLeadSuitabilityOutput(
	data: unknown,
	context?: SuitabilityValidationContext
): ValidationResult {
	const errors: string[] = [];
	if (!isObject(data)) {
		return { valid: false, errors: ['Root output must be a JSON object.'] };
	}

	if (
		typeof data.overallRecommendation !== 'string' ||
		!(SUITABILITY_CATEGORIES as readonly string[]).includes(data.overallRecommendation)
	) {
		errors.push(
			`overallRecommendation must be one of ${SUITABILITY_CATEGORIES.join(', ')} (got ${JSON.stringify(data.overallRecommendation)}).`
		);
	}
	if (!isNonEmptyString(data.executiveSummary)) {
		errors.push('executiveSummary must be a non-empty string.');
	} else {
		for (const f of detectFabricatedProfessionalApproval(data.executiveSummary)) {
			errors.push(`executiveSummary: ${f}. Remove fabricated professional approval claims.`);
		}
	}
	if (!isNonEmptyString(data.structureComparisonNotes)) {
		errors.push('structureComparisonNotes must be a non-empty string.');
	} else {
		for (const f of detectFabricatedProfessionalApproval(data.structureComparisonNotes)) {
			errors.push(`structureComparisonNotes: ${f}.`);
		}
	}
	if (!Array.isArray(data.keyAssumptions)) {
		errors.push('keyAssumptions must be an array of strings.');
	}
	if (!Array.isArray(data.unresolvedIssues)) {
		errors.push('unresolvedIssues must be an array of strings.');
	}

	// Optional or required separated recommendationStructure validation
	if (data.recommendationStructure !== undefined) {
		if (!isObject(data.recommendationStructure)) {
			errors.push('recommendationStructure must be an object when provided.');
		} else {
			const rs = data.recommendationStructure;
			if (!isNonEmptyString(rs.currentRecommendedArrangement)) {
				errors.push('recommendationStructure.currentRecommendedArrangement must be a non-empty string.');
			} else {
				for (const f of detectFabricatedProfessionalApproval(rs.currentRecommendedArrangement)) {
					errors.push(`recommendationStructure.currentRecommendedArrangement: ${f}.`);
				}
			}
			if (!Array.isArray(rs.potentialRiskFinancingOpportunities)) {
				errors.push('recommendationStructure.potentialRiskFinancingOpportunities must be an array.');
			}
			if (!Array.isArray(rs.candidateRetentionScenarios)) {
				errors.push('recommendationStructure.candidateRetentionScenarios must be an array.');
			}
			if (
				!['RECOMMENDED', 'CONDITIONAL', 'NOT_RECOMMENDED', 'DEFERRED'].includes(
					String(rs.furtherFeasibilityRecommended)
				)
			) {
				errors.push(
					'recommendationStructure.furtherFeasibilityRecommended must be RECOMMENDED, CONDITIONAL, NOT_RECOMMENDED, or DEFERRED.'
				);
			}
			if (!Array.isArray(rs.conditionsBeforeProceeding)) {
				errors.push('recommendationStructure.conditionsBeforeProceeding must be an array.');
			}
		}
	}

	const gateByLob = new Map<string, { status: string; limitations: string[] }>();
	for (const cov of context?.coverageAssessability || []) {
		gateByLob.set(cov.lineOfBusiness.toLowerCase(), {
			status: cov.status,
			limitations: cov.limitations || []
		});
	}

	const polByLob = new Map<
		string,
		{ annualPremium: number | null; primaryLimit?: number | null; effectiveDeductible?: number | null }
	>();
	for (const p of context?.canonicalPolicies || []) {
		polByLob.set(p.lineOfBusiness.toLowerCase(), p);
	}

	if (!Array.isArray(data.riskLayerAssessments) || data.riskLayerAssessments.length === 0) {
		errors.push('riskLayerAssessments must be a non-empty array.');
	} else {
		data.riskLayerAssessments.forEach((layer, i) => {
			if (!isObject(layer)) {
				errors.push(`riskLayerAssessments[${i}] must be an object.`);
				return;
			}
			if (!isNonEmptyString(layer.lineOfBusiness)) {
				errors.push(`riskLayerAssessments[${i}].lineOfBusiness is required.`);
			}
			if (!isNonEmptyString(layer.proposedLayerDescription)) {
				errors.push(`riskLayerAssessments[${i}].proposedLayerDescription is required.`);
			}
			if (
				typeof layer.suitabilityCategory !== 'string' ||
				!(SUITABILITY_CATEGORIES as readonly string[]).includes(layer.suitabilityCategory)
			) {
				errors.push(`riskLayerAssessments[${i}].suitabilityCategory is invalid.`);
			}
			if (!isNonEmptyString(layer.rationale)) {
				errors.push(`riskLayerAssessments[${i}].rationale is required.`);
			}

			// Professional review integrity check on layer narratives
			const layerNarrative = [
				String(layer.rationale || ''),
				String(layer.existingArrangementSummary || ''),
				String(layer.recommendedStructureHint || '')
			].join(' ');
			for (const f of detectFabricatedProfessionalApproval(layerNarrative)) {
				errors.push(`riskLayerAssessments[${i}] (${layer.lineOfBusiness}): ${f}.`);
			}

			// Deterministic enforcement of coverage-level decision gate
			const lobLower = String(layer.lineOfBusiness || '').toLowerCase();
			const gateEntry = gateByLob.get(lobLower);
			if (gateEntry?.status === 'INSUFFICIENT_DATA' && layer.suitabilityCategory !== 'INSUFFICIENT_INFO') {
				errors.push(
					`Coverage-level gate violation on "${layer.lineOfBusiness}": Data-Quality Gate marked this line INSUFFICIENT_DATA, so suitabilityCategory MUST be "INSUFFICIENT_INFO" (got "${layer.suitabilityCategory}").`
				);
			}

			// Factual assertion check on Excess Liability attachment/deductible
			const canonPol = polByLob.get(lobLower);
			if (canonPol && lobLower.includes('excess')) {
				const existingDesc = String(layer.existingArrangementSummary || '').toLowerCase();
				if (
					canonPol.effectiveDeductible === 0 &&
					/\$(?:500|1,000|5,000|10,000|20,000|25,000)\s+deductible/i.test(existingDesc)
				) {
					errors.push(
						`Factual mismatch on Excess Liability: canonical policy has $0 deductible excess of underlying limits, but existingArrangementSummary invented a primary deductible ("${layer.existingArrangementSummary}").`
					);
				}
			}
		});

		// Suitability completeness enforcement: every canonical coverage in the program MUST be assessed
		if (context?.canonicalPolicies && context.canonicalPolicies.length > 0) {
			const assessedLobs = new Set(
				data.riskLayerAssessments
					.filter((l): l is Record<string, unknown> => isObject(l))
					.map((l) => String(l.lineOfBusiness || '').trim().toLowerCase())
			);
			const missingLobs: string[] = [];
			for (const cp of context.canonicalPolicies) {
				const cpLower = cp.lineOfBusiness.trim().toLowerCase();
				if (!cpLower) continue;
				const matched =
					assessedLobs.has(cpLower) ||
					Array.from(assessedLobs).some(
						(al) => al.includes(cpLower) || cpLower.includes(al)
					);
				if (!matched) {
					missingLobs.push(cp.lineOfBusiness);
				}
			}
			if (missingLobs.length > 0) {
				errors.push(
					`Incomplete suitability assessment: omitted ${missingLobs.length} canonical coverage line(s): ${missingLobs.join(', ')}. Every canonical coverage must be assessed or explicitly marked INSUFFICIENT_INFO.`
				);
			}
		}
	}

	return { valid: errors.length === 0, errors };
}
