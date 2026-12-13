export const CLAIMS_ENGINE_VERSION = 'deterministic-claims-v1';

export interface NormalizedClaimInput {
	claimNumber?: string | null;
	policyYear?: number | null;
	lossDate?: string | null;
	reportDate?: string | null;
	lineOfBusiness: string;
	claimStatus: 'Open' | 'Closed' | 'Reopened' | 'Unknown';
	paidLoss: number;
	outstandingReserve: number;
	lae: number;
	incurredLoss: number;
	recoveries: number;
	deductibleAmount?: number | null;
	exposureBasis?: string | null;
	description?: string | null;
	sourcePageRef?: string | null;
}

export interface PolicyYearSummary {
	policyYear: number;
	claimCount: number;
	openCount: number;
	totalPaid: number;
	totalReserve: number;
	totalLae: number;
	totalIncurred: number;
	largestClaim: number;
}

export interface LineOfBusinessSummary {
	lineOfBusiness: string;
	claimCount: number;
	totalIncurred: number;
	averageSeverity: number;
	largestClaim: number;
	openReserveSharePct: number;
}

export interface DeterministicClaimsAnalytics {
	engineVersion: string;
	totalClaims: number;
	openClaims: number;
	closedClaims: number;
	totalPaid: number;
	totalReserve: number;
	totalLae: number;
	totalIncurred: number;
	totalRecoveries: number;
	averageSeverity: number;
	medianSeverity: number;
	largestClaim: number;
	largeLossThreshold: number;
	largeLossCount: number;
	largeLossTotal: number;
	top3ConcentrationPct: number;
	openReserveRatioPct: number;
	yearsAnalyzed: number;
	historicalLossRatio: number | null;
	credibilityLevel: 'Low' | 'Moderate' | 'High';
	dataQualityWarnings: string[];
	byPolicyYear: PolicyYearSummary[];
	byLineOfBusiness: LineOfBusinessSummary[];
}

function round2(val: number): number {
	return Number(val.toFixed(2));
}

function parseCurrency(raw?: string | null): number {
	if (!raw) return 0;
	const cleaned = raw.replace(/[$,\s]/g, '').replace(/^\((.*)\)$/, '-$1');
	const num = Number.parseFloat(cleaned);
	return Number.isFinite(num) ? num : 0;
}

function extractYearFromDate(dateStr?: string | null): number | null {
	if (!dateStr) return null;
	const match = dateStr.match(/\b(19\d{2}|20\d{2})\b/);
	return match ? Number.parseInt(match[1], 10) : null;
}

function normalizeStatus(raw?: string | null): 'Open' | 'Closed' | 'Reopened' | 'Unknown' {
	const v = (raw || '').trim().toLowerCase();
	if (v.includes('reopen')) return 'Reopened';
	if (v.startsWith('o') || v.includes('open') || v.includes('pending')) return 'Open';
	if (v.startsWith('c') || v.includes('clos') || v.includes('settled')) return 'Closed';
	return 'Unknown';
}

function splitCsvLine(line: string): string[] {
	const cols: string[] = [];
	let current = '';
	let inQuotes = false;
	for (let i = 0; i < line.length; i++) {
		const ch = line[i];
		if (ch === '"') {
			inQuotes = !inQuotes;
		} else if (ch === ',' && !inQuotes) {
			cols.push(current.trim());
			current = '';
		} else {
			current += ch;
		}
	}
	cols.push(current.trim());
	return cols;
}

/**
 * Deterministic CSV loss-run parser. Never invents claims or missing values.
 */
