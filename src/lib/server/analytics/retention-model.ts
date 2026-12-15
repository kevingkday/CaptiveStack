/**
 * Initial Deterministic Risk Retention Modelling Engine (Phase 5).
 *
 * Evaluates alternative historical retention structures using normalized claims:
 * - Existing deductibles vs. proposed deductibles
 * - Per-claim and per-occurrence retention basis
 * - Attachment points and layer limits
 * - Annual aggregate retention limits (aggregate stop-loss)
 * - Applicable coverage restrictions
 * - Historical retained vs. transferred losses by policy year and in aggregate
 *
 * CRITICAL ACTUARIAL BOUNDARY:
 * This engine performs RETROSPECTIVE HISTORICAL SLICING ONLY.
 * It NEVER invents ground-up losses when claims are net of deductibles or capped,
 * and NEVER represents retrospective calculations as prospective actuarial estimates
 * or a completed feasibility study.
 */

import { normalizeLineOfBusiness } from './claims';
import { invokeActuarialTool, type ActuarialToolResponse } from './actuarial-client';
import type { Database } from '$lib/server/db';

export const RETENTION_ENGINE_VERSION = 'deterministic-retention-retrospective-v1';

export const RETROSPECTIVE_DISCLAIMER =
	'Retrospective historical loss slicing only. Results reflect reported historical incurred losses without loss development (LDF/IBNR), inflation/trend, exposure adjustment, stochastic simulation, reinsurance pricing, or capital/collateral charges. This is NOT an actuarial opinion or a completed captive feasibility study.';

export interface RetentionClaimInput {
	claimNumber?: string | null;
	occurrenceId?: string | null;
	policyYear: number | null;
	lossDate?: string | null;
	lineOfBusiness: string;
	claimStatus?: string | null;
	paidLoss: number;
	outstandingReserve: number;
	lae?: number;
	incurredLoss: number;
	recoveries?: number;
	deductibleAmount?: number | null;
	policyLimitAmount?: number | null;
	currency?: string | null;
	duplicateStatus?: string | null;
	description?: string | null;
}

export interface RetentionScenarioParams {
	scenarioName: string;
	lineOfBusiness: string; // canonical LOB name or 'ALL'
	basis: 'per_claim' | 'per_occurrence';
	existingDeductible: number;
	proposedDeductible: number;
	attachmentPoint: number;
	layerLimit: number | null; // null = unlimited above attachment
	aggregateRetentionLimit: number | null; // null = no annual aggregate stop-loss
	coverageRestrictions?: string[];
	lossBasisDeclared?: 'ground_up' | 'net_of_deductible' | 'policy_limited' | 'unknown';
	laeTreatment?: 'included_in_loss' | 'excluded_from_layer';
	expectedCurrency?: string | null;
}

export type DataSuitabilityStatus =
	| 'SUITABLE_FOR_RETROSPECTIVE_ONLY'
	| 'QUALIFIED_CENSORED_OR_IMMATURE'
	| 'UNSUITABLE_INSUFFICIENT_DATA';

export interface RetentionDataFlag {
	code:
		| 'CENSORED_BELOW_EXISTING_DEDUCTIBLE'
		| 'HIGH_OPEN_RESERVE_IMMATURITY'
		| 'LOW_STATISTICAL_CREDIBILITY'
		| 'LIMITED_HISTORICAL_SPAN'
		| 'OCCURRENCE_GROUPING_APPROXIMATION'
		| 'POTENTIAL_RIGHT_CENSORING'
		| 'MIXED_CURRENCY_DATA'
		| 'LAE_EXCLUDED_FROM_LAYER'
		| 'RECOVERIES_NETTED_IN_LOSS'
		| 'COVERAGE_RESTRICTION_APPLIED'
		| 'NO_ELIGIBLE_CLAIMS';
	severity: 'Blocking' | 'Warning' | 'Info';
	message: string;
}

