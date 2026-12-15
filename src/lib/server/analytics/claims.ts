export const CLAIMS_ENGINE_VERSION = 'deterministic-claims-v2';

export type CanonicalLineOfBusiness =
	| 'Commercial General Liability'
	| 'Commercial Automobile'
	| 'Contractors Equipment'
	| 'Commercial Property'
	| 'Excess Liability'
	| 'Cyber Liability'
	| 'Directors and Officers Liability'
	| 'Workers Compensation'
	| 'Professional Liability'
	| 'Environmental / Pollution Liability'
	| 'Unknown';

export type PremiumBasis = 'written' | 'earned' | 'estimated' | 'audited';

export interface HistoricalPremiumInput {
	policyYear: number;
	lineOfBusiness: string;
	amount: number;
	premiumBasis: PremiumBasis;
	currency?: string;
	sourceDocumentId?: string | null;
}

export interface NormalizedClaimInput {
	claimNumber?: string | null;
	carrierName?: string | null;
	policyNumber?: string | null;
	valuationDate?: string | null;
	policyYear?: number | null;
	lossDate?: string | null;
	reportDate?: string | null;
	lineOfBusiness: string;
	originalLineOfBusiness?: string | null;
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
	sourceExcerpt?: string | null;
}

export interface CsvParseDiagnostics {
	claims: NormalizedClaimInput[];
	columnMapping: Record<string, number>;
	missingColumns: string[];
	warnings: string[];
}

export interface DuplicateClaimRecord {
	claim: NormalizedClaimInput;
	duplicateOfClaimNumber: string | null;
	classification: 'confirmed_duplicate' | 'superseded_valuation' | 'ambiguous_duplicate';
	reason: string;
}

export interface ClaimDeduplicationResult {
	activeClaims: NormalizedClaimInput[];
	confirmedDuplicates: DuplicateClaimRecord[];
	supersededValuations: DuplicateClaimRecord[];
	ambiguousDuplicates: DuplicateClaimRecord[];
	warnings: string[];
}

export interface PolicyYearSummary {
	policyYear: number;
	claimCount: number;
	openCount: number;
	totalPaid: number;
	totalReserve: number;
	totalLae: number;
	totalRecoveries: number;
	totalIncurred: number;
	largestClaim: number;
	historicalPremium: number | null;
	premiumBasis: PremiumBasis | 'mixed' | 'unavailable';
	lossRatio: number | null;
}

export interface LineOfBusinessSummary {
	lineOfBusiness: string;
	claimCount: number;
	totalIncurred: number;
	totalPaid: number;
	totalReserve: number;
	totalLae: number;
	totalRecoveries: number;
	averageSeverity: number;
	largestClaim: number;
	openReserveSharePct: number;
	historicalPremium: number | null;
	lossRatio: number | null;
}

export type LossRatioBasis =
	| 'historical_earned_premium'
	| 'historical_written_or_estimated_premium'
	| 'partial_historical_premium'
	| 'estimated_from_current_annual_premium'
	| 'unavailable';

export interface DeterministicClaimsAnalytics {
	engineVersion: string;
	rawClaimCount: number;
	confirmedDuplicateCount: number;
	ambiguousDuplicateCount: number;
	supersededValuationCount: number;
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
	/** Complete historical loss ratio — ONLY populated when 100% of active (policyYear, LOB) pairs have matched historical premiums; null otherwise. */
	completeHistoricalLossRatio: number | null;
	/** Matched-period historical loss ratio — numerator and denominator restricted strictly to identical matched (policyYear, LOB) pairs. */
	matchedPeriodHistoricalLossRatio: number | null;
	/** Backward-compatible primary reported LR: equals completeHistoricalLossRatio when complete, else matchedPeriodHistoricalLossRatio (or estimate). */
	historicalLossRatio: number | null;
	historicalLossRatioExLae: number | null;
	historicalLossRatioGrossOfRecoveries: number | null;
	lossRatioBasis: LossRatioBasis;
	laeIncludedInLossRatio: boolean;
	recoveriesNettedInLossRatio: boolean;
	totalHistoricalPremiumMatched: number | null;
	totalMatchedIncurred: number | null;
	premiumCompletenessPct: number;
	claimsCompletenessIndicators: {
		yearsWithClaims: number;
		lobsWithClaims: number;
		claimsMissingLossDate: number;
		confirmedDuplicatesExcluded: number;
		ambiguousDuplicatesRetained: number;
	};
	excludedPeriodsAndLines: Array<{ policyYear: number; lineOfBusiness: string; reason: string }>;
	credibilityLevel: 'Low' | 'Moderate' | 'High';
	dataQualityWarnings: string[];
	unrecognizedLobLabels: string[];
	suspectedMisclassifications: string[];
	duplicateClaimRecords: DuplicateClaimRecord[];
	byPolicyYear: PolicyYearSummary[];
	byLineOfBusiness: LineOfBusinessSummary[];
}

function round2(val: number): number {
	return Number(val.toFixed(2));
}

function parseCurrency(raw?: string | null): number {
	if (!raw) return 0;
	const trimmed = raw.trim();
	// Guard against ISO dates accidentally parsed as currency (e.g. "2022-05-14")
	if (/^\d{4}[-/]\d{1,2}[-/]\d{1,2}$/.test(trimmed)) return 0;
	const cleaned = trimmed.replace(/[$,\s]/g, '').replace(/^\((.*)\)$/, '-$1');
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
	if (!v) return 'Unknown';
	if (v.includes('reopen')) return 'Reopened';
	if (v === 'o' || v.includes('open') || v.includes('pending')) return 'Open';
	if (v === 'c' || v.includes('clos') || v.includes('settled')) return 'Closed';
	return 'Unknown';
}