export function parseLossRunCsv(csvText: string): NormalizedClaimInput[] {
	const lines = csvText
		.split(/\r?\n/)
		.map((l) => l.trim())
		.filter(Boolean);
	if (lines.length < 2) return [];

	const headers = splitCsvLine(lines[0]).map((h) => h.toLowerCase());
	const findCol = (patterns: string[]) =>
		headers.findIndex((h) => patterns.some((p) => h.includes(p)));

	const idxClaimNum = findCol(['claim #', 'claim_no', 'claim number', 'claim_id', 'claim id', 'claimno']);
	const idxPolicyYear = findCol(['policy year', 'policy_year', 'year', 'py']);
	const idxLossDate = findCol(['loss date', 'loss_date', 'date of loss', 'dol', 'occurrence']);
	const idxReportDate = findCol(['report date', 'report_date', 'reported']);
	const idxLine = findCol(['line', 'coverage', 'lob', 'type']);
	const idxStatus = findCol(['status', 'state']);
	const idxPaid = findCol(['paid', 'indemnity paid']);
	const idxReserve = findCol(['reserve', 'outstanding', 'os']);
	const idxLae = findCol(['lae', 'expense', 'alae', 'legal']);
	const idxIncurred = findCol(['incurred', 'total loss', 'total']);
	const idxRecovery = findCol(['recover', 'subrog', 'salvage']);
	const idxDeductible = findCol(['deductible', 'sir', 'retention']);
	const idxDesc = findCol(['desc', 'cause', 'nature', 'notes']);

	const results: NormalizedClaimInput[] = [];

	for (let rowIdx = 1; rowIdx < lines.length; rowIdx++) {
		const cols = splitCsvLine(lines[rowIdx]);
		if (cols.every((c) => c === '')) continue;

		const lossDate = idxLossDate >= 0 ? cols[idxLossDate] || null : null;
		const reportDate = idxReportDate >= 0 ? cols[idxReportDate] || null : null;
		const explicitYear = idxPolicyYear >= 0 ? Number.parseInt(cols[idxPolicyYear], 10) : NaN;
		const policyYear = Number.isFinite(explicitYear) && explicitYear >= 1990 && explicitYear <= 2035
			? explicitYear
			: extractYearFromDate(lossDate);

		const paidLoss = Math.max(0, idxPaid >= 0 ? parseCurrency(cols[idxPaid]) : 0);
		const outstandingReserve = Math.max(0, idxReserve >= 0 ? parseCurrency(cols[idxReserve]) : 0);
		const lae = Math.max(0, idxLae >= 0 ? parseCurrency(cols[idxLae]) : 0);
		const recoveries = Math.max(0, idxRecovery >= 0 ? parseCurrency(cols[idxRecovery]) : 0);
		const rawIncurred = idxIncurred >= 0 ? parseCurrency(cols[idxIncurred]) : 0;
		const incurredLoss = rawIncurred > 0
			? rawIncurred
			: Math.max(0, paidLoss + outstandingReserve + lae - recoveries);

		// Skip summary/total rows commonly placed at bottom of carrier spreadsheets
		const joinedLower = cols.join(' ').toLowerCase();
		if (joinedLower.startsWith('total') || joinedLower.includes('grand total')) {
			continue;
		}

		results.push({
			claimNumber: idxClaimNum >= 0 ? cols[idxClaimNum] || null : null,
			policyYear,
			lossDate,
			reportDate,
			lineOfBusiness: (idxLine >= 0 && cols[idxLine]) || 'Commercial Lines',
			claimStatus: normalizeStatus(idxStatus >= 0 ? cols[idxStatus] : null),
			paidLoss: round2(paidLoss),
			outstandingReserve: round2(outstandingReserve),
			lae: round2(lae),
			incurredLoss: round2(incurredLoss),
			recoveries: round2(recoveries),
			deductibleAmount: idxDeductible >= 0 && cols[idxDeductible] ? parseCurrency(cols[idxDeductible]) : null,
			description: idxDesc >= 0 ? cols[idxDesc] || null : null,
			sourcePageRef: `CSV Row ${rowIdx + 1}`
		});
	}

	return results;
}

/**
 * Pure deterministic actuarial claims summary calculator.
 * Never fabricates missing claims, premiums, or exposures.
 */