export interface PolicyYearRetentionBreakdown {
	policyYear: number;
	unitCount: number; // claims or occurrences
	totalHistoricalIncurred: number;
	baselineExistingDeductibleRetained: number;
	clientProposedDeductibleRetained: number;
	layerGrossLossBeforeAggCap: number;
	layerRetainedAfterAggCap: number;
	aggregateStopLossRecovery: number;
	totalRetainedByClientAndLayer: number;
	excessTransferredAboveLayer: number;
	totalTransferred: number;
	aggregateCapBreached: boolean;
	largestUnitLoss: number;
}

export interface RetentionScenarioResult {
	engineVersion: string;
	analysisBasis: 'RETROSPECTIVE_HISTORICAL_ONLY';
	disclaimer: string;
	scenario: RetentionScenarioParams;
	canonicalLineOfBusiness: string;
	dataSuitabilityStatus: DataSuitabilityStatus;
	dataFlags: RetentionDataFlag[];
	eligibleClaimCount: number;
	excludedDuplicateCount: number;
	excludedByRestrictionCount: number;
	evaluatedUnitCount: number; // equals eligibleClaimCount for per_claim, or grouped occurrences
	yearsEvaluated: number;
	openReserveRatioPct: number;
	totals: {
		totalHistoricalIncurred: number;
		baselineExistingDeductibleRetained: number;
		clientProposedDeductibleRetained: number;
		layerRetainedAfterAggCap: number;
		aggregateStopLossRecovery: number;
		totalRetainedByClientAndLayer: number;
		totalTransferred: number;
		incrementalRetentionVsExisting: number;
		retainedSharePct: number;
		transferredSharePct: number;
		averageAnnualTotalRetained: number;
		maxSingleYearTotalRetained: number;
		minSingleYearTotalRetained: number;
		yearsBreachingAggregateCap: number;
	};
	byPolicyYear: PolicyYearRetentionBreakdown[];
}

export interface RetentionComparisonSummary {
	engineVersion: string;
	analysisBasis: 'RETROSPECTIVE_HISTORICAL_ONLY';
	disclaimer: string;
	lineOfBusiness: string;
	scenarios: RetentionScenarioResult[];
}

function round2(n: number): number {
	return Math.round((n + Number.EPSILON) * 100) / 100;
}

function canonicalLobFilter(raw: string): string {
	const trimmed = (raw || 'ALL').trim();
	if (trimmed.toUpperCase() === 'ALL' || trimmed.toLowerCase() === 'all lines') return 'ALL';
	const norm = normalizeLineOfBusiness(trimmed);
	return norm.recognized ? norm.canonical : trimmed;
}

/**
 * Evaluates a single retention structure deterministically against normalized historical claims.
 */
