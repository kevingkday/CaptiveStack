import {
	buildCohortKey,
	formatCohortLabel,
	normalizeIndustrySlug,
	normalizeJurisdiction,
	INDUSTRY_SLUGS,
	JURISDICTIONS,
	type IndustrySlug,
	type JurisdictionCode
} from '$lib/cohorts';
import { calculateReadinessScore, type ReadinessScoreResult } from '$lib/readiness/scoring';

export interface ExtractedPolicyData {
	namedInsured: string;
	industrySlug: IndustrySlug;
	jurisdiction: JurisdictionCode;
	currentCarrier: string;
	policyExpirationDate: string; // YYYY-MM-DD
	coverageLines: string[];
	annualPremium: number;
	fiveYearClaimsCount: number;
	fiveYearTotalIncurred: number;
	largestSingleClaim: number;
	policyYearsAvailable: number;
	extractionConfidence: number; // 0 - 1
	extractionNotes: string;
}

export interface ComputedAuditMetrics {
	daysToRenewal: number | null;
	brokerageOpportunity: boolean;
	cohortKey: string;
	cohortLabel: string;
	calculatedLossRatio: number; // decimal e.g. 0.34
	calculatedLossRatioPercent: number; // e.g. 34
	illustrative5YrRetainedSurplus: number;
	illustrativeAnnualLocSavings: number;
	illustrative5YrLocSavings: number;
	readinessScore: ReadinessScoreResult;
	disclaimerNotice: string;
}

export const EXTRACTION_JSON_SCHEMA = {
	name: 'policy_loss_run_extraction',
	strict: true,
	schema: {
		type: 'object',
		additionalProperties: false,
		required: [
			'namedInsured',
			'industrySlug',
			'jurisdiction',
			'currentCarrier',
			'policyExpirationDate',
			'coverageLines',
			'annualPremium',
			'fiveYearClaimsCount',
			'fiveYearTotalIncurred',
			'largestSingleClaim',
			'policyYearsAvailable',
			'extractionConfidence',
			'extractionNotes'
		],
		properties: {
			namedInsured: { type: 'string' },
			industrySlug: { type: 'string', enum: [...INDUSTRY_SLUGS] },
			jurisdiction: { type: 'string', enum: [...JURISDICTIONS] },
			currentCarrier: { type: 'string' },
			policyExpirationDate: { type: 'string' },
			coverageLines: { type: 'array', items: { type: 'string' } },
			annualPremium: { type: 'number' },
			fiveYearClaimsCount: { type: 'integer' },
			fiveYearTotalIncurred: { type: 'number' },
			largestSingleClaim: { type: 'number' },
			policyYearsAvailable: { type: 'integer' },
			extractionConfidence: { type: 'number' },
			extractionNotes: { type: 'string' }
		}
	}
} as const;

export function computeDaysToRenewal(
	expirationDateStr?: string | null,
	referenceDate: Date = new Date()
): number | null {
	if (!expirationDateStr) return null;
	const parsed = new Date(expirationDateStr);
	if (Number.isNaN(parsed.getTime())) return null;
	const diffMs = parsed.getTime() - referenceDate.getTime();
	return Math.round(diffMs / (1000 * 60 * 60 * 24));
}

export function computeLossRatio(
	fiveYearTotalIncurred: number,
	annualPremium: number,
	policyYearsAvailable = 5
): number {
	const years = Math.max(1, Math.min(5, Math.round(policyYearsAvailable || 5)));
	if (!annualPremium || annualPremium <= 0) return 0;
	const ratio = Math.max(0, fiveYearTotalIncurred) / (annualPremium * years);
	return Number(ratio.toFixed(4));
}

export function mapAmountToPremiumBand(annualPremium: number): string {
	if (annualPremium >= 25000000) return '$25M+';
	if (annualPremium >= 10000000) return '$10M - $25M';
	if (annualPremium >= 5000000) return '$5M - $10M';
	if (annualPremium >= 2500000) return '$2.5M - $5M';
	if (annualPremium >= 1000000) return '$1M - $2.5M';
	if (annualPremium >= 500000) return '$500k - $1M';
	if (annualPremium >= 250000) return '$250k - $500k';
	if (annualPremium >= 100000) return '$100k - $250k';
	return '< $100k';
}