export function computeDeterministicClaimsAnalytics(
	claimsList: NormalizedClaimInput[],
	options: {
		annualPremium?: number | null;
		largeLossThreshold?: number;
	} = {}
): DeterministicClaimsAnalytics {
	const largeLossThreshold = options.largeLossThreshold ?? 100_000;
	const totalClaims = claimsList.length;

	if (totalClaims === 0) {
		return {
			engineVersion: CLAIMS_ENGINE_VERSION,
			totalClaims: 0,
			openClaims: 0,
			closedClaims: 0,
			totalPaid: 0,
			totalReserve: 0,
			totalLae: 0,
			totalIncurred: 0,
			totalRecoveries: 0,
			averageSeverity: 0,
			medianSeverity: 0,
			largestClaim: 0,
			largeLossThreshold,
			largeLossCount: 0,
			largeLossTotal: 0,
			top3ConcentrationPct: 0,
			openReserveRatioPct: 0,
			yearsAnalyzed: 0,
			historicalLossRatio: null,
			credibilityLevel: 'Low',
			dataQualityWarnings: ['No claim-level records available. Upload 3–5 years of carrier loss runs.'],
			byPolicyYear: [],
			byLineOfBusiness: []
		};
	}

	let openClaims = 0;
	let closedClaims = 0;
	let totalPaid = 0;
	let totalReserve = 0;
	let totalLae = 0;
	let totalIncurred = 0;
	let totalRecoveries = 0;
	let largeLossCount = 0;
	let largeLossTotal = 0;
	let missingDateCount = 0;

	const incurredValues: number[] = [];
	const yearMap = new Map<number, PolicyYearSummary>();
	const lobMap = new Map<
		string,
		{ claimCount: number; totalIncurred: number; totalReserve: number; largestClaim: number }
	>();

	for (const c of claimsList) {
		const inc = Math.max(0, Number(c.incurredLoss) || 0);
		const paid = Math.max(0, Number(c.paidLoss) || 0);
		const res = Math.max(0, Number(c.outstandingReserve) || 0);
		const lae = Math.max(0, Number(c.lae) || 0);
		const rec = Math.max(0, Number(c.recoveries) || 0);

		if (c.claimStatus === 'Open' || c.claimStatus === 'Reopened') openClaims += 1;
		if (c.claimStatus === 'Closed') closedClaims += 1;
		if (!c.lossDate && !c.policyYear) missingDateCount += 1;

		totalPaid += paid;
		totalReserve += res;
		totalLae += lae;
		totalIncurred += inc;
		totalRecoveries += rec;
		incurredValues.push(inc);

		if (inc >= largeLossThreshold) {
			largeLossCount += 1;
			largeLossTotal += inc;
		}

		const yr = c.policyYear ?? extractYearFromDate(c.lossDate);
		if (yr) {
			const existing = yearMap.get(yr) || {
				policyYear: yr,
				claimCount: 0,
				openCount: 0,
				totalPaid: 0,
				totalReserve: 0,
				totalLae: 0,
				totalIncurred: 0,
				largestClaim: 0
			};
			existing.claimCount += 1;
			if (c.claimStatus === 'Open' || c.claimStatus === 'Reopened') existing.openCount += 1;
			existing.totalPaid = round2(existing.totalPaid + paid);
			existing.totalReserve = round2(existing.totalReserve + res);
			existing.totalLae = round2(existing.totalLae + lae);
			existing.totalIncurred = round2(existing.totalIncurred + inc);
			existing.largestClaim = round2(Math.max(existing.largestClaim, inc));
			yearMap.set(yr, existing);
		}

		const lob = (c.lineOfBusiness || 'Unknown').trim();
		const existingLob = lobMap.get(lob) || {
			claimCount: 0,
			totalIncurred: 0,
			totalReserve: 0,
			largestClaim: 0
		};
		existingLob.claimCount += 1;
		existingLob.totalIncurred = round2(existingLob.totalIncurred + inc);
		existingLob.totalReserve = round2(existingLob.totalReserve + res);
		existingLob.largestClaim = round2(Math.max(existingLob.largestClaim, inc));
		lobMap.set(lob, existingLob);
	}

	const sortedDesc = [...incurredValues].sort((a, b) => b - a);
	const sortedAsc = [...sortedDesc].reverse();
	const mid = Math.floor(sortedAsc.length / 2);
	const medianSeverity =
		sortedAsc.length % 2 === 0
			? round2((sortedAsc[mid - 1] + sortedAsc[mid]) / 2)
			: round2(sortedAsc[mid]);

	const largestClaim = round2(sortedDesc[0] || 0);
	const top3Sum = sortedDesc.slice(0, 3).reduce((acc, v) => acc + v, 0);
	const top3ConcentrationPct = totalIncurred > 0 ? round2((top3Sum / totalIncurred) * 100) : 0;
	const openReserveRatioPct = totalIncurred > 0 ? round2((totalReserve / totalIncurred) * 100) : 0;

	const byPolicyYear = Array.from(yearMap.values()).sort((a, b) => a.policyYear - b.policyYear);
	const yearsAnalyzed = byPolicyYear.length;

	const byLineOfBusiness: LineOfBusinessSummary[] = Array.from(lobMap.entries())
		.map(([lineOfBusiness, v]) => ({
			lineOfBusiness,
			claimCount: v.claimCount,
			totalIncurred: v.totalIncurred,
			averageSeverity: v.claimCount > 0 ? round2(v.totalIncurred / v.claimCount) : 0,
			largestClaim: v.largestClaim,
			openReserveSharePct: v.totalIncurred > 0 ? round2((v.totalReserve / v.totalIncurred) * 100) : 0
		}))
		.sort((a, b) => b.totalIncurred - a.totalIncurred);

	let historicalLossRatio: number | null = null;
	if (options.annualPremium && options.annualPremium > 0 && yearsAnalyzed > 0) {
		historicalLossRatio = Number((totalIncurred / (options.annualPremium * yearsAnalyzed)).toFixed(4));
	}

	const dataQualityWarnings: string[] = [];
	if (yearsAnalyzed < 3) {
		dataQualityWarnings.push(`Only ${yearsAnalyzed} policy year(s) observed; 5 years of valued loss runs are recommended for credibility.`);
	}
	if (totalClaims < 15) {
		dataQualityWarnings.push(`Low claim count (${totalClaims} claims); standalone experience has limited statistical credibility.`);
	}
	if (openReserveRatioPct > 40) {
		dataQualityWarnings.push(`High open-reserve share (${openReserveRatioPct}%); loss development (IBNR/case reserve adequacy) requires actuarial review.`);
	}
	if (missingDateCount > 0) {
		dataQualityWarnings.push(`${missingDateCount} claim(s) missing loss date or policy year.`);
	}
	if (!options.annualPremium || options.annualPremium <= 0) {
		dataQualityWarnings.push('Annual premium not yet linked; historical loss ratio cannot be computed deterministically.');
	}

	let credibilityLevel: 'Low' | 'Moderate' | 'High' = 'Low';
	if (yearsAnalyzed >= 5 && totalClaims >= 50) {
		credibilityLevel = 'High';
	} else if (yearsAnalyzed >= 3 && totalClaims >= 15) {
		credibilityLevel = 'Moderate';
	}

	return {
		engineVersion: CLAIMS_ENGINE_VERSION,
		totalClaims,
		openClaims,
		closedClaims,
		totalPaid: round2(totalPaid),
		totalReserve: round2(totalReserve),
		totalLae: round2(totalLae),
		totalIncurred: round2(totalIncurred),
		totalRecoveries: round2(totalRecoveries),
		averageSeverity: round2(totalIncurred / totalClaims),
		medianSeverity,
		largestClaim,
		largeLossThreshold,
		largeLossCount,
		largeLossTotal: round2(largeLossTotal),
		top3ConcentrationPct,
		openReserveRatioPct,
		yearsAnalyzed,
		historicalLossRatio,
		credibilityLevel,
		dataQualityWarnings,
		byPolicyYear,
		byLineOfBusiness
	};
}