function normalizeHeader(raw: string): string {
	return raw
		.toLowerCase()
		.replace(/[\uFEFF]/g, '')
		.replace(/[_/\\-]+/g, ' ')
		.replace(/[^a-z0-9# ]+/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

function splitCsvLine(line: string): string[] {
	const cols: string[] = [];
	let current = '';
	let inQuotes = false;
	for (let i = 0; i < line.length; i++) {
		const ch = line[i];
		if (ch === '"') {
			if (inQuotes && line[i + 1] === '"') {
				current += '"';
				i++;
			} else {
				inQuotes = !inQuotes;
			}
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

const LOB_CANONICAL_RULES: Array<{
	canonical: CanonicalLineOfBusiness;
	exact: string[];
	patterns: RegExp[];
}> = [
	{
		canonical: 'Commercial General Liability',
		exact: [
			'commercial general liability',
			'general liability',
			'cgl',
			'gl',
			'gen liab',
			'cgl completed ops',
			'commercial general liability cgl'
		],
		patterns: [/\bgeneral\s+liab/i, /\bcgl\b/i, /\bcompleted\s+ops?\b/i, /\bpremises\s+operations\b/i]
	},
	{
		canonical: 'Commercial Automobile',
		exact: [
			'commercial automobile',
			'commercial auto',
			'commercial auto liability',
			'auto',
			'automobile',
			'auto fleet',
			'motor vehicle',
			'business auto',
			'fleet'
		],
		patterns: [/\bcommercial\s+auto/i, /\bauto(?:mobile)?\b/i, /\bmotor\s+vehicle\b/i, /\bfleet\b/i]
	},
	{
		canonical: 'Contractors Equipment',
		exact: [
			'contractors equipment',
			'contractor equipment',
			'equipment',
			'equip',
			'equipment floater',
			'inland marine',
			'inland marine equip',
			'inland marine equipment',
			'mobile equipment'
		],
		patterns: [/\bcontractors?\s+equip/i, /\binland\s+marine\b/i, /\bequipment\s+floater\b/i, /\bheavy\s+equip/i, /^equip\.?$/i]
	},
	{
		canonical: 'Commercial Property',
		exact: ['commercial property', 'property', 'building and contents', 'buildings'],
		patterns: [/\bcommercial\s+property\b/i, /^property$/i]
	},
	{
		canonical: 'Excess Liability',
		exact: ['excess liability', 'excess', 'umbrella', 'umbrella liability', 'excess umbrella'],
		patterns: [/\bexcess\b/i, /\bumbrella\b/i]
	},
	{
		canonical: 'Cyber Liability',
		exact: ['cyber liability', 'cyber', 'network security', 'privacy liability', 'cyber risk'],
		patterns: [/\bcyber\b/i, /\bnetwork\s+security\b/i]
	},
	{
		canonical: 'Directors and Officers Liability',
		exact: [
			'directors and officers liability',
			'directors officers liability',
			'directors and officers',
			'd o',
			'd&o',
			'do',
			'management liability'
		],
		patterns: [/\bdirectors?\s*(?:&|and)\s*officers?\b/i, /\bd\s*&\s*o\b/i, /\bd\s+o\b/i]
	},
	{
		canonical: 'Workers Compensation',
		exact: ['workers compensation', 'workers comp', 'wc', 'wcb'],
		patterns: [/\bworkers?\s*comp/i, /\bwc\b/i]
	},
	{
		canonical: 'Professional Liability',
		exact: ['professional liability', 'errors and omissions', 'e o', 'e&o'],
		patterns: [/\bprofessional\s+liab/i, /\berrors?\s*(?:&|and)\s*omissions?\b/i]
	},
	{
		canonical: 'Environmental / Pollution Liability',
		exact: ['pollution', 'environmental', 'contractors pollution liability'],
		patterns: [/\bpollution\b/i, /\benvironmental\b/i]
	}
];

/**
 * Normalizes raw line-of-business strings into canonical insurance classifications
 * while indicating whether the label was recognized.
 */
export function normalizeLineOfBusiness(raw?: string | null): {
	canonical: CanonicalLineOfBusiness;
	recognized: boolean;
	original: string;
} {
	const original = (raw || '').trim();
	if (!original) {
		return { canonical: 'Unknown', recognized: false, original: '' };
	}
	const norm = normalizeHeader(original);
	for (const rule of LOB_CANONICAL_RULES) {
		if (rule.exact.includes(norm)) {
			return { canonical: rule.canonical, recognized: true, original };
		}
	}
	for (const rule of LOB_CANONICAL_RULES) {
		if (rule.patterns.some((re) => re.test(original))) {
			return { canonical: rule.canonical, recognized: true, original };
		}
	}
	return { canonical: 'Unknown', recognized: false, original };
}

interface ColumnSpec {
	field: string;
	exactAliases: string[];
	tokenRegexes: RegExp[];
	excludeRegexes?: RegExp[];
}

const CSV_COLUMN_SPECS: ColumnSpec[] = [
	{
		field: 'claimNumber',
		exactAliases: ['claim #', 'claim no', 'claim number', 'claim id', 'claimno', 'claim num', 'file #', 'file number'],
		tokenRegexes: [/\bclaim\s*(?:#|no|num|number|id)\b/]
	},
	{
		field: 'policyYear',
		exactAliases: ['policy year', 'py', 'accident year', 'loss year', 'year'],
		tokenRegexes: [/\bpolicy\s*year\b/, /\baccident\s*year\b/, /^py$/]
	},
	{
		field: 'lossDate',
		exactAliases: ['loss date', 'date of loss', 'dol', 'occurrence date', 'accident date'],
		tokenRegexes: [/\bloss\s*date\b/, /\bdate\s*of\s*loss\b/, /\bdol\b/, /\boccurrence\s*date\b/]
	},
	{
		field: 'reportDate',
		exactAliases: ['report date', 'date reported', 'reported date', 'reported'],
		tokenRegexes: [/\breport(?:ed)?\s*date\b/, /\bdate\s*reported\b/]
	},
	{
		field: 'valuationDate',
		exactAliases: ['valuation date', 'valued as of', 'as of date', 'val date'],
		tokenRegexes: [/\bvaluation\s*date\b/, /\bval(?:ued)?\s*date\b/]
	},
	{
		field: 'carrierName',
		exactAliases: ['carrier', 'carrier name', 'insurer', 'insurance company'],
		tokenRegexes: [/\bcarrier\b/, /\binsurer\b/]
	},
	{
		field: 'policyNumber',
		exactAliases: ['policy #', 'policy no', 'policy number', 'policynum'],
		tokenRegexes: [/\bpolicy\s*(?:#|no|num|number)\b/]
	},
	{
		field: 'lineOfBusiness',
		exactAliases: ['line of business', 'line', 'lob', 'coverage', 'coverage line', 'coverage type', 'type'],
		tokenRegexes: [/\bline\s*of\s*business\b/, /\blob\b/, /\bcoverage\b/, /^line$/]
	},
	{
		field: 'status',
		exactAliases: ['status', 'claim status', 'state', 'open closed'],
		tokenRegexes: [/\bstatus\b/, /\bopen\s*closed\b/]
	},
	{
		field: 'paidLoss',
		exactAliases: ['paid', 'paid loss', 'loss paid', 'indemnity paid', 'total paid', 'paid indemnity'],
		tokenRegexes: [/\bpaid\b/],
		excludeRegexes: [/\bexpense\b/, /\blae\b/, /\balae\b/]
	},
	{
		field: 'outstandingReserve',
		exactAliases: [
			'outstanding reserve',
			'reserve',
			'reserves',
			'open reserve',
			'case reserve',
			'indemnity reserve',
			'outstanding',
			'os',
			'os reserve',
			'o s reserve',
			'o s'
		],
		tokenRegexes: [/\breserves?\b/, /\boutstanding\b/, /\bo\s*s\b/, /\bos\b/],
		excludeRegexes: [/\bdate\b/, /\bloss\s*date\b/, /\bexpense\b/, /\blae\b/, /\balae\b/]
	},
	{
		field: 'lae',
		exactAliases: ['lae', 'alae', 'expense', 'expenses', 'loss adjustment expense', 'legal expense', 'paid expense'],
		tokenRegexes: [/\ba?lae\b/, /\bexpenses?\b/, /\blegal\b/]
	},
	{
		field: 'recoveries',
		exactAliases: ['recoveries', 'recovery', 'subrogation', 'salvage', 'subro', 'subrogation salvage'],
		tokenRegexes: [/\brecover(?:y|ies)\b/, /\bsubrog/i, /\bsalvage\b/]
	},
	{
		field: 'incurredLoss',
		exactAliases: ['total incurred', 'incurred', 'incurred loss', 'net incurred', 'total loss', 'gross incurred', 'total'],
		tokenRegexes: [/\bincurred\b/, /\btotal\s*loss\b/, /^total$/]
	},
	{
		field: 'deductibleAmount',
		exactAliases: ['deductible', 'sir', 'retention', 'deductible amount'],
		tokenRegexes: [/\bdeductible\b/, /\bsir\b/, /\bretention\b/]
	},
	{
		field: 'description',
		exactAliases: ['description', 'loss description', 'cause', 'cause of loss', 'nature', 'notes', 'accident description'],
		tokenRegexes: [/\bdesc(?:ription)?\b/, /\bcause\b/, /\bnature\b/, /\bnotes?\b/]
	}
];

/**
 * Deterministic CSV loss-run parser with explicit normalized header aliases,
 * word-bounded fallback matching, and collision protection (never matches "os" inside "Loss Date").
 */
export function parseLossRunCsvWithDiagnostics(csvText: string): CsvParseDiagnostics {
	const lines = csvText
		.split(/\r?\n/)
		.map((l) => l.trim())
		.filter(Boolean);
	if (lines.length < 2) {
		return {
			claims: [],
			columnMapping: {},
			missingColumns: ['header_or_rows'],
			warnings: ['CSV file contains fewer than 2 non-empty lines.']
		};
	}

	const rawHeaders = splitCsvLine(lines[0]);
	const normHeaders = rawHeaders.map(normalizeHeader);
	const usedIndices = new Set<number>();
	const columnMapping: Record<string, number> = {};
	const warnings: string[] = [];

	// Pass 1: Exact normalized alias matching
	for (const spec of CSV_COLUMN_SPECS) {
		const idx = normHeaders.findIndex(
			(h, i) => !usedIndices.has(i) && spec.exactAliases.includes(h)
		);
		if (idx >= 0) {
			columnMapping[spec.field] = idx;
			usedIndices.add(idx);
		}
	}

	// Pass 2: Word-bounded regex fallback matching (with exclusion guards)
	for (const spec of CSV_COLUMN_SPECS) {
		if (columnMapping[spec.field] !== undefined) continue;
		const matchingIndices: number[] = [];
		for (let i = 0; i < normHeaders.length; i++) {
			if (usedIndices.has(i)) continue;
			const h = normHeaders[i];
			if (spec.excludeRegexes?.some((re) => re.test(h))) continue;
			if (spec.tokenRegexes.some((re) => re.test(h))) {
				matchingIndices.push(i);
			}
		}
		if (matchingIndices.length > 0) {
			if (matchingIndices.length > 1) {
				warnings.push(
					`Ambiguous CSV headers for "${spec.field}": matched columns [${matchingIndices
						.map((idx) => `"${rawHeaders[idx]}"`)
						.join(', ')}]; selected "${rawHeaders[matchingIndices[0]]}".`
				);
			}
			columnMapping[spec.field] = matchingIndices[0];
			usedIndices.add(matchingIndices[0]);
		}
	}

	const missingColumns: string[] = [];
	if (columnMapping.paidLoss === undefined && columnMapping.incurredLoss === undefined) {
		missingColumns.push('paidLoss_or_incurredLoss');
		warnings.push('CSV is missing both Paid Loss and Total Incurred columns.');
	}
	if (columnMapping.lossDate === undefined && columnMapping.policyYear === undefined) {
		missingColumns.push('lossDate_or_policyYear');
		warnings.push('CSV is missing both Loss Date and Policy Year columns.');
	}
	if (columnMapping.lineOfBusiness === undefined) {
		missingColumns.push('lineOfBusiness');
	}

	const getCol = (cols: string[], field: string): string | null => {
		const idx = columnMapping[field];
		if (idx === undefined || idx < 0 || idx >= cols.length) return null;
		const val = cols[idx]?.trim();
		return val ? val : null;
	};

	const results: NormalizedClaimInput[] = [];

	for (let rowIdx = 1; rowIdx < lines.length; rowIdx++) {
		const cols = splitCsvLine(lines[rowIdx]);
		if (cols.every((c) => c === '')) continue;

		// Skip summary/total rows commonly placed at bottom of carrier spreadsheets
		const firstNonEmpty = (cols.find((c) => c.trim().length > 0) || '').toLowerCase();
		const joinedLower = cols.join(' ').toLowerCase();
		if (
			firstNonEmpty.startsWith('total') ||
			firstNonEmpty.startsWith('grand total') ||
			firstNonEmpty.startsWith('subtotal') ||
			joinedLower.includes('grand total') ||
			joinedLower.includes('summary total')
		) {
			continue;
		}

		const lossDate = getCol(cols, 'lossDate');
		const reportDate = getCol(cols, 'reportDate');
		const valuationDate = getCol(cols, 'valuationDate');
		const rawPy = getCol(cols, 'policyYear');
		const explicitYear = rawPy ? Number.parseInt(rawPy, 10) : NaN;
		const policyYear =
			Number.isFinite(explicitYear) && explicitYear >= 1990 && explicitYear <= 2035
				? explicitYear
				: extractYearFromDate(lossDate);

		const paidLoss = Math.max(0, parseCurrency(getCol(cols, 'paidLoss')));
		const outstandingReserve = Math.max(0, parseCurrency(getCol(cols, 'outstandingReserve')));
		const lae = Math.max(0, parseCurrency(getCol(cols, 'lae')));
		const recoveries = Math.max(0, parseCurrency(getCol(cols, 'recoveries')));
		const rawIncurred = parseCurrency(getCol(cols, 'incurredLoss'));
		const incurredLoss =
			columnMapping.incurredLoss !== undefined && getCol(cols, 'incurredLoss') !== null
				? Math.max(0, rawIncurred)
				: Math.max(0, paidLoss + outstandingReserve + lae - recoveries);

		const rawLob = getCol(cols, 'lineOfBusiness') || 'Unknown';
		const normLob = normalizeLineOfBusiness(rawLob);
		const dedStr = getCol(cols, 'deductibleAmount');

		results.push({
			claimNumber: getCol(cols, 'claimNumber'),
			carrierName: getCol(cols, 'carrierName'),
			policyNumber: getCol(cols, 'policyNumber'),
			valuationDate,
			policyYear,
			lossDate,
			reportDate,
			lineOfBusiness: normLob.recognized ? normLob.canonical : rawLob,
			originalLineOfBusiness: rawLob,
			claimStatus: normalizeStatus(getCol(cols, 'status')),
			paidLoss: round2(paidLoss),
			outstandingReserve: round2(outstandingReserve),
			lae: round2(lae),
			incurredLoss: round2(incurredLoss),
			recoveries: round2(recoveries),
			deductibleAmount: dedStr !== null ? parseCurrency(dedStr) : null,
			description: getCol(cols, 'description'),
			sourcePageRef: `CSV Row ${rowIdx + 1}`,
			sourceExcerpt: lines[rowIdx].slice(0, 240)
		});
	}

	return { claims: results, columnMapping, missingColumns, warnings };
}

/**
 * Deterministic CSV loss-run parser (backward-compatible wrapper).
 */
export function parseLossRunCsv(csvText: string): NormalizedClaimInput[] {
	return parseLossRunCsvWithDiagnostics(csvText).claims;
}

/**
 * Deterministic claim deduplication engine.
 * - Confirmed duplicates (same claim #, loss date, and dollar components on same valuation date)
 *   are excluded from aggregate totals and recorded in `confirmedDuplicates`.
 * - Updated valuations (same claim # with distinct valuation dates) retain the latest valuation
 *   and mark older snapshots as `supersededValuations`.
 * - Ambiguous records (same claim # with differing amounts or coverage on same valuation date)
 *   are NEVER deleted; they remain active and are flagged in `ambiguousDuplicates`.
 */
export function deduplicateClaims(claimsList: NormalizedClaimInput[]): ClaimDeduplicationResult {
	const activeClaims: NormalizedClaimInput[] = [];
	const confirmedDuplicates: DuplicateClaimRecord[] = [];
	const supersededValuations: DuplicateClaimRecord[] = [];
	const ambiguousDuplicates: DuplicateClaimRecord[] = [];
	const warnings: string[] = [];

	// Index active claims by normalized claim identity key (carrier + policy + claimNumber)
	const seenByClaimId = new Map<string, number[]>();

	for (const claim of claimsList) {
		const rawClaimNum = (claim.claimNumber || '').trim().toUpperCase();
		if (!rawClaimNum) {
			activeClaims.push(claim);
			continue;
		}

		const idKey = [
			(claim.carrierName || '').trim().toLowerCase(),
			(claim.policyNumber || '').trim().toLowerCase(),
			rawClaimNum
		].join('|');

		const existingIndices = seenByClaimId.get(idKey);
		if (!existingIndices || existingIndices.length === 0) {
			const idx = activeClaims.length;
			activeClaims.push(claim);
			seenByClaimId.set(idKey, [idx]);
			continue;
		}

		let handled = false;
		for (const existingIdx of existingIndices) {
			const existing = activeClaims[existingIdx];
			const sameLossDate = (existing.lossDate || '') === (claim.lossDate || '');
			const samePaid = Math.abs((existing.paidLoss || 0) - (claim.paidLoss || 0)) <= 0.01;
			const sameReserve =
				Math.abs((existing.outstandingReserve || 0) - (claim.outstandingReserve || 0)) <= 0.01;
			const sameLae = Math.abs((existing.lae || 0) - (claim.lae || 0)) <= 0.01;
			const sameIncurred = Math.abs((existing.incurredLoss || 0) - (claim.incurredLoss || 0)) <= 0.01;
			const sameValDate = (existing.valuationDate || '') === (claim.valuationDate || '');

			if (sameLossDate && samePaid && sameReserve && sameLae && sameIncurred && sameValDate) {
				confirmedDuplicates.push({
					claim,
					duplicateOfClaimNumber: existing.claimNumber || rawClaimNum,
					classification: 'confirmed_duplicate',
					reason: `Confirmed duplicate of ${rawClaimNum} (identical loss date ${claim.lossDate || 'N/A'} and financials: paid $${claim.paidLoss}, reserve $${claim.outstandingReserve}, incurred $${claim.incurredLoss}).`
				});
				handled = true;
				break;
			}

			// Legitimate updated valuation (same claim #, same loss date, different valuation dates)
			if (sameLossDate && existing.valuationDate && claim.valuationDate && !sameValDate) {
				if (claim.valuationDate > existing.valuationDate) {
					supersededValuations.push({
						claim: existing,
						duplicateOfClaimNumber: rawClaimNum,
						classification: 'superseded_valuation',
						reason: `Superseded by newer valuation date ${claim.valuationDate} (prior valuation ${existing.valuationDate}).`
					});
					activeClaims[existingIdx] = claim;
				} else {
					supersededValuations.push({
						claim,
						duplicateOfClaimNumber: rawClaimNum,
						classification: 'superseded_valuation',
						reason: `Older valuation date ${claim.valuationDate} superseded by ${existing.valuationDate}.`
					});
				}
				handled = true;
				break;
			}
		}

		if (!handled) {
			// Ambiguous: same claim number with differing amounts or coverage on same valuation date.
			// Do NOT delete automatically — retain and flag for human review.
			const newIdx = activeClaims.length;
			activeClaims.push(claim);
			existingIndices.push(newIdx);
			ambiguousDuplicates.push({
				claim,
				duplicateOfClaimNumber: rawClaimNum,
				classification: 'ambiguous_duplicate',
				reason: `Claim ${rawClaimNum} appears multiple times with differing amounts or coverage components; retained pending human review.`
			});
		}
	}

	if (confirmedDuplicates.length > 0) {
		const excludedIncurred = round2(
			confirmedDuplicates.reduce((acc, d) => acc + (d.claim.incurredLoss || 0), 0)
		);
		warnings.push(
			`Identified and excluded ${confirmedDuplicates.length} confirmed duplicate claim record(s) totaling $${excludedIncurred.toLocaleString('en-US', { minimumFractionDigits: 2 })} incurred.`
		);
	}
	if (ambiguousDuplicates.length > 0) {
		warnings.push(
			`${ambiguousDuplicates.length} ambiguous duplicate/multi-component claim record(s) detected and retained for broker/claims review.`
		);
	}

	return {
		activeClaims,
		confirmedDuplicates,
		supersededValuations,
		ambiguousDuplicates,
		warnings
	};
}

function detectSuspectedMisclassification(claim: NormalizedClaimInput, canonicalLob: string): string | null {
	const desc = (claim.description || '').toLowerCase();
	if (!desc) return null;
	if (
		canonicalLob === 'Commercial Property' &&
		/(dump truck|pickup|collision|highway|hwy|rear-end|sideswipe|fender|vehicle|lowboy|hydro-vac)/i.test(desc)
	) {
		return `Claim ${claim.claimNumber || 'N/A'} classified as "${claim.originalLineOfBusiness || canonicalLob}" has vehicle/auto loss description ("${claim.description?.slice(0, 80)}").`;
	}
	return null;
}

/**
 * Pure deterministic actuarial claims summary calculator.
 * - Deduplicates confirmed duplicate claims while preserving ambiguous records for review.
 * - Normalizes line-of-business aliases while auditing original labels & suspected misclassifications.
 * - Computes historical loss ratios using corresponding historical earned premiums (never substituting
 *   current annual premium * years unless a legacy caller explicitly supplies annualPremium alone).
 */
export function computeDeterministicClaimsAnalytics(
	claimsList: NormalizedClaimInput[],
	options: {
		historicalPremiums?: HistoricalPremiumInput[];
		annualPremium?: number | null;
		largeLossThreshold?: number;
	} = {}
): DeterministicClaimsAnalytics {
	const largeLossThreshold = options.largeLossThreshold ?? 100_000;
	const rawClaimCount = claimsList.length;

	if (rawClaimCount === 0) {
		return {
			engineVersion: CLAIMS_ENGINE_VERSION,
			rawClaimCount: 0,
			confirmedDuplicateCount: 0,
			ambiguousDuplicateCount: 0,
			supersededValuationCount: 0,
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
			completeHistoricalLossRatio: null,
			matchedPeriodHistoricalLossRatio: null,
			historicalLossRatio: null,
			historicalLossRatioExLae: null,
			historicalLossRatioGrossOfRecoveries: null,
			lossRatioBasis: 'unavailable',
			laeIncludedInLossRatio: true,
			recoveriesNettedInLossRatio: true,
			totalHistoricalPremiumMatched: null,
			totalMatchedIncurred: null,
			premiumCompletenessPct: 0,
			claimsCompletenessIndicators: {
				yearsWithClaims: 0,
				lobsWithClaims: 0,
				claimsMissingLossDate: 0,
				confirmedDuplicatesExcluded: 0,
				ambiguousDuplicatesRetained: 0
			},
			excludedPeriodsAndLines: [],
			credibilityLevel: 'Low',
			dataQualityWarnings: ['No claim-level records available. Upload 3–5 years of carrier loss runs.'],
			unrecognizedLobLabels: [],
			suspectedMisclassifications: [],
			duplicateClaimRecords: [],
			byPolicyYear: [],
			byLineOfBusiness: []
		};
	}

	const dedup = deduplicateClaims(claimsList);
	const activeClaims = dedup.activeClaims;
	const totalClaims = activeClaims.length;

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
	const unrecognizedLobSet = new Set<string>();
	const suspectedMisclassifications: string[] = [];

	const yearMap = new Map<
		number,
		{
			policyYear: number;
			claimCount: number;
			openCount: number;
			totalPaid: number;
			totalReserve: number;
			totalLae: number;
			totalRecoveries: number;
			totalIncurred: number;
			largestClaim: number;
		}
	>();
	const lobMap = new Map<
		string,
		{
			claimCount: number;
			totalIncurred: number;
			totalPaid: number;
			totalReserve: number;
			totalLae: number;
			totalRecoveries: number;
			largestClaim: number;
		}
	>();

	for (const c of activeClaims) {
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

		const normLob = normalizeLineOfBusiness(c.lineOfBusiness);
		const canonicalLob = normLob.recognized ? normLob.canonical : (c.lineOfBusiness || 'Unknown').trim();
		if (!normLob.recognized && c.lineOfBusiness) {
			unrecognizedLobSet.add(c.lineOfBusiness);
		}
		const misclass = detectSuspectedMisclassification(c, canonicalLob);
		if (misclass) {
			suspectedMisclassifications.push(misclass);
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
				totalRecoveries: 0,
				totalIncurred: 0,
				largestClaim: 0
			};
			existing.claimCount += 1;
			if (c.claimStatus === 'Open' || c.claimStatus === 'Reopened') existing.openCount += 1;
			existing.totalPaid = round2(existing.totalPaid + paid);
			existing.totalReserve = round2(existing.totalReserve + res);
			existing.totalLae = round2(existing.totalLae + lae);
			existing.totalRecoveries = round2(existing.totalRecoveries + rec);
			existing.totalIncurred = round2(existing.totalIncurred + inc);
			existing.largestClaim = round2(Math.max(existing.largestClaim, inc));
			yearMap.set(yr, existing);
		}

		const existingLob = lobMap.get(canonicalLob) || {
			claimCount: 0,
			totalIncurred: 0,
			totalPaid: 0,
			totalReserve: 0,
			totalLae: 0,
			totalRecoveries: 0,
			largestClaim: 0
		};
		existingLob.claimCount += 1;
		existingLob.totalIncurred = round2(existingLob.totalIncurred + inc);
		existingLob.totalPaid = round2(existingLob.totalPaid + paid);
		existingLob.totalReserve = round2(existingLob.totalReserve + res);
		existingLob.totalLae = round2(existingLob.totalLae + lae);
		existingLob.totalRecoveries = round2(existingLob.totalRecoveries + rec);
		existingLob.largestClaim = round2(Math.max(existingLob.largestClaim, inc));
		lobMap.set(canonicalLob, existingLob);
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

	// Build historical premium maps by exact (policyYear, canonicalLob) cell for strict numerator/denominator alignment
	const histPrems = (options.historicalPremiums || []).filter((p) => Number.isFinite(p.amount) && p.amount > 0);
	const premByCell = new Map<string, { amount: number; basis: PremiumBasis }>();
	const premByYear = new Map<number, { total: number; bases: Set<PremiumBasis>; lobs: Set<string> }>();
	const premByLob = new Map<string, number>();

	for (const p of histPrems) {
		const norm = normalizeLineOfBusiness(p.lineOfBusiness);
		const lobKey = norm.recognized ? norm.canonical : p.lineOfBusiness.trim();
		const cellKey = `${p.policyYear}|${lobKey}`;
		const prevCell = premByCell.get(cellKey);
		premByCell.set(cellKey, {
			amount: round2((prevCell?.amount || 0) + p.amount),
			basis: p.premiumBasis
		});

		const yrRec = premByYear.get(p.policyYear) || { total: 0, bases: new Set(), lobs: new Set() };
		yrRec.total = round2(yrRec.total + p.amount);
		yrRec.bases.add(p.premiumBasis);
		yrRec.lobs.add(lobKey);
		premByYear.set(p.policyYear, yrRec);

		premByLob.set(lobKey, round2((premByLob.get(lobKey) || 0) + p.amount));
	}

	// Build exact (policyYear, canonicalLob) incurred/LAE/recoveries map from active claims
	const claimsByCell = new Map<string, { incurred: number; lae: number; recoveries: number }>();
	for (const c of activeClaims) {
		const yr = c.policyYear ?? extractYearFromDate(c.lossDate);
		if (!yr) continue;
		const normLob = normalizeLineOfBusiness(c.lineOfBusiness);
		const lobKey = normLob.recognized ? normLob.canonical : (c.lineOfBusiness || 'Unknown').trim();
		const cellKey = `${yr}|${lobKey}`;
		const prev = claimsByCell.get(cellKey) || { incurred: 0, lae: 0, recoveries: 0 };
		prev.incurred = round2(prev.incurred + Math.max(0, Number(c.incurredLoss) || 0));
		prev.lae = round2(prev.lae + Math.max(0, Number(c.lae) || 0));
		prev.recoveries = round2(prev.recoveries + Math.max(0, Number(c.recoveries) || 0));
		claimsByCell.set(cellKey, prev);
	}

	const sortedYears = Array.from(yearMap.values()).sort((a, b) => a.policyYear - b.policyYear);
	const yearsAnalyzed = sortedYears.length;
	const activeLobs = Array.from(lobMap.keys());

	// Evaluate completeness across the full grid of (analyzed policyYear x active LOB)
	const expectedCellCount = yearsAnalyzed * activeLobs.length;
	let matchedCellCount = 0;
	let matchedPremiumTotal = 0;
	let matchedIncurredTotal = 0;
	let matchedLaeTotal = 0;
	let matchedRecoveriesTotal = 0;
	const excludedPeriodsAndLines: Array<{ policyYear: number; lineOfBusiness: string; reason: string }> = [];

	if (histPrems.length > 0 && expectedCellCount > 0) {
		for (const y of sortedYears) {
			for (const lob of activeLobs) {
				const cellKey = `${y.policyYear}|${lob}`;
				const pCell = premByCell.get(cellKey);
				const cCell = claimsByCell.get(cellKey);
				if (pCell && pCell.amount > 0) {
					matchedCellCount += 1;
					matchedPremiumTotal = round2(matchedPremiumTotal + pCell.amount);
					if (cCell) {
						matchedIncurredTotal = round2(matchedIncurredTotal + cCell.incurred);
						matchedLaeTotal = round2(matchedLaeTotal + cCell.lae);
						matchedRecoveriesTotal = round2(matchedRecoveriesTotal + cCell.recoveries);
					}
				} else {
					excludedPeriodsAndLines.push({
						policyYear: y.policyYear,
						lineOfBusiness: lob,
						reason: 'Missing historical premium for policy year and line of business'
					});
				}
			}
		}
	}

	const premiumCompletenessPct =
		expectedCellCount > 0 && histPrems.length > 0
			? round2((matchedCellCount / expectedCellCount) * 100)
			: 0;

	const byPolicyYear: PolicyYearSummary[] = sortedYears.map((y) => {
		const pRec = premByYear.get(y.policyYear);
		// Restrict per-year numerator to LOBs that have historical premium in that year
		let yrMatchedPrem = 0;
		let yrMatchedInc = 0;
		let yrMissingLobs = 0;
		for (const lob of activeLobs) {
			const cellKey = `${y.policyYear}|${lob}`;
			const pCell = premByCell.get(cellKey);
			const cCell = claimsByCell.get(cellKey);
			if (pCell && pCell.amount > 0) {
				yrMatchedPrem = round2(yrMatchedPrem + pCell.amount);
				if (cCell) yrMatchedInc = round2(yrMatchedInc + cCell.incurred);
			} else if (histPrems.length > 0) {
				yrMissingLobs += 1;
			}
		}
		const histPrem = pRec ? pRec.total : null;
		const basis: PremiumBasis | 'mixed' | 'unavailable' = !pRec
			? 'unavailable'
			: pRec.bases.size === 1
				? Array.from(pRec.bases)[0]
				: 'mixed';
		return {
			...y,
			historicalPremium: histPrem,
			premiumBasis: basis,
			lossRatio:
				yrMatchedPrem > 0
					? Number(((yrMissingLobs === 0 ? y.totalIncurred : yrMatchedInc) / yrMatchedPrem).toFixed(4))
					: null
		};
	});

	const byLineOfBusiness: LineOfBusinessSummary[] = Array.from(lobMap.entries())
		.map(([lineOfBusiness, v]) => {
			let lobMatchedPrem = 0;
			let lobMatchedInc = 0;
			for (const y of sortedYears) {
				const cellKey = `${y.policyYear}|${lineOfBusiness}`;
				const pCell = premByCell.get(cellKey);
				const cCell = claimsByCell.get(cellKey);
				if (pCell && pCell.amount > 0) {
					lobMatchedPrem = round2(lobMatchedPrem + pCell.amount);
					if (cCell) lobMatchedInc = round2(lobMatchedInc + cCell.incurred);
				}
			}
			const lobPrem = premByLob.get(lineOfBusiness) ?? null;
			return {
				lineOfBusiness,
				claimCount: v.claimCount,
				totalIncurred: v.totalIncurred,
				totalPaid: v.totalPaid,
				totalReserve: v.totalReserve,
				totalLae: v.totalLae,
				totalRecoveries: v.totalRecoveries,
				averageSeverity: v.claimCount > 0 ? round2(v.totalIncurred / v.claimCount) : 0,
				largestClaim: v.largestClaim,
				openReserveSharePct: v.totalIncurred > 0 ? round2((v.totalReserve / v.totalIncurred) * 100) : 0,
				historicalPremium: lobPrem,
				lossRatio: lobMatchedPrem > 0 ? Number((lobMatchedInc / lobMatchedPrem).toFixed(4)) : null
			};
		})
		.sort((a, b) => b.totalIncurred - a.totalIncurred);

	// Calculate complete vs matched-period historical loss ratio strictly on identical (year, LOB) pairs
	const dataQualityWarnings: string[] = [...dedup.warnings];
	let completeHistoricalLossRatio: number | null = null;
	let matchedPeriodHistoricalLossRatio: number | null = null;
	let historicalLossRatio: number | null = null;
	let historicalLossRatioExLae: number | null = null;
	let historicalLossRatioGrossOfRecoveries: number | null = null;
	let lossRatioBasis: LossRatioBasis = 'unavailable';
	let totalHistoricalPremiumMatched: number | null = null;
	let totalMatchedIncurred: number | null = null;

	if (matchedPremiumTotal > 0) {
		totalHistoricalPremiumMatched = matchedPremiumTotal;
		totalMatchedIncurred = matchedIncurredTotal;
		matchedPeriodHistoricalLossRatio = Number((matchedIncurredTotal / matchedPremiumTotal).toFixed(4));
		historicalLossRatioExLae = Number(
			(Math.max(0, matchedIncurredTotal - matchedLaeTotal) / matchedPremiumTotal).toFixed(4)
		);
		historicalLossRatioGrossOfRecoveries = Number(
			((matchedIncurredTotal + matchedRecoveriesTotal) / matchedPremiumTotal).toFixed(4)
		);

		const allEarned = histPrems.every((p) => p.premiumBasis === 'earned' || p.premiumBasis === 'audited');
		if (excludedPeriodsAndLines.length === 0) {
			completeHistoricalLossRatio = matchedPeriodHistoricalLossRatio;
			historicalLossRatio = completeHistoricalLossRatio;
			lossRatioBasis = allEarned
				? 'historical_earned_premium'
				: 'historical_written_or_estimated_premium';
		} else {
			// NEVER present an incomplete-denominator ratio as a complete historical loss ratio
			completeHistoricalLossRatio = null;
			historicalLossRatio = matchedPeriodHistoricalLossRatio;
			lossRatioBasis = 'partial_historical_premium';
			dataQualityWarnings.push(
				`Historical premium completeness is ${premiumCompletenessPct}% (${matchedCellCount}/${expectedCellCount} policy-year/LOB cells). Complete historical loss ratio is UNAVAILABLE; matched-period loss ratio (${(matchedPeriodHistoricalLossRatio * 100).toFixed(2)}%) excludes ${excludedPeriodsAndLines.length} unmatched cell(s).`
			);
		}
	} else if (options.annualPremium && options.annualPremium > 0 && yearsAnalyzed > 0) {
		const estimatedDenom = options.annualPremium * yearsAnalyzed;
		totalHistoricalPremiumMatched = round2(estimatedDenom);
		totalMatchedIncurred = round2(totalIncurred);
		historicalLossRatio = Number((totalIncurred / estimatedDenom).toFixed(4));
		historicalLossRatioExLae = Number((Math.max(0, totalIncurred - totalLae) / estimatedDenom).toFixed(4));
		historicalLossRatioGrossOfRecoveries = Number(((totalIncurred + totalRecoveries) / estimatedDenom).toFixed(4));
		lossRatioBasis = 'estimated_from_current_annual_premium';
		dataQualityWarnings.push(
			'Historical earned premiums unavailable; loss ratio is explicitly ESTIMATED using current annual premium × years analyzed.'
		);
	} else {
		dataQualityWarnings.push(
			'Historical earned premiums / Annual premium not yet linked; historical loss ratio cannot be computed deterministically.'
		);
	}

	if (yearsAnalyzed < 3) {
		dataQualityWarnings.push(
			`Only ${yearsAnalyzed} policy year(s) observed; 5 years of valued loss runs are recommended for credibility.`
		);
	}
	if (totalClaims < 15) {
		dataQualityWarnings.push(
			`Low claim count (${totalClaims} claims); standalone experience has limited statistical credibility.`
		);
	}
	if (openReserveRatioPct > 40) {
		dataQualityWarnings.push(
			`High open-reserve share (${openReserveRatioPct}%); loss development (IBNR/case reserve adequacy) requires actuarial review.`
		);
	}
	if (missingDateCount > 0) {
		dataQualityWarnings.push(`${missingDateCount} claim(s) missing loss date or policy year.`);
	}
	if (unrecognizedLobSet.size > 0) {
		dataQualityWarnings.push(
			`Unrecognized line-of-business label(s) requiring review: ${Array.from(unrecognizedLobSet).join(', ')}.`
		);
	}
	if (suspectedMisclassifications.length > 0) {
		dataQualityWarnings.push(
			`${suspectedMisclassifications.length} claim(s) show potential LOB/description misclassification and require manual review.`
		);
	}

	let credibilityLevel: 'Low' | 'Moderate' | 'High' = 'Low';
	if (yearsAnalyzed >= 5 && totalClaims >= 50) {
		credibilityLevel = 'High';
	} else if (yearsAnalyzed >= 3 && totalClaims >= 15) {
		credibilityLevel = 'Moderate';
	}

	return {
		engineVersion: CLAIMS_ENGINE_VERSION,
		rawClaimCount,
		confirmedDuplicateCount: dedup.confirmedDuplicates.length,
		ambiguousDuplicateCount: dedup.ambiguousDuplicates.length,
		supersededValuationCount: dedup.supersededValuations.length,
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
		completeHistoricalLossRatio,
		matchedPeriodHistoricalLossRatio,
		historicalLossRatio,
		historicalLossRatioExLae,
		historicalLossRatioGrossOfRecoveries,
		lossRatioBasis,
		laeIncludedInLossRatio: true,
		recoveriesNettedInLossRatio: true,
		totalHistoricalPremiumMatched,
		totalMatchedIncurred,
		premiumCompletenessPct,
		claimsCompletenessIndicators: {
			yearsWithClaims: yearsAnalyzed,
			lobsWithClaims: activeLobs.length,
			claimsMissingLossDate: missingDateCount,
			confirmedDuplicatesExcluded: dedup.confirmedDuplicates.length,
			ambiguousDuplicatesRetained: dedup.ambiguousDuplicates.length
		},
		excludedPeriodsAndLines,
		credibilityLevel,
		dataQualityWarnings,
		unrecognizedLobLabels: Array.from(unrecognizedLobSet),
		suspectedMisclassifications,
		duplicateClaimRecords: [
			...dedup.confirmedDuplicates,
			...dedup.ambiguousDuplicates,
			...dedup.supersededValuations
		],
		byPolicyYear,
		byLineOfBusiness
	};
}
