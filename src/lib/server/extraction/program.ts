import type { Database } from '$lib/server/db';
import type { VerificationStatus, ProvisionType } from '$lib/server/db/schema';
import {
	runStructuredCompletion,
	wrapUntrustedDocumentContent,
	type FileAttachmentInput,
	type ProviderEnv
} from '$lib/server/ai/router';
import { resolveAgentConfig } from '$lib/server/agents/registry';
import { extractReadableText } from './audit';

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

export interface ExtractedPolicyProgramItem {
	carrierName: string;
	policyNumber: string;
	lineOfBusiness: string;
	policyPeriodStart: string;
	policyPeriodEnd: string;
	annualPremium: number | null;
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

export interface ExtractedMissingInfoItem {
	category: string;
	question: string;
	rationale: string;
	priority: 'Required' | 'Recommended' | 'Optional';
}

export interface InsuranceProgramExtractionResult {
	executiveSummary: string;
	policies: ExtractedPolicyProgramItem[];
	programWideFindings: ExtractedProvisionItem[];
	missingInformation: ExtractedMissingInfoItem[];
}

export const INSURANCE_PROGRAM_JSON_SCHEMA = {
	name: 'insurance_program_analysis',
	strict: true,
	schema: {
		type: 'object',
		additionalProperties: false,
		required: ['executiveSummary', 'policies', 'programWideFindings', 'missingInformation'],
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

async function tryParseViaContainer(options: {
	bytes: Uint8Array;
	fileName: string;
	mimeType: string;
	parserUrl?: string;
	parserToken?: string;
}): Promise<{ pageCount: number; pagesText: string } | null> {
	if (!options.parserUrl) return null;
	try {
		const formData = new FormData();
		const blobBytes = new Uint8Array(options.bytes);
		formData.append('file', new Blob([blobBytes], { type: options.mimeType }), options.fileName);

		const headers: Record<string, string> = {};
		if (options.parserToken) {
			headers['Authorization'] = `Bearer ${options.parserToken}`;
		}

		const res = await fetch(`${options.parserUrl.replace(/\/+$/, '')}/parse`, {
			method: 'POST',
			headers,
			body: formData
		});
		if (!res.ok) return null;

		const parsed: any = await res.json();
		const pages = Array.isArray(parsed?.pages) ? parsed.pages : [];
		const pagesText = pages
			.map((p: any) => `[Page ${p.page_number}]\n${p.text || ''}`)
			.join('\n\n')
			.slice(0, 60000);

		return {
			pageCount: Number(parsed?.page_count || pages.length || 1),
			pagesText
		};
	} catch (err) {
		console.warn('[Container Doc Parser Fallback]', err);
		return null;
	}
}

export async function analyzeInsuranceProgramDocument(options: {
	bytes: Uint8Array;
	fileName: string;
	mimeType: string;
	documentCategory: string;
	clientName: string;
	industrySlug: string;
	jurisdiction: string;
	env?: ProviderEnv & { DOC_PARSER_URL?: string; DOC_PARSER_TOKEN?: string };
	db?: Database | null;
	engagementId?: string;
}): Promise<{
	analysis: InsuranceProgramExtractionResult;
	provider: string;
	model: string;
	pageCount: number | null;
}> {
	const containerParsed = await tryParseViaContainer({
		bytes: options.bytes,
		fileName: options.fileName,
		mimeType: options.mimeType,
		parserUrl: options.env?.DOC_PARSER_URL,
		parserToken: options.env?.DOC_PARSER_TOKEN
	});

	const attachments: FileAttachmentInput[] = [];
	let documentTextBlock = '';

	if (containerParsed?.pagesText) {
		documentTextBlock = wrapUntrustedDocumentContent(options.fileName, containerParsed.pagesText);
	} else if (options.mimeType === 'application/pdf' || options.fileName.toLowerCase().endsWith('.pdf')) {
		// Native PDF input supported directly by OpenAI Responses API & Gemini
		attachments.push({
			fileName: options.fileName,
			mimeType: 'application/pdf',
			base64Data: bytesToBase64(options.bytes)
		});
		documentTextBlock = `PDF document attached natively as "${options.fileName}". Cite exact page numbers (e.g., "Page 1", "Page 3-4") for every extracted provision.`;
	} else {
		const text = extractReadableText(options.bytes, options.fileName, options.mimeType);
		documentTextBlock = wrapUntrustedDocumentContent(options.fileName, text);
	}

	const agentConfig = await resolveAgentConfig(options.db ?? null, 'insurance_coverage', options.env);
	if (!agentConfig.enabled) {
		throw new Error('Insurance Coverage Agent is currently disabled in Agent Configuration.');
	}

	const systemPrompt = [
		agentConfig.systemPrompt,
		'CRITICAL RULES:',
		'1. NEVER invent policy numbers, premiums, limits, deductibles, exclusions, or claims. Use null when a numeric figure is absent.',
		'2. Distinguish VERIFIED_PROVISION (explicitly stated in the document with a verbatim excerpt and page reference) from AI_INTERPRETATION (inferred gap, overlap, or risk implication) and NEEDS_BROKER_REVIEW (ambiguous or incomplete clause).',
		'3. Identify potential coverage gaps, overlapping coverages, restrictive endorsements, claims-reporting conditions, and existing risk financing arrangements.',
		'4. Populate missingInformation with concise, high-value follow-up questions only for data truly missing from the uploaded document (e.g., 5-year loss runs, exposure schedules, underlying policy wordings).'
	].join('\n');

	const userPrompt = [
		`Client: ${options.clientName}`,
		`Industry: ${options.industrySlug} | Jurisdiction: ${options.jurisdiction}`,
		`Document Category: ${options.documentCategory}`,
		`File Name: ${options.fileName} (${options.mimeType})`,
		'',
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
		engagementId: options.engagementId
	});

	return {
		analysis: completion.data,
		provider: completion.provider,
		model: completion.model,
		pageCount: containerParsed?.pageCount ?? null
	};
}
