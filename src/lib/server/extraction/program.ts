import type { Database } from '$lib/server/db';
import type { VerificationStatus, ProvisionType } from '$lib/server/db/schema';
import {
	runStructuredCompletion,
	wrapUntrustedDocumentContent,
	type DataProcessingPolicy,
	type FallbackEvent,
	type FallbackPolicy,
	type FileAttachmentInput,
	type ProviderEnv
} from '$lib/server/ai/router';
import { resolveAgentConfig } from '$lib/server/agents/registry';
import { validateInsuranceProgramOutput } from '$lib/server/agents/validation';
import { extractReadableText } from './audit';
import { parseDocumentViaContainer } from './parser-client';

export interface ExtractedCoverageItem {
	coverageName: string;
	limitAmount: number | null;
	sublimitAmount: number | null;
	deductibleAmount: number | null;
	sirAmount: number | null;
	aggregateLimit: number | null;
	retentionNotes: string;
	sourcePageRef: string;
	sourceExcerpt: string;
	verificationStatus: VerificationStatus;
}

export interface ExtractedProvisionItem {
	provisionType: ProvisionType;
	title: string;
	summary: string;
	impactSeverity: 'High' | 'Medium' | 'Low';
	requiresBrokerReview: boolean;
	sourcePageRef: string;
	sourceExcerpt: string;
	verificationStatus: VerificationStatus;
}

export type PremiumAllocationType =
	| 'standalone'
	| 'package_total'
	| 'coverage_allocated'
	| 'unallocated';

export interface ExtractedPolicyProgramItem {
	carrierName: string;
	policyNumber: string;
	lineOfBusiness: string;
	policyPeriodStart: string;
	policyPeriodEnd: string;
	annualPremium: number | null;
	premiumAllocationType?: PremiumAllocationType;
	packagePolicyNumber?: string | null;
	currency: string;
	coverageTrigger: 'Occurrence' | 'ClaimsMade' | 'Unknown';
	namedInsureds: string[];
	exposures: string[];
	sourcePageRef: string;
	verificationStatus: VerificationStatus;
	confidence: number;
	coverages: ExtractedCoverageItem[];
	provisions: ExtractedProvisionItem[];
}

export interface ExtractedEndorsementItem {
	endorsementNumber: string;
	policyNumber: string;
	lineOfBusiness: string;
	effectiveDate: string;
	title: string;
	effectSummary: string;
	modifiesField: string;
	priorValue: number | null;
	newValue: number | null;
	sourcePageRef: string;
	sourceExcerpt: string;
}

export interface ExtractedHistoricalPremiumItem {
	policyYear: number;
	lineOfBusiness: string;
	amount: number | null;
	deductibleAmount: number | null;
	premiumBasis: 'written' | 'earned' | 'estimated' | 'audited';
	currency: string;
	reportingPeriod: string;
	sourcePageRef: string;
}

export interface ExtractedHistoricalExposureItem {
	policyYear: number;
	exposureType:
		| 'revenue'
		| 'payroll'
		| 'employees'
		| 'vehicles'
		| 'equipment_tiv'
		| 'property_tiv'
		| 'subcontracted_work'
		| 'other';
	value: number | null;
	unit: string;
	reportingPeriod: string;
	sourcePageRef: string;
}

export interface ExtractedMissingInfoItem {
	category: string;
	question: string;
	rationale: string;
	priority: 'Required' | 'Recommended' | 'Optional';
}

export interface InsuranceProgramExtractionResult {
	executiveSummary: string;
	policies: ExtractedPolicyProgramItem[];
	endorsements: ExtractedEndorsementItem[];
	historicalPremiums: ExtractedHistoricalPremiumItem[];
	historicalExposures: ExtractedHistoricalExposureItem[];
	programWideFindings: ExtractedProvisionItem[];
	missingInformation: ExtractedMissingInfoItem[];
}