export function evaluateRetentionScenario(
	allClaims: RetentionClaimInput[],
	scenario: RetentionScenarioParams
): RetentionScenarioResult {
	const targetLob = canonicalLobFilter(scenario.lineOfBusiness);
	const restrictions = (scenario.coverageRestrictions || [])
		.map((r) => r.trim().toLowerCase())
		.filter(Boolean);

	let excludedDuplicateCount = 0;
	let excludedByRestrictionCount = 0;
	const eligibleClaims: Array<RetentionClaimInput & { canonicalLob: string; effectiveYear: number }> = [];

	for (const c of allClaims) {
		if (c.duplicateStatus === 'confirmed_duplicate' || c.duplicateStatus === 'superseded_valuation') {
			excludedDuplicateCount += 1;
			continue;
		}
		const norm = normalizeLineOfBusiness(c.lineOfBusiness);
		const lob = norm.recognized ? norm.canonical : c.lineOfBusiness;
		if (targetLob !== 'ALL' && lob.toLowerCase() !== targetLob.toLowerCase()) {
			continue;
		}
		if (restrictions.length > 0) {
			const hay = `${c.description || ''} ${lob}`.toLowerCase();
			if (restrictions.some((kw) => hay.includes(kw))) {
				excludedByRestrictionCount += 1;
				continue;
			}
		}
		const yr =
			c.policyYear ??
			(c.lossDate && /^\d{4}/.test(c.lossDate) ? Number.parseInt(c.lossDate.slice(0, 4), 10) : null);
		if (!yr || !Number.isFinite(yr)) continue;
		eligibleClaims.push({ ...c, canonicalLob: lob, effectiveYear: yr });
	}

	const dataFlags: RetentionDataFlag[] = [];
	if (excludedByRestrictionCount > 0) {
		dataFlags.push({
			code: 'COVERAGE_RESTRICTION_APPLIED',
			severity: 'Info',
			message: `Excluded ${excludedByRestrictionCount} historical claim(s) matching coverage restriction filter(s): ${restrictions.join(', ')}.`
		});
	}

	// Check censoring / deductible basis integrity (NEVER invent ground-up losses)
	const observedDeductibles = eligibleClaims
		.map((c) => c.deductibleAmount)
		.filter((d): d is number => typeof d === 'number' && Number.isFinite(d) && d > 0);
	const maxObservedDeductible = observedDeductibles.length > 0 ? Math.max(...observedDeductibles) : 0;
	const minTargetRetention = Math.min(
		Math.max(0, scenario.proposedDeductible),
		Math.max(0, scenario.attachmentPoint)
	);

	if (
		scenario.lossBasisDeclared === 'net_of_deductible' ||
		(scenario.lossBasisDeclared !== 'ground_up' &&
			(maxObservedDeductible > minTargetRetention ||
				(scenario.existingDeductible > 0 && scenario.proposedDeductible < scenario.existingDeductible)))
	) {
		dataFlags.push({
			code: 'CENSORED_BELOW_EXISTING_DEDUCTIBLE',
			severity: 'Warning',
			message: `Historical claims may be censored or reported net of historical deductibles (existing deductible: $${scenario.existingDeductible.toLocaleString()}, max observed claim deductible: $${maxObservedDeductible.toLocaleString()}). This engine does NOT invent ground-up losses below reported deductibles; lower retention slices may understate true ground-up frequency and severity.`
		});
	}

	if (scenario.basis === 'per_occurrence') {
		const hasExplicitOccIds = eligibleClaims.some((c) => Boolean(c.occurrenceId));
		if (!hasExplicitOccIds) {
			dataFlags.push({
				code: 'OCCURRENCE_GROUPING_APPROXIMATION',
				severity: 'Info',
				message:
					'Per-occurrence mode groups claims sharing the same loss date and line of business because explicit carrier occurrence IDs are absent. Confirm multi-claim events with carrier loss runs.'
			});
		}
	}

	// Currency consistency check (NEVER silently sum mixed currencies!)
	const distinctCurrencies = Array.from(
		new Set(
			eligibleClaims
				.map((c) => (c.currency || scenario.expectedCurrency || '').trim().toUpperCase())
				.filter(Boolean)
		)
	);
	if (distinctCurrencies.length > 1) {
		dataFlags.push({
			code: 'MIXED_CURRENCY_DATA',
			severity: 'Blocking',
			message: `Claims contain mixed currencies (${distinctCurrencies.join(', ')}). Convert all claims to a single reporting currency using verified FX rates before retention slicing.`
		});
	}

	// Claim-level policy limit right-censoring detection
	const rightCensoredCount = eligibleClaims.filter(
		(c) =>
			typeof c.policyLimitAmount === 'number' &&
			c.policyLimitAmount > 0 &&
			c.incurredLoss >= c.policyLimitAmount * 0.98
	).length;
	if (rightCensoredCount > 0) {
		dataFlags.push({
			code: 'POTENTIAL_RIGHT_CENSORING',
			severity: 'Warning',
			message: `${rightCensoredCount} claim(s) reached or approached historical policy limits (right-censored). True uncapped tail severity may be understated.`
		});
	}

	// LAE & Recoveries transparency flags
	const totalLaeObserved = eligibleClaims.reduce((s, c) => s + Math.max(0, c.lae || 0), 0);
	const totalRecoveriesObserved = eligibleClaims.reduce((s, c) => s + Math.max(0, c.recoveries || 0), 0);
	if (scenario.laeTreatment === 'excluded_from_layer' && totalLaeObserved > 0) {
		dataFlags.push({
			code: 'LAE_EXCLUDED_FROM_LAYER',
			severity: 'Info',
			message: `Excluded $${round2(totalLaeObserved).toLocaleString()} of allocated loss adjustment expenses (LAE) from layer loss slicing per scenario settings.`
		});
	}
	if (totalRecoveriesObserved > 0) {
		dataFlags.push({
			code: 'RECOVERIES_NETTED_IN_LOSS',
			severity: 'Info',
			message: `Reported incurred losses reflect $${round2(totalRecoveriesObserved).toLocaleString()} in subrogation/salvage recoveries.`
		});
	}

	const totalIncurredAll = eligibleClaims.reduce((s, c) => s + Math.max(0, c.incurredLoss || 0), 0);
	const totalReserveAll = eligibleClaims.reduce((s, c) => s + Math.max(0, c.outstandingReserve || 0), 0);
	const openReserveRatioPct = totalIncurredAll > 0 ? round2((totalReserveAll / totalIncurredAll) * 100) : 0;

	if (eligibleClaims.length === 0) {
		dataFlags.push({
			code: 'NO_ELIGIBLE_CLAIMS',
			severity: 'Blocking',
			message: `No eligible historical claims found for ${targetLob}. Cannot compute retrospective retention metrics.`
		});
	} else {
		if (eligibleClaims.length < 25) {
			dataFlags.push({
				code: 'LOW_STATISTICAL_CREDIBILITY',
				severity: 'Warning',
				message: `Only ${eligibleClaims.length} eligible claim(s) available for ${targetLob}. Retrospective averages are statistically volatile and require actuarial credibility weighting.`
			});
		}
		if (openReserveRatioPct > 25) {
			dataFlags.push({
				code: 'HIGH_OPEN_RESERVE_IMMATURITY',
				severity: 'Warning',
				message: `${openReserveRatioPct}% of historical incurred losses remain in open case reserves without loss development (LDF) or IBNR adjustments.`
			});
		}
		if (scenario.lossBasisDeclared === 'policy_limited') {
			dataFlags.push({
				code: 'POTENTIAL_RIGHT_CENSORING',
				severity: 'Warning',
				message:
					'Historical claims are declared as policy-limited. Losses exceeding historical policy limits are right-censored and not fabricated by this engine.'
			});
		}
	}

	// Build evaluated loss units (per-claim or per-occurrence) grouped by policy year
	const effectiveClaimLoss = (c: RetentionClaimInput): number => {
		const base = Math.max(0, c.incurredLoss || 0);
		if (scenario.laeTreatment === 'excluded_from_layer') {
			return Math.max(0, base - Math.max(0, c.lae || 0));
		}
		return base;
	};

	const unitsByYear = new Map<number, number[]>();
	if (scenario.basis === 'per_occurrence') {
		const occMap = new Map<string, { year: number; loss: number }>();
		eligibleClaims.forEach((c, idx) => {
			const occKey = c.occurrenceId
				? `${c.effectiveYear}|${c.canonicalLob}|occ:${c.occurrenceId}`
				: c.lossDate
					? `${c.effectiveYear}|${c.canonicalLob}|${c.lossDate.slice(0, 10)}`
					: `${c.effectiveYear}|${c.canonicalLob}|claim-${c.claimNumber || idx}`;
			const cur = occMap.get(occKey) || { year: c.effectiveYear, loss: 0 };
			cur.loss += effectiveClaimLoss(c);
			occMap.set(occKey, cur);
		});
		for (const occ of occMap.values()) {
			const arr = unitsByYear.get(occ.year) || [];
			arr.push(occ.loss);
			unitsByYear.set(occ.year, arr);
		}
	} else {
		for (const c of eligibleClaims) {
			const arr = unitsByYear.get(c.effectiveYear) || [];
			arr.push(effectiveClaimLoss(c));
			unitsByYear.set(c.effectiveYear, arr);
		}
	}

	const sortedYears = Array.from(unitsByYear.keys()).sort((a, b) => a - b);
	if (sortedYears.length > 0 && sortedYears.length < 5) {
		dataFlags.push({
			code: 'LIMITED_HISTORICAL_SPAN',
			severity: 'Warning',
			message: `Only ${sortedYears.length} policy year(s) of claims data available; at least 5–7 years are typically needed for captive retention evaluation.`
		});
	}

	const existingDed = Math.max(0, scenario.existingDeductible || 0);
	const proposedDed = Math.max(0, scenario.proposedDeductible || 0);
	const effectiveAttachment = Math.max(proposedDed, Math.max(0, scenario.attachmentPoint || 0));
	const layerLimit =
		scenario.layerLimit !== null && scenario.layerLimit !== undefined && scenario.layerLimit >= 0
			? scenario.layerLimit
			: null;
	const aggLimit =
		scenario.aggregateRetentionLimit !== null &&
		scenario.aggregateRetentionLimit !== undefined &&
		scenario.aggregateRetentionLimit >= 0
			? scenario.aggregateRetentionLimit
			: null;

	const byPolicyYear: PolicyYearRetentionBreakdown[] = [];
	let evaluatedUnitCount = 0;

	for (const yr of sortedYears) {
		const losses = unitsByYear.get(yr) || [];
		evaluatedUnitCount += losses.length;
		let yrIncurred = 0;
		let yrBaselineDed = 0;
		let yrClientDed = 0;
		let yrLayerGross = 0;
		let yrExcess = 0;
		let yrLargest = 0;

		for (const L of losses) {
			yrIncurred += L;
			if (L > yrLargest) yrLargest = L;
			yrBaselineDed += Math.min(L, existingDed);
			yrClientDed += Math.min(L, proposedDed);

			// Gap between proposedDed and effectiveAttachment (if attachment > proposedDed, traditional/buffer covers gap)
			const aboveAttach = Math.max(0, L - effectiveAttachment);
			const inLayer = layerLimit !== null ? Math.min(aboveAttach, layerLimit) : aboveAttach;
			const aboveLayer = layerLimit !== null ? Math.max(0, aboveAttach - layerLimit) : 0;
			const gapBetweenDedAndAttach = Math.max(0, Math.min(L, effectiveAttachment) - proposedDed);

			yrLayerGross += inLayer;
			yrExcess += aboveLayer + gapBetweenDedAndAttach;
		}

		const yrLayerAfterAgg = aggLimit !== null ? Math.min(yrLayerGross, aggLimit) : yrLayerGross;
		const yrAggRecovery = Math.max(0, yrLayerGross - yrLayerAfterAgg);
		const yrTotalRetained = yrClientDed + yrLayerAfterAgg;
		const yrTotalTransferred = yrExcess + yrAggRecovery;

		byPolicyYear.push({
			policyYear: yr,
			unitCount: losses.length,
			totalHistoricalIncurred: round2(yrIncurred),
			baselineExistingDeductibleRetained: round2(yrBaselineDed),
			clientProposedDeductibleRetained: round2(yrClientDed),
			layerGrossLossBeforeAggCap: round2(yrLayerGross),
			layerRetainedAfterAggCap: round2(yrLayerAfterAgg),
			aggregateStopLossRecovery: round2(yrAggRecovery),
			totalRetainedByClientAndLayer: round2(yrTotalRetained),
			excessTransferredAboveLayer: round2(yrExcess),
			totalTransferred: round2(yrTotalTransferred),
			aggregateCapBreached: yrAggRecovery > 0.01,
			largestUnitLoss: round2(yrLargest)
		});
	}

	const totIncurred = round2(byPolicyYear.reduce((s, y) => s + y.totalHistoricalIncurred, 0));
	const totBaseline = round2(byPolicyYear.reduce((s, y) => s + y.baselineExistingDeductibleRetained, 0));
	const totClientDed = round2(byPolicyYear.reduce((s, y) => s + y.clientProposedDeductibleRetained, 0));
	const totLayerRetained = round2(byPolicyYear.reduce((s, y) => s + y.layerRetainedAfterAggCap, 0));
	const totAggRecov = round2(byPolicyYear.reduce((s, y) => s + y.aggregateStopLossRecovery, 0));
	const totRetained = round2(byPolicyYear.reduce((s, y) => s + y.totalRetainedByClientAndLayer, 0));
	const totTransferred = round2(byPolicyYear.reduce((s, y) => s + y.totalTransferred, 0));
	const annualRetainedVals = byPolicyYear.map((y) => y.totalRetainedByClientAndLayer);

	const hasBlocking = dataFlags.some((f) => f.severity === 'Blocking');
	const hasWarning = dataFlags.some((f) => f.severity === 'Warning');
	const dataSuitabilityStatus: DataSuitabilityStatus = hasBlocking
		? 'UNSUITABLE_INSUFFICIENT_DATA'
		: hasWarning
			? 'QUALIFIED_CENSORED_OR_IMMATURE'
			: 'SUITABLE_FOR_RETROSPECTIVE_ONLY';

	return {
		engineVersion: RETENTION_ENGINE_VERSION,
		analysisBasis: 'RETROSPECTIVE_HISTORICAL_ONLY',
		disclaimer: RETROSPECTIVE_DISCLAIMER,
		scenario,
		canonicalLineOfBusiness: targetLob,
		dataSuitabilityStatus,
		dataFlags,
		eligibleClaimCount: eligibleClaims.length,
		excludedDuplicateCount,
		excludedByRestrictionCount,
		evaluatedUnitCount,
		yearsEvaluated: byPolicyYear.length,
		openReserveRatioPct,
		totals: {
			totalHistoricalIncurred: totIncurred,
			baselineExistingDeductibleRetained: totBaseline,
			clientProposedDeductibleRetained: totClientDed,
			layerRetainedAfterAggCap: totLayerRetained,
			aggregateStopLossRecovery: totAggRecov,
			totalRetainedByClientAndLayer: totRetained,
			totalTransferred: totTransferred,
			incrementalRetentionVsExisting: round2(totRetained - totBaseline),
			retainedSharePct: totIncurred > 0 ? round2((totRetained / totIncurred) * 100) : 0,
			transferredSharePct: totIncurred > 0 ? round2((totTransferred / totIncurred) * 100) : 0,
			averageAnnualTotalRetained:
				byPolicyYear.length > 0 ? round2(totRetained / byPolicyYear.length) : 0,
			maxSingleYearTotalRetained:
				annualRetainedVals.length > 0 ? round2(Math.max(...annualRetainedVals)) : 0,
			minSingleYearTotalRetained:
				annualRetainedVals.length > 0 ? round2(Math.min(...annualRetainedVals)) : 0,
			yearsBreachingAggregateCap: byPolicyYear.filter((y) => y.aggregateCapBreached).length
		},
		byPolicyYear
	};
}

