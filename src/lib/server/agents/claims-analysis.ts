import type { Database } from '$lib/server/db';
import {
	wrapUntrustedDocumentContent,
	type FileAttachmentInput,
	type ProviderEnv
} from '$lib/server/ai/router';
import { executeAgentTask } from './registry';
import {
	normalizeLineOfBusiness,
	parseLossRunCsvWithDiagnostics,
	type NormalizedClaimInput
} from '$lib/server/analytics/claims';
import { extractReadableText } from '$lib/server/extraction/audit';
import { parseDocumentViaContainer } from '$lib/server/extraction/parser-client';
import { validateLossRunExtractionOutput } from './validation';

export interface LossRunExtractionOutput {
	carrierName: string;
	valuationDate: string;
	policyPeriodStart: string;
	policyPeriodEnd: string;
	lineOfBusiness: string;
	isAggregateSummaryOnly: boolean;
	dataQualityNotes: string;
	claims: Array<{
		claimNumber: string;
		policyYear: number | null;
		lossDate: string;
		reportDate: string;
		lineOfBusiness: string;
		claimStatus: 'Open' | 'Closed' | 'Reopened' | 'Unknown';
		paidLoss: number;
		outstandingReserve: number;
		lae: number;
		incurredLoss: number;
		recoveries: number;
		deductibleAmount: number | null;
		exposureBasis: string;
		description: string;
		sourcePageRef: string;
		sourceExcerpt: string;
	}>;
}