export function mapLossRatioToHistory(lossRatio: number): 'Good' | 'Average' | 'High' {
	if (lossRatio <= 0.4) return 'Good';
	if (lossRatio <= 0.6) return 'Average';
	return 'High';
}

export function computeCaptiveLeverageMetrics(
	extracted: ExtractedPolicyData,
	referenceDate: Date = new Date()
): ComputedAuditMetrics {
	const industrySlug = normalizeIndustrySlug(extracted.industrySlug);
	const jurisdiction = normalizeJurisdiction(extracted.jurisdiction);
	const cohortKey = buildCohortKey(industrySlug, jurisdiction);
	const cohortLabel = formatCohortLabel(industrySlug, jurisdiction);

	const daysToRenewal = computeDaysToRenewal(extracted.policyExpirationDate, referenceDate);
	const brokerageOpportunity = daysToRenewal !== null && daysToRenewal <= 90;

	const calculatedLossRatio = computeLossRatio(
		extracted.fiveYearTotalIncurred,
		extracted.annualPremium,
		extracted.policyYearsAvailable
	);

	// Reuse CaptiveStack feasibility formula:
	// Primary captive retained ~78%, operating overhead ~16%
	const captiveRetained = extracted.annualPremium * 0.78;
	const operatingExpense = extracted.annualPremium * 0.16;
	const expectedClaims = extracted.annualPremium * Math.min(calculatedLossRatio, 1.5);
	const netAnnualSurplus = Math.max(0, captiveRetained - expectedClaims - operatingExpense);
	const illustrative5YrRetainedSurplus = Math.round(netAnnualSurplus * 5);

	// Standby LOC collateral benefit (2.5% bank fee avoidance on 45% facility)
	const standbyFacility = extracted.annualPremium * 0.45;
	const illustrativeAnnualLocSavings = Math.round(standbyFacility * 0.025);
	const illustrative5YrLocSavings = illustrativeAnnualLocSavings * 5;

	const readinessScore = calculateReadinessScore({
		role: 'business',
		industry: industrySlug,
		size: extracted.annualPremium >= 1000000 ? 65 : 35,
		annualPremiumBand: mapAmountToPremiumBand(extracted.annualPremium),
		linesOfCoverage: extracted.coverageLines,
		lossHistory: mapLossRatioToHistory(calculatedLossRatio),
		renewalDate: extracted.policyExpirationDate,
		region: jurisdiction
	});

	return {
		daysToRenewal,
		brokerageOpportunity,
		cohortKey,
		cohortLabel,
		calculatedLossRatio,
		calculatedLossRatioPercent: Math.round(calculatedLossRatio * 100),
		illustrative5YrRetainedSurplus,
		illustrativeAnnualLocSavings,
		illustrative5YrLocSavings,
		readinessScore,
		disclaimerNotice:
			'Illustrative estimates only; not an actuarial opinion or guarantee of insurance. Subject to domicile regulatory approval, fronting carrier criteria, and loss performance.'
	};
}

export function normalizeExtractedPayload(raw: any): ExtractedPolicyData {
	const annualPremium = Math.max(0, Number(raw?.annualPremium) || 0);
	const fiveYearClaimsCount = Math.max(0, Math.round(Number(raw?.fiveYearClaimsCount) || 0));
	const fiveYearTotalIncurred = Math.max(0, Number(raw?.fiveYearTotalIncurred) || 0);
	const largestSingleClaim = Math.max(0, Number(raw?.largestSingleClaim) || 0);
	const policyYearsAvailable = Math.max(1, Math.min(5, Math.round(Number(raw?.policyYearsAvailable) || 5)));
	const extractionConfidence = Math.max(0, Math.min(1, Number(raw?.extractionConfidence) || 0.85));

	const coverageLines = Array.isArray(raw?.coverageLines)
		? raw.coverageLines.map((c: any) => String(c).trim()).filter(Boolean)
		: ['Commercial General Liability'];

	return {
		namedInsured: String(raw?.namedInsured || 'Commercial Applicant').trim(),
		industrySlug: normalizeIndustrySlug(raw?.industrySlug),
		jurisdiction: normalizeJurisdiction(raw?.jurisdiction),
		currentCarrier: String(raw?.currentCarrier || 'Unknown Commercial Carrier').trim(),
		policyExpirationDate: String(raw?.policyExpirationDate || '').trim(),
		coverageLines: coverageLines.length > 0 ? coverageLines : ['Commercial General Liability'],
		annualPremium,
		fiveYearClaimsCount,
		fiveYearTotalIncurred,
		largestSingleClaim,
		policyYearsAvailable,
		extractionConfidence,
		extractionNotes: String(raw?.extractionNotes || '').trim()
	};
}