/**
 * Evaluates and compares multiple retention structures side by side for the same coverage line
 * or portfolio (callable by the Captive Structuring Agent or the interactive workspace).
 */
export function compareRetentionScenarios(
	allClaims: RetentionClaimInput[],
	scenarios: RetentionScenarioParams[]
): RetentionComparisonSummary {
	const results = scenarios.map((sc) => evaluateRetentionScenario(allClaims, sc));
	const primaryLob =
		results.length > 0 ? results[0].canonicalLineOfBusiness : 'ALL';
	return {
		engineVersion: RETENTION_ENGINE_VERSION,
		analysisBasis: 'RETROSPECTIVE_HISTORICAL_ONLY',
		disclaimer: RETROSPECTIVE_DISCLAIMER,
		lineOfBusiness: primaryLob,
		scenarios: results
	};
}

export interface ProspectiveRetentionParams {
	modelType: 'compound_poisson_lognormal' | 'binomial_fixed';
	expectedClaimCount?: number;
	frequencyFamily?: 'poisson' | 'negative_binomial';
	frequencyVarianceToMean?: number;
	severityMean?: number;
	severityCv?: number;
	severityFamily?: 'lognormal' | 'gamma';
	exposureTrialsN?: number;
	eventProbabilityP?: number;
	payoutPerEvent?: number;
	proposedDeductible?: number;
	attachmentPoint?: number;
	layerLimit?: number | null;
	aggregateRetentionLimit?: number | null;
	nSimulations?: number;
	randomSeed?: number;
	datasetVersion?: string;
}