export const LOSS_RUN_EXTRACTION_SCHEMA = {
	name: 'loss_run_claim_normalization',
	strict: true,
	schema: {
		type: 'object',
		additionalProperties: false,
		required: [
			'carrierName',
			'valuationDate',
			'policyPeriodStart',
			'policyPeriodEnd',
			'lineOfBusiness',
			'isAggregateSummaryOnly',
			'dataQualityNotes',
			'claims'
		],
		properties: {
			carrierName: { type: 'string' },
			valuationDate: { type: 'string' },
			policyPeriodStart: { type: 'string' },
			policyPeriodEnd: { type: 'string' },
			lineOfBusiness: { type: 'string' },
			isAggregateSummaryOnly: { type: 'boolean' },
			dataQualityNotes: { type: 'string' },
			claims: {
				type: 'array',
				items: {
					type: 'object',
					additionalProperties: false,
					required: [
						'claimNumber',
						'policyYear',
						'lossDate',
						'reportDate',
						'lineOfBusiness',
						'claimStatus',
						'paidLoss',
						'outstandingReserve',
						'lae',
						'incurredLoss',
						'recoveries',
						'deductibleAmount',
						'exposureBasis',
						'description',
						'sourcePageRef',
						'sourceExcerpt'
					],
					properties: {
						claimNumber: { type: 'string' },
						policyYear: { type: ['integer', 'null'] },
						lossDate: { type: 'string' },
						reportDate: { type: 'string' },
						lineOfBusiness: { type: 'string' },
						claimStatus: { type: 'string', enum: ['Open', 'Closed', 'Reopened', 'Unknown'] },
						paidLoss: { type: 'number' },
						outstandingReserve: { type: 'number' },
						lae: { type: 'number' },
						incurredLoss: { type: 'number' },
						recoveries: { type: 'number' },
						deductibleAmount: { type: ['number', 'null'] },
						exposureBasis: { type: 'string' },
						description: { type: 'string' },
						sourcePageRef: { type: 'string' },
						sourceExcerpt: { type: 'string' }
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

export async function runClaimsAnalysisAgent(options: {
	db: Database | null;
	env?: ProviderEnv & { DOC_PARSER_URL?: string; DOC_PARSER_TOKEN?: string };
	runId: string;
	engagementId: string;
	bytes: Uint8Array;
	fileName: string;
	mimeType: string;
}): Promise<{
	carrierName: string;
	valuationDate: string | null;
	policyPeriodStart: string | null;
	policyPeriodEnd: string | null;
	lineOfBusiness: string;
	isAggregateSummaryOnly: boolean;
	pageCount: number | null;
	dataQualityNotes: string;
	claims: NormalizedClaimInput[];
	method: 'deterministic_csv' | 'ai_agent';
	modelUsed: string;
}> {
	const lower = options.fileName.toLowerCase();

	// Prefer 100% deterministic parsing for CSV loss runs (zero LLM risk on tabular numbers)
	if (lower.endsWith('.csv') || options.mimeType.includes('csv')) {
		const csvText = new TextDecoder('utf-8', { fatal: false }).decode(options.bytes);
		const diag = parseLossRunCsvWithDiagnostics(csvText);
		const notesParts = [
			`Parsed ${diag.claims.length} claim row(s) deterministically from CSV without LLM inference.`
		];
		if (diag.warnings.length > 0) {
			notesParts.push(`Parser warnings: ${diag.warnings.join(' | ')}`);
		}
		return {
			carrierName: 'CSV Loss Run',
			valuationDate: diag.claims.find((c) => c.valuationDate)?.valuationDate ?? null,
			policyPeriodStart: null,
			policyPeriodEnd: null,
			lineOfBusiness: diag.claims[0]?.lineOfBusiness || 'Commercial Lines',
			isAggregateSummaryOnly: false,
			pageCount: 1,
			dataQualityNotes: notesParts.join(' '),
			claims: diag.claims,
			method: 'deterministic_csv',
			modelUsed: 'deterministic/csv-parser-v2'
		};
	}

	const isPdf = lower.endsWith('.pdf') || options.mimeType === 'application/pdf';
	const containerParsed = await parseDocumentViaContainer({
		bytes: options.bytes,
		fileName: options.fileName,
		mimeType: options.mimeType,
		parserUrl: options.env?.DOC_PARSER_URL,
		parserToken: options.env?.DOC_PARSER_TOKEN
	});

	const attachments: FileAttachmentInput[] = [];
	let docBlock = '';
	let parsedSourceText: string | null = null;
	let pageCount: number | null = null;

	if (containerParsed?.pagesText && containerParsed.pagesText.trim().length > 0) {
		parsedSourceText = containerParsed.pagesText;
		pageCount = containerParsed.pageCount;
		docBlock = wrapUntrustedDocumentContent(options.fileName, containerParsed.pagesText);
	} else if (isPdf) {
		// Pass PDF natively ONLY to providers that support binary attachments (router.ts rejects unsupported providers)
		attachments.push({
			fileName: options.fileName,
			mimeType: 'application/pdf',
			base64Data: bytesToBase64(options.bytes)
		});
		docBlock = `Loss run PDF attached natively as "${options.fileName}". Extract every individual claim row with exact page numbers and verbatim source excerpts.`;
	} else {
		const text = extractReadableText(options.bytes, options.fileName, options.mimeType);
		if (!text || text.trim().length < 10) {
			throw new Error(`No readable text could be extracted from "${options.fileName}".`);
		}
		parsedSourceText = text;
		pageCount = 1;
		docBlock = wrapUntrustedDocumentContent(options.fileName, text);
	}

	const result = await executeAgentTask<LossRunExtractionOutput>({
		db: options.db,
		env: options.env,
		agentId: 'claims_analysis',
		runId: options.runId,
		engagementId: options.engagementId,
		userPrompt: [
			`Extract and normalize ONLY explicitly listed individual claim rows from loss run file: ${options.fileName}.`,
			pageCount ? `This document has exactly ${pageCount} page(s). Every sourcePageRef MUST be between Page 1 and Page ${pageCount}.` : '',
			'CRITICAL EVIDENCE RULES:',
			'1. NEVER invent claims, claim numbers, dates, or dollar figures.',
			'2. Distinguish aggregate policy-year summary tables from individual claim rows. NEVER convert an aggregate summary row into individual claims. If the document only contains aggregate summaries and no individual claim rows, set isAggregateSummaryOnly=true and return claims=[].',
			'3. For every individual claim extracted, copy the exact claimNumber, exact page number (sourcePageRef), and a verbatim snippet from the document row (sourceExcerpt).',
			'4. Exclude total/subtotal rows from the claims array.',
			'',
			docBlock
		]
			.filter(Boolean)
			.join('\n'),
		jsonSchema: LOSS_RUN_EXTRACTION_SCHEMA,
		attachments,
		validate: (data) =>
			validateLossRunExtractionOutput(data, {
				pageCount,
				sourceText: parsedSourceText
			}),
		maxRepairRetries: 1
	});

	const normalizedClaims: NormalizedClaimInput[] = (result.data.claims || []).map((c) => {
		const rawLob = c.lineOfBusiness || result.data.lineOfBusiness || 'Unknown';
		const normLob = normalizeLineOfBusiness(rawLob);
		return {
			claimNumber: c.claimNumber || null,
			carrierName: result.data.carrierName || null,
			valuationDate: result.data.valuationDate || null,
			policyYear: c.policyYear,
			lossDate: c.lossDate || null,
			reportDate: c.reportDate || null,
			lineOfBusiness: normLob.recognized ? normLob.canonical : rawLob,
			originalLineOfBusiness: rawLob,
			claimStatus: c.claimStatus || 'Unknown',
			paidLoss: Math.max(0, Number(c.paidLoss) || 0),
			outstandingReserve: Math.max(0, Number(c.outstandingReserve) || 0),
			lae: Math.max(0, Number(c.lae) || 0),
			incurredLoss: Math.max(0, Number(c.incurredLoss) || 0),
			recoveries: Math.max(0, Number(c.recoveries) || 0),
			deductibleAmount: c.deductibleAmount,
			exposureBasis: c.exposureBasis || null,
			description: c.description || null,
			sourcePageRef: c.sourcePageRef || null,
			sourceExcerpt: c.sourceExcerpt || null
		};
	});

	return {
		carrierName: result.data.carrierName || 'Unknown Carrier',
		valuationDate: result.data.valuationDate || null,
		policyPeriodStart: result.data.policyPeriodStart || null,
		policyPeriodEnd: result.data.policyPeriodEnd || null,
		lineOfBusiness: result.data.lineOfBusiness || 'Commercial Lines',
		isAggregateSummaryOnly: Boolean(result.data.isAggregateSummaryOnly),
		pageCount,
		dataQualityNotes: result.data.dataQualityNotes || '',
		claims: normalizedClaims,
		method: 'ai_agent',
		modelUsed: `${result.config.provider}/${result.config.model} (${result.config.promptVersion})`
	};
}