/**
 * Extracts printable text from UTF-8 text/CSV or raw PDF/binary buffers without Node-only deps
 * so it runs cleanly on Cloudflare Workers.
 */
export function extractReadableText(bytes: Uint8Array, fileName: string, mimeType: string): string {
	const decoder = new TextDecoder('utf-8', { fatal: false });
	const rawText = decoder.decode(bytes);

	const lowerName = fileName.toLowerCase();
	if (
		mimeType.includes('csv') ||
		mimeType.includes('text') ||
		lowerName.endsWith('.csv') ||
		lowerName.endsWith('.txt')
	) {
		return rawText.slice(0, 24000);
	}

	// For PDFs or Office docs, extract readable ASCII/UTF-8 runs for AI context / fallback heuristics
	const readableRuns = rawText.match(/[A-Za-z0-9$.,:/\-_'&\s]{4,}/g);
	if (readableRuns && readableRuns.length > 0) {
		return readableRuns.join(' ').replace(/\s+/g, ' ').slice(0, 24000);
	}
	return rawText.slice(0, 12000);
}

/**
 * Deterministic fallback parser used in local development / tests when OPENAI_API_KEY is unset.
 * Parses CSV loss runs / policy text heuristically or derives consistent demo values from filename/hints.
 */
export function deterministicFallbackExtract(
	textContent: string,
	fileName: string,
	hints?: { industrySlug?: string; jurisdiction?: string; companyName?: string }
): ExtractedPolicyData {
	const combined = `${fileName}\n${textContent}`.toLowerCase();

	let industrySlug: IndustrySlug = hints?.industrySlug
		? normalizeIndustrySlug(hints.industrySlug)
		: normalizeIndustrySlug(combined);
	if (industrySlug === 'other') {
		if (combined.includes('plumb') || combined.includes('electric') || combined.includes('roof') || combined.includes('drywall')) {
			industrySlug = 'contractors';
		} else if (combined.includes('cargo') || combined.includes('motor') || combined.includes('hauling')) {
			industrySlug = 'transportation';
		} else {
			industrySlug = 'contractors';
		}
	}

	let jurisdiction: JurisdictionCode = hints?.jurisdiction
		? normalizeJurisdiction(hints.jurisdiction)
		: normalizeJurisdiction(combined);
	if (jurisdiction === 'OTHER') {
		if (combined.includes('vancouver') || combined.includes('surrey') || combined.includes('victoria')) jurisdiction = 'BC';
		else if (combined.includes('calgary') || combined.includes('edmonton')) jurisdiction = 'AB';
		else if (combined.includes('toronto') || combined.includes('ottawa')) jurisdiction = 'ON';
		else jurisdiction = 'BC';
	}

	// Try extracting numbers from CSV/text
	let annualPremium = 425000;
	let fiveYearTotalIncurred = 685000;
	let fiveYearClaimsCount = 7;
	let largestSingleClaim = 185000;
	let currentCarrier = 'Intact Commercial Insurance';

	if (combined.includes('travelers')) currentCarrier = 'Travelers Commercial';
	else if (combined.includes('aviva')) currentCarrier = 'Aviva Canada';
	else if (combined.includes('chubb')) currentCarrier = 'Chubb Commercial';
	else if (combined.includes('northbridge')) currentCarrier = 'Northbridge Insurance';
	else if (combined.includes('zurich')) currentCarrier = 'Zurich North America';
	else if (combined.includes('liberty')) currentCarrier = 'Liberty Mutual';

	// Parse CSV rows if present (e.g. Year,Claim,Incurred,Premium or Claim#,Date,Incurred)
	const lines = textContent.split(/\r?\n/).filter((l) => l.trim().length > 0);
	if (lines.length >= 2 && (fileName.toLowerCase().endsWith('.csv') || textContent.includes(','))) {
		let parsedClaims = 0;
		let parsedIncurred = 0;
		let parsedMaxClaim = 0;
		let parsedPremium = 0;

		for (const line of lines.slice(1)) {
			const cols = line.split(',').map((c) => c.trim().replace(/[$,]/g, ''));
			for (let idx = 0; idx < cols.length; idx++) {
				const header = (lines[0].split(',')[idx] || '').toLowerCase();
				const num = parseFloat(cols[idx]);
				if (Number.isNaN(num)) continue;

				if (header.includes('premium') && num > 1000) {
					parsedPremium = Math.max(parsedPremium, num);
				} else if ((header.includes('incurred') || header.includes('loss') || header.includes('paid')) && num >= 0) {
					parsedIncurred += num;
					parsedMaxClaim = Math.max(parsedMaxClaim, num);
					if (num > 0) parsedClaims += 1;
				}
			}
		}

		if (parsedPremium > 0) annualPremium = parsedPremium;
		if (parsedClaims > 0) {
			fiveYearClaimsCount = parsedClaims;
			fiveYearTotalIncurred = parsedIncurred;
			largestSingleClaim = parsedMaxClaim;
		}
	}

	// Detect explicit ISO expiration date in text if present
	const dateMatch = textContent.match(/202[6-9]-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])/);
	const defaultExp = new Date(Date.now() + 48 * 86400000).toISOString().slice(0, 10);
	const policyExpirationDate = dateMatch ? dateMatch[0] : defaultExp;

	const namedInsured =
		hints?.companyName?.trim() ||
		fileName
			.replace(/\.[^.]+$/, '')
			.replace(/[-_]+/g, ' ')
			.replace(/\b\w/g, (c) => c.toUpperCase()) ||
		'Commercial Applicant Ltd.';

	return {
		namedInsured,
		industrySlug,
		jurisdiction,
		currentCarrier,
		policyExpirationDate,
		coverageLines: ['Commercial General Liability', 'Commercial Auto / Fleet', 'Excess Liability'],
		annualPremium,
		fiveYearClaimsCount,
		fiveYearTotalIncurred,
		largestSingleClaim,
		policyYearsAvailable: 5,
		extractionConfidence: 0.88,
		extractionNotes:
			'Extracted via deterministic local parser (OPENAI_API_KEY not configured). Verify policy schedules during Ocean Falls Insurance underwriting review.'
	};
}

