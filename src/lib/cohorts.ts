import { parsePremiumBandToAmount } from '$lib/readiness/scoring';

export const INDUSTRY_SLUGS = [
	'contractors',
	'transportation',
	'healthcare',
	'it-msp',
	'hospitality',
	'real-estate',
	'other'
] as const;
export type IndustrySlug = (typeof INDUSTRY_SLUGS)[number];

export const JURISDICTIONS = ['BC', 'AB', 'ON', 'VT', 'UT', 'DE', 'OTHER'] as const;
export type JurisdictionCode = (typeof JURISDICTIONS)[number];

const INDUSTRY_LABELS: Record<IndustrySlug, string> = {
	contractors: 'Contractors',
	transportation: 'Transportation',
	healthcare: 'Healthcare',
	'it-msp': 'IT & MSPs',
	hospitality: 'Hospitality',
	'real-estate': 'Real Estate & Property',
	other: 'Commercial'
};

export function normalizeIndustrySlug(raw?: string | null): IndustrySlug {
	if (!raw) return 'other';
	const v = raw.toLowerCase().trim();
	if (v.includes('contractor') || v.includes('construct') || v.includes('trade')) return 'contractors';
	if (v.includes('transport') || v.includes('truck') || v.includes('freight') || v.includes('fleet') || v.includes('logistics')) {
		return 'transportation';
	}
	if (v.includes('health') || v.includes('dental') || v.includes('medical') || v.includes('clinic')) {
		return 'healthcare';
	}
	if (v.includes('it-msp') || v.includes('it-services') || v === 'it' || v.includes('msp') || v.includes('cloud') || v.includes('tech')) {
		return 'it-msp';
	}
	if (v.includes('hospitality') || v.includes('hotel') || v.includes('restaurant') || v.includes('inn')) {
		return 'hospitality';
	}
	if (v.includes('real-estate') || v.includes('property') || v.includes('realty')) {
		return 'real-estate';
	}
	return 'other';
}

export function normalizeJurisdiction(raw?: string | null): JurisdictionCode {
	if (!raw) return 'OTHER';
	const v = raw.toUpperCase().trim();
	if (v === 'BC' || v.includes('BRITISH COLUMBIA')) return 'BC';
	if (v === 'AB' || v.includes('ALBERTA')) return 'AB';
	if (v === 'ON' || v.includes('ONTARIO')) return 'ON';
	if (v === 'VT' || v.includes('VERMONT')) return 'VT';
	if (v === 'UT' || v.includes('UTAH')) return 'UT';
	if (v === 'DE' || v.includes('DELAWARE')) return 'DE';
	return 'OTHER';
}

export function buildCohortKey(industrySlug?: string | null, jurisdiction?: string | null): string {
	return `${normalizeIndustrySlug(industrySlug)}:${normalizeJurisdiction(jurisdiction)}`;
}

export function formatCohortLabel(industrySlug: string, jurisdiction: string): string {
	const normInd = normalizeIndustrySlug(industrySlug);
	const normJur = normalizeJurisdiction(jurisdiction);
	const indLabel = INDUSTRY_LABELS[normInd] || 'Commercial';
	return normJur === 'OTHER' ? `${indLabel} (North America)` : `${normJur} ${indLabel}`;
}

export interface CohortLeadInput {
	id: string;
	leadType: string;
	associationName?: string | null;
	industry?: string | null;
	industrySlug?: string | null;
	region?: string | null;
	jurisdiction?: string | null;
	cohortKey?: string | null;
	annualPremiumSize?: string | null;
	extractedAnnualPremium?: number | null;
	calculatedLossRatio?: number | null;
	lossHistory?: string | null;
	daysUntilRenewal?: number | null;
	daysToRenewal?: number | null;
	brokerageOpportunity?: boolean | null;
	status?: string | null;
}