/**
 * Evaluates a prospective retention structure via the deterministic Python Actuarial Service
 * (retention slicing + adverse loss stress scenarios + one-way sensitivity analysis).
 * Never assumes theoretical transferred losses represent actual reinsurance availability.
 */
export async function evaluateProspectiveRetentionScenario(options: {
	params: ProspectiveRetentionParams;
	serviceUrl?: string;
	serviceToken?: string;
	db?: Database | null;
	engagementId?: string;
	studyRunId?: string | null;
}): Promise<{
	analysisBasis: 'PROSPECTIVE_MODELLED_DISTRIBUTION';
	marketAvailabilityDisclaimer: string;
	retentionLayer: ActuarialToolResponse;
	adverseScenarios: ActuarialToolResponse;
	sensitivity: ActuarialToolResponse;
}> {
	const pyParams: Record<string, unknown> = {
		model_type: options.params.modelType,
		expected_claim_count: options.params.expectedClaimCount ?? 10,
		frequency_family: options.params.frequencyFamily ?? 'poisson',
		frequency_variance_to_mean: options.params.frequencyVarianceToMean ?? 1.0,
		severity_mean: options.params.severityMean ?? 10000,
		severity_cv: options.params.severityCv ?? 1.5,
		severity_family: options.params.severityFamily ?? 'lognormal',
		exposure_trials_n: options.params.exposureTrialsN ?? 100,
		event_probability_p: options.params.eventProbabilityP ?? 0.01,
		payout_per_event: options.params.payoutPerEvent ?? 50000,
		proposed_deductible: options.params.proposedDeductible ?? 0,
		attachment_point: options.params.attachmentPoint ?? 0,
		layer_limit: options.params.layerLimit ?? null,
		aggregate_retention_limit: options.params.aggregateRetentionLimit ?? null,
		n_simulations: options.params.nSimulations ?? 10000,
		random_seed: options.params.randomSeed ?? 20261214,
		dataset_version: options.params.datasetVersion ?? 'v1'
	};

	const [retentionLayer, adverseScenarios, sensitivity] = await Promise.all([
		invokeActuarialTool({
			toolName: 'retention_layer_calculation',
			parameters: pyParams,
			serviceUrl: options.serviceUrl,
			serviceToken: options.serviceToken,
			db: options.db,
			engagementId: options.engagementId,
			studyRunId: options.studyRunId
		}),
		invokeActuarialTool({
			toolName: 'adverse_loss_scenarios',
			parameters: pyParams,
			serviceUrl: options.serviceUrl,
			serviceToken: options.serviceToken,
			db: options.db,
			engagementId: options.engagementId,
			studyRunId: options.studyRunId
		}),
		invokeActuarialTool({
			toolName: 'sensitivity_analysis',
			parameters: {
				...pyParams,
				target_parameter:
					options.params.modelType === 'binomial_fixed'
						? 'event_probability_p'
						: 'expected_claim_count',
				multipliers: [0.75, 1.0, 1.25, 1.5]
			},
			serviceUrl: options.serviceUrl,
			serviceToken: options.serviceToken,
			db: options.db,
			engagementId: options.engagementId,
			studyRunId: options.studyRunId
		})
	]);

	return {
		analysisBasis: 'PROSPECTIVE_MODELLED_DISTRIBUTION',
		marketAvailabilityDisclaimer:
			'Theoretical transferred losses reflect mathematical slicing above modelled retention layers only and do NOT represent binding reinsurance availability, market pricing, or fronting terms.',
		retentionLayer,
		adverseScenarios,
		sensitivity
	};
}