export async function extractPolicyAndLossRun(options: {
	bytes: Uint8Array;
	fileName: string;
	mimeType: string;
	openAiApiKey?: string;
	hints?: { industrySlug?: string; jurisdiction?: string; companyName?: string };
}): Promise<{ extracted: ExtractedPolicyData; usedAi: boolean }> {
	const readableText = extractReadableText(options.bytes, options.fileName, options.mimeType);

	if (!options.openAiApiKey) {
		return {
			extracted: deterministicFallbackExtract(readableText, options.fileName, options.hints),
			usedAi: false
		};
	}

	const systemPrompt =
		'You are a senior commercial P&C insurance underwriter and captive feasibility analyst. Extract structured policy declarations and 5-year loss-run metrics from the provided document text. Use industrySlug from: contractors, transportation, healthcare, it-msp, hospitality, real-estate, other. Use jurisdiction from: BC, AB, ON, VT, UT, DE, OTHER. Format policyExpirationDate as YYYY-MM-DD.';

	const userPrompt = `File name: ${options.fileName} (${options.mimeType})
Applicant hints: ${JSON.stringify(options.hints || {})}

Document text content:
${readableText}`;

	const response = await fetch('https://api.openai.com/v1/chat/completions', {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
			Authorization: `Bearer ${options.openAiApiKey}`
		},
		body: JSON.stringify({
			model: 'gpt-4o-mini',
			temperature: 0.1,
			messages: [
				{ role: 'system', content: systemPrompt },
				{ role: 'user', content: userPrompt }
			],
			response_format: {
				type: 'json_schema',
				json_schema: EXTRACTION_JSON_SCHEMA
			}
		})
	});

	if (!response.ok) {
		const errText = await response.text().catch(() => '');
		throw new Error(`OpenAI extraction failed (${response.status}): ${errText.slice(0, 200)}`);
	}

	const data: any = await response.json();
	const content = data?.choices?.[0]?.message?.content;
	if (!content) {
		throw new Error('OpenAI returned empty extraction payload');
	}

	const parsed = JSON.parse(content);
	return {
		extracted: normalizeExtractedPayload(parsed),
		usedAi: true
	};
}