export const INSURANCE_PROGRAM_JSON_SCHEMA = {
	name: 'insurance_program_analysis',
	strict: true,
	schema: {
		type: 'object',
		additionalProperties: false,
		required: [
			'executiveSummary',
			'policies',
			'endorsements',
			'historicalPremiums',
			'historicalExposures',
			'programWideFindings',
			'missingInformation'
		],
		properties: {
			executiveSummary: { type: 'string' },
			policies: {
				type: 'array',
				items: {
					type: 'object',
					additionalProperties: false,
					required: [
						'carrierName',
						'policyNumber',
						'lineOfBusiness',
						'policyPeriodStart',
						'policyPeriodEnd',
						'annualPremium',
						'currency',
						'coverageTrigger',
						'namedInsureds',
						'exposures',
						'sourcePageRef',
						'verificationStatus',
						'confidence',
						'coverages',
						'provisions'
					],
					properties: {
						carrierName: { type: 'string' },
						policyNumber: { type: 'string' },
						lineOfBusiness: { type: 'string' },
						policyPeriodStart: { type: 'string' },
						policyPeriodEnd: { type: 'string' },
						annualPremium: { type: ['number', 'null'] },
						currency: { type: 'string' },
						coverageTrigger: { type: 'string', enum: ['Occurrence', 'ClaimsMade', 'Unknown'] },
						namedInsureds: { type: 'array', items: { type: 'string' } },
						exposures: { type: 'array', items: { type: 'string' } },
						sourcePageRef: { type: 'string' },
						verificationStatus: {
							type: 'string',
							enum: ['VERIFIED_PROVISION', 'AI_INTERPRETATION', 'NEEDS_BROKER_REVIEW']
						},
						confidence: { type: 'number' },
						coverages: {
							type: 'array',
							items: {
								type: 'object',
								additionalProperties: false,
								required: [
									'coverageName',
									'limitAmount',
									'sublimitAmount',
									'deductibleAmount',
									'sirAmount',
									'aggregateLimit',
									'retentionNotes',
									'sourcePageRef',
									'sourceExcerpt',
									'verificationStatus'
								],
								properties: {
									coverageName: { type: 'string' },
									limitAmount: { type: ['number', 'null'] },
									sublimitAmount: { type: ['number', 'null'] },
									deductibleAmount: { type: ['number', 'null'] },
									sirAmount: { type: ['number', 'null'] },
									aggregateLimit: { type: ['number', 'null'] },
									retentionNotes: { type: 'string' },
									sourcePageRef: { type: 'string' },
									sourceExcerpt: { type: 'string' },
									verificationStatus: {
										type: 'string',
										enum: ['VERIFIED_PROVISION', 'AI_INTERPRETATION', 'NEEDS_BROKER_REVIEW']
									}
								}
							}
						},
						provisions: {
							type: 'array',
							items: {
								type: 'object',
								additionalProperties: false,
								required: [
									'provisionType',
									'title',
									'summary',
									'impactSeverity',
									'requiresBrokerReview',
									'sourcePageRef',
									'sourceExcerpt',
									'verificationStatus'
								],
								properties: {
									provisionType: {
										type: 'string',
										enum: [
											'Exclusion',
											'Endorsement',
											'ClaimsReporting',
											'RiskFinancing',
											'Gap',
											'Overlap'
										]
									},
									title: { type: 'string' },
									summary: { type: 'string' },
									impactSeverity: { type: 'string', enum: ['High', 'Medium', 'Low'] },
									requiresBrokerReview: { type: 'boolean' },
									sourcePageRef: { type: 'string' },
									sourceExcerpt: { type: 'string' },
									verificationStatus: {
										type: 'string',
										enum: ['VERIFIED_PROVISION', 'AI_INTERPRETATION', 'NEEDS_BROKER_REVIEW']
									}
								}
							}
						}
					}
				}
			},
			endorsements: {
				type: 'array',
				items: {
					type: 'object',
					additionalProperties: false,
					required: [
						'endorsementNumber',
						'policyNumber',
						'lineOfBusiness',
						'effectiveDate',
						'title',
						'effectSummary',
						'modifiesField',
						'priorValue',
						'newValue',
						'sourcePageRef',
						'sourceExcerpt'
					],
					properties: {
						endorsementNumber: { type: 'string' },
						policyNumber: { type: 'string' },
						lineOfBusiness: { type: 'string' },
						effectiveDate: { type: 'string' },
						title: { type: 'string' },
						effectSummary: { type: 'string' },
						modifiesField: { type: 'string' },
						priorValue: { type: ['number', 'null'] },
						newValue: { type: ['number', 'null'] },
						sourcePageRef: { type: 'string' },
						sourceExcerpt: { type: 'string' }
					}
				}
			},
			historicalPremiums: {
				type: 'array',
				items: {
					type: 'object',
					additionalProperties: false,
					required: [
						'policyYear',
						'lineOfBusiness',
						'amount',
						'deductibleAmount',
						'premiumBasis',
						'currency',
						'reportingPeriod',
						'sourcePageRef'
					],
					properties: {
						policyYear: { type: 'integer' },
						lineOfBusiness: { type: 'string' },
						amount: { type: ['number', 'null'] },
						deductibleAmount: { type: ['number', 'null'] },
						premiumBasis: { type: 'string', enum: ['written', 'earned', 'estimated', 'audited'] },
						currency: { type: 'string' },
						reportingPeriod: { type: 'string' },
						sourcePageRef: { type: 'string' }
					}
				}
			},
			historicalExposures: {
				type: 'array',
				items: {
					type: 'object',
					additionalProperties: false,
					required: [
						'policyYear',
						'exposureType',
						'value',
						'unit',
						'reportingPeriod',
						'sourcePageRef'
					],
					properties: {
						policyYear: { type: 'integer' },
						exposureType: {
							type: 'string',
							enum: [
								'revenue',
								'payroll',
								'employees',
								'vehicles',
								'equipment_tiv',
								'property_tiv',
								'subcontracted_work',
								'other'
							]
						},
						value: { type: ['number', 'null'] },
						unit: { type: 'string' },
						reportingPeriod: { type: 'string' },
						sourcePageRef: { type: 'string' }
					}
				}
			},
			programWideFindings: {
				type: 'array',
				items: {
					type: 'object',
					additionalProperties: false,
					required: [
						'provisionType',
						'title',
						'summary',
						'impactSeverity',
						'requiresBrokerReview',
						'sourcePageRef',
						'sourceExcerpt',
						'verificationStatus'
					],
					properties: {
						provisionType: {
							type: 'string',
							enum: ['Exclusion', 'Endorsement', 'ClaimsReporting', 'RiskFinancing', 'Gap', 'Overlap']
						},
						title: { type: 'string' },
						summary: { type: 'string' },
						impactSeverity: { type: 'string', enum: ['High', 'Medium', 'Low'] },
						requiresBrokerReview: { type: 'boolean' },
						sourcePageRef: { type: 'string' },
						sourceExcerpt: { type: 'string' },
						verificationStatus: {
							type: 'string',
							enum: ['VERIFIED_PROVISION', 'AI_INTERPRETATION', 'NEEDS_BROKER_REVIEW']
						}
					}
				}
			},
			missingInformation: {
				type: 'array',
				items: {
					type: 'object',
					additionalProperties: false,
					required: ['category', 'question', 'rationale', 'priority'],
					properties: {
						category: { type: 'string' },
						question: { type: 'string' },
						rationale: { type: 'string' },
						priority: { type: 'string', enum: ['Required', 'Recommended', 'Optional'] }
					}
				}
			}
		}
	}
} as const;

