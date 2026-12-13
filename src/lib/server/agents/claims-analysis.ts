import type { Database } from '$lib/server/db';
import {
	wrapUntrustedDocumentContent,
	type FileAttachmentInput,
	type ProviderEnv
} from '$lib/server/ai/router';
import { executeAgentTask } from './registry';
import {
	parseLossRunCsv,
	type NormalizedClaimInput
} from '$lib/server/analytics/claims';
import { extractReadableText } from '$lib/server/extraction/audit';

export interface LossRunExtractionOutput {
	carrierName: string;
	valuationDate: string;
	policyPeriodStart: string;
	policyPeriodEnd: string;
	lineOfBusiness: string;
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
			'dataQualityNotes',
			'claims'
		],
		properties: {
			carrierName: { type: 'string' },
			valuationDate: { type: 'string' },
			policyPeriodStart: { type: 'string' },
			policyPeriodEnd: { type: 'string' },
			lineOfBusiness: { type: 'string' },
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
						'sourcePageRef'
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
						sourcePageRef: { type: 'string' }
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
	env?: ProviderEnv;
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
	dataQualityNotes: string;
	claims: NormalizedClaimInput[];
	method: 'deterministic_csv' | 'ai_agent';
	modelUsed: string;
}> {
	const lower = options.fileName.toLowerCase();

	// Prefer 100% deterministic parsing for CSV loss runs (zero LLM risk on tabular numbers)
	if (lower.endsWith('.csv') || options.mimeType.includes('csv')) {
		const csvText = new TextDecoder('utf-8', { fatal: false }).decode(options.bytes);
		const parsedClaims = parseLossRunCsv(csvText);
		return {
			carrierName: 'CSV Loss Run',
			valuationDate: null,
			policyPeriodStart: null,
			policyPeriodEnd: null,
			lineOfBusiness: parsedClaims[0]?.lineOfBusiness || 'Commercial Lines',
			dataQualityNotes: `Parsed ${parsedClaims.length} claim row(s) deterministically from CSV without LLM inference.`,
			claims: parsedClaims,
			method: 'deterministic_csv',
			modelUsed: 'deterministic/csv-parser-v1'
		};
	}

	const attachments: FileAttachmentInput[] = [];
	let docBlock = '';
	if (lower.endsWith('.pdf') || options.mimeType === 'application/pdf') {
		attachments.push({
			fileName: options.fileName,
			mimeType: 'application/pdf',
			base64Data: bytesToBase64(options.bytes)
		});
		docBlock = `Loss run PDF attached natively as "${options.fileName}". Extract every individual claim row and cite exact page numbers.`;
	} else {
		const text = extractReadableText(options.bytes, options.fileName, options.mimeType);
		docBlock = wrapUntrustedDocumentContent(options.fileName, text);
	}

	const result = await executeAgentTask<LossRunExtractionOutput>({
		db: options.db,
		env: options.env,
		agentId: 'claims_analysis',
		runId: options.runId,
		engagementId: options.engagementId,
		userPrompt: [
			`Extract and normalize all individual claims from loss run file: ${options.fileName}.`,
			'Do NOT invent missing claims or dollar figures. Exclude total/subtotal rows.',
			'',
			docBlock
		].join('\n'),
		jsonSchema: LOSS_RUN_EXTRACTION_SCHEMA,
		attachments
	});

	const normalizedClaims: NormalizedClaimInput[] = (result.data.claims || []).map((c) => ({
		claimNumber: c.claimNumber || null,
		policyYear: c.policyYear,
		lossDate: c.lossDate || null,
		reportDate: c.reportDate || null,
		lineOfBusiness: c.lineOfBusiness || result.data.lineOfBusiness || 'Commercial Lines',
		claimStatus: c.claimStatus || 'Unknown',
		paidLoss: Math.max(0, Number(c.paidLoss) || 0),
		outstandingReserve: Math.max(0, Number(c.outstandingReserve) || 0),
		lae: Math.max(0, Number(c.lae) || 0),
		incurredLoss: Math.max(0, Number(c.incurredLoss) || 0),
		recoveries: Math.max(0, Number(c.recoveries) || 0),
		deductibleAmount: c.deductibleAmount,
		exposureBasis: c.exposureBasis || null,
		description: c.description || null,
		sourcePageRef: c.sourcePageRef || null
	}));

	return {
		carrierName: result.data.carrierName || 'Unknown Carrier',
		valuationDate: result.data.valuationDate || null,
		policyPeriodStart: result.data.policyPeriodStart || null,
		policyPeriodEnd: result.data.policyPeriodEnd || null,
		lineOfBusiness: result.data.lineOfBusiness || 'Commercial Lines',
		dataQualityNotes: result.data.dataQualityNotes || '',
		claims: normalizedClaims,
		method: 'ai_agent',
		modelUsed: `${result.config.provider}/${result.config.model} (${result.config.promptVersion})`
	};
}