export interface CohortRadarItem {
	cohortKey: string;
	industrySlug: IndustrySlug;
	jurisdiction: JurisdictionCode;
	label: string;
	memberCount: number;
	targetMembers: number;
	aggregateAnnualPremium: number;
	targetPool: number;
	blendedLossRatio: number; // 0-1 decimal
	urgentRenewalCount: number;
	leadIds: string[];
	isLaunched: boolean;
}

function estimateLeadLossRatio(lead: CohortLeadInput): number {
	if (typeof lead.calculatedLossRatio === 'number' && !Number.isNaN(lead.calculatedLossRatio)) {
		return Math.max(0, lead.calculatedLossRatio);
	}
	if (lead.lossHistory === 'Good') return 0.3;
	if (lead.lossHistory === 'High') return 0.68;
	return 0.45;
}

function estimateLeadPremium(lead: CohortLeadInput): number {
	if (typeof lead.extractedAnnualPremium === 'number' && lead.extractedAnnualPremium > 0) {
		return lead.extractedAnnualPremium;
	}
	if (lead.annualPremiumSize) {
		return parsePremiumBandToAmount(lead.annualPremiumSize);
	}
	return 250000;
}

export function buildCohortRadars(
	allLeads: CohortLeadInput[],
	launchedAssociationSlugs: Set<string> = new Set(),
	targetMembers = 12,
	targetPool = 2500000
): CohortRadarItem[] {
	const groups = new Map<
		string,
		{
			industrySlug: IndustrySlug;
			jurisdiction: JurisdictionCode;
			leads: CohortLeadInput[];
		}
	>();

	for (const lead of allLeads) {
		if (lead.leadType !== 'business') continue;
		if (lead.status === 'CohortLaunched') continue;

		const industrySlug = normalizeIndustrySlug(lead.industrySlug || lead.industry);
		const jurisdiction = normalizeJurisdiction(lead.jurisdiction || lead.region);
		const cohortKey = lead.cohortKey || `${industrySlug}:${jurisdiction}`;

		const existing = groups.get(cohortKey);
		if (existing) {
			existing.leads.push(lead);
		} else {
			groups.set(cohortKey, {
				industrySlug,
				jurisdiction,
				leads: [lead]
			});
		}
	}

	const cohorts: CohortRadarItem[] = [];

	for (const [cohortKey, group] of groups.entries()) {
		let totalPremium = 0;
		let weightedLossNumerator = 0;
		let urgentRenewalCount = 0;
		const leadIds: string[] = [];

		for (const lead of group.leads) {
			const prem = estimateLeadPremium(lead);
			const lr = estimateLeadLossRatio(lead);
			totalPremium += prem;
			weightedLossNumerator += prem * lr;
			leadIds.push(lead.id);

			const days = lead.daysUntilRenewal ?? lead.daysToRenewal ?? null;
			if (lead.brokerageOpportunity || (typeof days === 'number' && days >= 0 && days <= 90)) {
				urgentRenewalCount += 1;
			}
		}

		const blendedLossRatio = totalPremium > 0 ? weightedLossNumerator / totalPremium : 0.45;
		const assocSlug = `${group.industrySlug}-${group.jurisdiction.toLowerCase()}`;

		cohorts.push({
			cohortKey,
			industrySlug: group.industrySlug,
			jurisdiction: group.jurisdiction,
			label: formatCohortLabel(group.industrySlug, group.jurisdiction),
			memberCount: group.leads.length,
			targetMembers,
			aggregateAnnualPremium: Math.round(totalPremium),
			targetPool,
			blendedLossRatio: Number(blendedLossRatio.toFixed(4)),
			urgentRenewalCount,
			leadIds,
			isLaunched: launchedAssociationSlugs.has(assocSlug) || launchedAssociationSlugs.has(cohortKey)
		});
	}

	return cohorts.sort((a, b) => {
		if (b.memberCount !== a.memberCount) return b.memberCount - a.memberCount;
		return b.aggregateAnnualPremium - a.aggregateAnnualPremium;
	});
}