function bytesToBase64(bytes: Uint8Array): string {
	let binary = '';
	const chunkSize = 0x8000;
	for (let i = 0; i < bytes.length; i += chunkSize) {
		const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
		binary += String.fromCharCode(...slice);
	}
	return btoa(binary);
}

export async function analyzeInsuranceProgramDocument(options: {
	bytes: Uint8Array;
	fileName: string;
	mimeType: string;
	documentCategory: string;
	clientName: string;
	industrySlug: string;
	jurisdiction: string;
	existingEngagementDocs?: Array<{ fileName: string; documentCategory: string }>;
	env?: ProviderEnv & { DOC_PARSER_URL?: string; DOC_PARSER_TOKEN?: string };
	db?: Database | null;
	engagementId?: string;
	dataProcessingPolicy?: DataProcessingPolicy;
	fallbackPolicy?: FallbackPolicy;
}): Promise<{
	analysis: InsuranceProgramExtractionResult;
	provider: string;
	model: string;
	pageCount: number | null;
	estimatedCostUsd: number;
	fallbackEvent: FallbackEvent;
}> {
	const containerParsed = await parseDocumentViaContainer({
		bytes: options.bytes,
		fileName: options.fileName,
		mimeType: options.mimeType,
		parserUrl: options.env?.DOC_PARSER_URL,
		parserToken: options.env?.DOC_PARSER_TOKEN
	});

	const attachments: FileAttachmentInput[] = [];
	let documentTextBlock = '';
	const pageCount = containerParsed?.pageCount ?? null;

	if (containerParsed?.pagesText) {
		documentTextBlock = wrapUntrustedDocumentContent(options.fileName, containerParsed.pagesText);
	} else if (options.mimeType === 'application/pdf' || options.fileName.toLowerCase().endsWith('.pdf')) {
		attachments.push({
			fileName: options.fileName,
			mimeType: 'application/pdf',
			base64Data: bytesToBase64(options.bytes)
		});
		documentTextBlock = `PDF document attached natively as "${options.fileName}". Cite exact page numbers (e.g., "Page 1", "Page 3-4") for every extracted provision.`;
	} else {
		const text = extractReadableText(options.bytes, options.fileName, options.mimeType);
		if (!text || text.trim().length < 10) {
			throw new Error(`No readable text could be extracted from "${options.fileName}".`);
		}
		documentTextBlock = wrapUntrustedDocumentContent(options.fileName, text);
	}

	const agentConfig = await resolveAgentConfig(options.db ?? null, 'insurance_coverage', options.env);
	if (!agentConfig.enabled) {
		throw new Error('Insurance Coverage Agent is currently disabled in Agent Configuration.');
	}

	const categoryGuidance: Record<string, string> = {
		policy:
			'CATEGORY FOCUS (policy): Always provide a 1-sentence non-empty `executiveSummary`. Populate `policies` (every policy declared in this PDF), `endorsements` if embedded, and `missingInformation` for any blank/missing pages or fields (e.g., missing schedule pages or blank retroactive dates). For multi-line PACKAGE policies (e.g., Contractors Equipment & Commercial Property under one policy number), emit ONE separate policy entry per distinct coverage line with its allocated line premium (`premiumAllocationType: "coverage_allocated"`); if only a combined package total is shown with no breakdown, set `premiumAllocationType: "package_total"` and do NOT also duplicate the combined amount across separate lines. Leave `historicalPremiums` and `historicalExposures` as `[]`. Format `sourcePageRef` strictly as `"Page N"`.',
		endorsement:
			'CATEGORY FOCUS (endorsement): Always provide a 1-sentence non-empty `executiveSummary`. Populate `endorsements` (one item per endorsement with endorsementNumber, policyNumber, lineOfBusiness, effectiveDate, modifiesField, priorValue, newValue) and `missingInformation`. Leave `policies`, `historicalPremiums`, `historicalExposures`, and `programWideFindings` as `[]`.',
		premium_history:
			'CATEGORY FOCUS (premium_history): Always provide a 1-sentence non-empty `executiveSummary`. Populate `historicalPremiums` (one item per Policy Year × Line of Business cell; use `amount: null` if marked [MISSING]/[NOT PROVIDED]) and `missingInformation` for any missing cells. Leave `policies`, `endorsements`, `historicalExposures`, and `programWideFindings` as `[]`.',
		exposure_schedule:
			'CATEGORY FOCUS (exposure_schedule): Always provide a 1-sentence non-empty `executiveSummary`. Populate `historicalExposures` (revenue, payroll, employees, vehicles, equipment_tiv, property_tiv per policy year; use `value: null` if marked [MISSING]/[NOT PROVIDED]) and `missingInformation` for any missing cells. Leave `policies`, `endorsements`, `historicalPremiums`, and `programWideFindings` as `[]`.',
		financial_statement:
			'CATEGORY FOCUS (financial_statement): Always provide a 1-sentence non-empty `executiveSummary`. Populate `historicalExposures` for revenue if helpful, `programWideFindings` for material capital/surety/collateral constraints, and `missingInformation` only for truly missing financial items. Leave `policies`, `endorsements`, and `historicalPremiums` as `[]`.',
		quotation:
			'CATEGORY FOCUS (quotation / broker submission): Always provide a 1-sentence non-empty `executiveSummary`. Populate `policies` with the broker-stated lineOfBusiness, carrierName, annualPremium, and ONE concise primary coverage item (limitAmount, deductibleAmount) per line so reconciliation can cross-check against policy declarations. Keep `provisions`, `namedInsureds`, `exposures`, `endorsements`, `historicalPremiums`, `historicalExposures`, and `programWideFindings` as `[]`.'
	};

	const systemPrompt = [
		agentConfig.systemPrompt,
		'CRITICAL RULES:',
		'1. NEVER invent policy numbers, premiums, limits, deductibles, exclusions, historical figures, or claims. Use null when a numeric figure is absent or marked [MISSING]/[NOT PROVIDED].',
		'2. Distinguish VERIFIED_PROVISION (explicitly stated in the document with a verbatim excerpt and page reference) from AI_INTERPRETATION and NEEDS_BROKER_REVIEW.',
		'3. Explicitly flag missing/redacted/blank data inside THIS document (e.g. missing pages, blank retroactive dates, [MISSING] cells) in `missingInformation` with non-empty category, question, rationale, and priority.',
		'4. Do NOT ask for document types that are already listed in the Uploaded Engagement Document Inventory unless specific values inside THIS document are missing or incomplete.',
		'5. Keep `sourceExcerpt` concise (under 140 characters) so JSON output remains compact and valid.',
		categoryGuidance[options.documentCategory] || ''
	]
		.filter(Boolean)
		.join('\n');

	const inventoryLines =
		options.existingEngagementDocs && options.existingEngagementDocs.length > 0
			? [
					'Uploaded Engagement Document Inventory (already on file):',
					...options.existingEngagementDocs.map((d) => `- ${d.fileName} (${d.documentCategory})`),
					''
				]
			: [];

	const userPrompt = [
		`Client: ${options.clientName}`,
		`Industry: ${options.industrySlug} | Jurisdiction: ${options.jurisdiction}`,
		`Document Category: ${options.documentCategory}`,
		`File Name: ${options.fileName} (${options.mimeType})${pageCount ? ` | Total Pages: ${pageCount}` : ''}`,
		'',
		...inventoryLines,
		documentTextBlock
	].join('\n');

	const completion = await runStructuredCompletion<InsuranceProgramExtractionResult>({
		taskTier: agentConfig.taskTier,
		systemPrompt,
		userPrompt,
		jsonSchema: INSURANCE_PROGRAM_JSON_SCHEMA,
		attachments,
		routeOverride: {
			provider: agentConfig.provider,
			model: agentConfig.model,
			reasoningEffort: agentConfig.reasoningEffort
		},
		env: options.env,
		db: options.db,
		engagementId: options.engagementId,
		validate: (data) => validateInsuranceProgramOutput(data, { pageCount }),
		maxRepairRetries: 1,
		dataProcessingPolicy: options.dataProcessingPolicy,
		fallbackPolicy: options.fallbackPolicy
	});

	return {
		analysis: completion.data,
		provider: completion.provider,
		model: completion.model,
		pageCount,
		estimatedCostUsd: completion.estimatedCostUsd,
		fallbackEvent: completion.fallbackEvent
	};
}
