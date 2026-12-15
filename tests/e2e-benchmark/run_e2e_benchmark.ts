/**
 * CaptiveStack End-to-End Captive Suitability Benchmark Runner (Remediated Workflow)
 *
 * Executes the ACTUAL CaptiveStack production workflow functions in a completely
 * isolated local SQLite (node:sqlite) + in-memory R2 test environment.
 * NEVER touches production D1, production R2, or production client records.
 * NEVER modifies the original synthetic datasets or ground-truth files.
 *
 * Usage:
 *   npx tsx tests/e2e-benchmark/run_e2e_benchmark.ts --variant both --out-dir results/remediated
 *   npx tsx tests/e2e-benchmark/run_e2e_benchmark.ts --variant clean --model qwen3:8b --out-dir results/model-compare/qwen3-8b
 */

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { eq, desc } from 'drizzle-orm';
import type { D1Database } from '@cloudflare/workers-types';

import { getDb, type Database } from '../../src/lib/server/db/index';
import {
	agentConfigs,
	agentRuns,
	agentTasks,
	claims,
	claimsAnalysisSnapshots,
	clients,
	documentRecords,
	engagementDocuments,
	engagements,
	historicalExposures,
	historicalPremiums,
	insurancePolicies,
	lossRuns,
	missingInfoRequests,
	modelUsageLogs,
	organizations,
	policyEndorsements,
	policyProvisions,
	reconciliationConflicts,
	riskLayerAssessments,
	suitabilityDecisions,
	type DocumentCategory
} from '../../src/lib/server/db/schema';
import {
	isAllowedDocumentType,
	MAX_DOCUMENT_UPLOAD_BYTES
} from '../../src/lib/server/storage/signing';
import {
	selectModelRoute,
	type DataProcessingPolicy,
	type FallbackEvent,
	type FallbackPolicy,
	type ModelProvider,
	type ModelRouteSelection,
	type ProviderEnv
} from '../../src/lib/server/ai/router';
import { analyzeInsuranceProgramDocument } from '../../src/lib/server/extraction/program';
import { runClaimsAnalysisAgent } from '../../src/lib/server/agents/claims-analysis';
import {
	computeDeterministicClaimsAnalytics,
	type PremiumBasis
} from '../../src/lib/server/analytics/claims';
import { evaluateDataQualityGate } from '../../src/lib/server/analytics/data-quality-gate';
import {
	persistDocumentFindingsIdempotently,
	reconcileEngagementProgram
} from '../../src/lib/server/reconciliation/program';
import { runPreliminarySuitabilityOrchestration } from '../../src/lib/server/agents/lead-consultant';
import { generatePreliminarySuitabilityMarkdown } from '../../src/lib/server/reports/preliminary-suitability';

const REPO_ROOT = path.resolve(process.cwd());
const BENCHMARK_ROOT = path.join(REPO_ROOT, 'tests', 'e2e-benchmark');
const DRIZZLE_DIR = path.join(REPO_ROOT, 'drizzle');

function createIsolatedD1(): { d1: D1Database; sqlite: DatabaseSync } {
	const sqlite = new DatabaseSync(':memory:');
	sqlite.exec('PRAGMA foreign_keys = OFF;');

	const migrationFiles = fs
		.readdirSync(DRIZZLE_DIR)
		.filter((f) => f.endsWith('.sql'))
		.sort();

	for (const file of migrationFiles) {
		const sqlText = fs.readFileSync(path.join(DRIZZLE_DIR, file), 'utf-8');
		const statements = sqlText
			.split('--> statement-breakpoint')
			.map((s) => s.trim())
			.filter(Boolean);
		for (const stmt of statements) {
			try {
				sqlite.exec(stmt);
			} catch (err: any) {
				if (!String(err?.message || '').includes('duplicate column')) {
					throw new Error(`Migration ${file} failed on statement:\n${stmt}\nError: ${err?.message}`);
				}
			}
		}
	}

	const makePrepared = (query: string, boundParams: unknown[] = []) => ({
		bind(...params: unknown[]) {
			return makePrepared(query, params);
		},
		async all() {
			const stmt = sqlite.prepare(query);
			const rows = stmt.all(...(boundParams as any[]));
			return { results: rows, success: true, meta: {} };
		},
		async raw(options?: { columnNames?: boolean }) {
			const stmt = sqlite.prepare(query);
			const rows = stmt.all(...(boundParams as any[])) as Record<string, unknown>[];
			if (rows.length === 0) return [];
			const cols = Object.keys(rows[0]);
			const matrix = rows.map((r) => cols.map((c) => r[c]));
			return options?.columnNames ? [cols, ...matrix] : matrix;
		},
		async first(colName?: string) {
			const stmt = sqlite.prepare(query);
			const row = stmt.get(...(boundParams as any[])) as Record<string, unknown> | undefined;
			if (!row) return null;
			return colName ? row[colName] : row;
		},
		async run() {
			const stmt = sqlite.prepare(query);
			const info = stmt.run(...(boundParams as any[]));
			return { success: true, meta: { changes: Number(info.changes) }, results: [] };
		}
	});

	const d1 = {
		prepare(query: string) {
			return makePrepared(query);
		},
		async batch(statements: any[]) {
			const out = [];
			for (const s of statements) {
				out.push(await s.all());
			}
			return out;
		},
		async exec(query: string) {
			sqlite.exec(query);
			return { count: 1, duration: 0 };
		}
	} as unknown as D1Database;

	return { d1, sqlite };
}

interface BenchmarkEnv extends ProviderEnv {
	DOC_PARSER_URL?: string;
	DOC_PARSER_TOKEN?: string;
}

function buildRuntimeEnv(cliModel?: string, cliProvider?: ModelProvider): {
	env: BenchmarkEnv;
	activeProvider: ModelProvider;
	activeModel: string;
} {
	const docParserUrl = process.env.DOC_PARSER_URL || 'http://127.0.0.1:8789';
	if ((cliProvider === 'openai' || (!cliProvider && process.env.OPENAI_API_KEY)) && process.env.OPENAI_API_KEY) {
		return {
			env: { OPENAI_API_KEY: process.env.OPENAI_API_KEY, DOC_PARSER_URL: docParserUrl },
			activeProvider: 'openai',
			activeModel: cliModel || process.env.BENCHMARK_MODEL || 'gpt-6.3-astra'
		};
	}
	if ((cliProvider === 'gemini' || (!cliProvider && process.env.GEMINI_API_KEY)) && process.env.GEMINI_API_KEY) {
		return {
			env: { GEMINI_API_KEY: process.env.GEMINI_API_KEY, DOC_PARSER_URL: docParserUrl },
			activeProvider: 'gemini',
			activeModel: cliModel || process.env.BENCHMARK_MODEL || 'gemini-3.1-pro'
		};
	}
	return {
		env: {
			OLLAMA_BASE_URL: process.env.OLLAMA_BASE_URL || 'http://localhost:11434',
			DOC_PARSER_URL: docParserUrl
		},
		activeProvider: 'ollama',
		activeModel: cliModel || process.env.BENCHMARK_MODEL || 'qwen2.5:14b'
	};
}

interface ConfigPreset {
	id: string;
	label: string;
	extractionRoute: ModelRouteSelection;
	claimsRoute: ModelRouteSelection;
	structuringRoute: ModelRouteSelection;
	leadRoute: ModelRouteSelection;
	dataProcessingPolicy: DataProcessingPolicy;
	fallbackPolicy?: FallbackPolicy;
}

function resolveConfigPreset(configId: string, cliModel?: string, cliProvider?: ModelProvider): ConfigPreset {
	const ollama14b: ModelRouteSelection = { provider: 'ollama', model: 'qwen2.5:14b' };
	const ollama7b: ModelRouteSelection = { provider: 'ollama', model: 'qwen2.5:7b-instruct' };
	const openaiExtract: ModelRouteSelection = { provider: 'openai', model: 'gpt-6.1-terra', reasoningEffort: 'medium' };
	const openaiFrontier: ModelRouteSelection = { provider: 'openai', model: 'gpt-6.3-astra', reasoningEffort: 'high' };
	const geminiExtract: ModelRouteSelection = { provider: 'gemini', model: 'gemini-3.8-flash' };
	const geminiFrontier: ModelRouteSelection = { provider: 'gemini', model: 'gemini-3.8-flash' };

	if (configId === 'B') {
		return {
			id: 'B',
			label: 'Config B — OpenAI (gpt-6.1-terra extraction / gpt-6.3-astra reasoning)',
			extractionRoute: openaiExtract,
			claimsRoute: openaiExtract,
			structuringRoute: openaiFrontier,
			leadRoute: openaiFrontier,
			dataProcessingPolicy: { allowExternalProviders: true, allowedExternalProviders: ['openai'] }
		};
	}
	if (configId === 'C') {
		return {
			id: 'C',
			label: 'Config C — Gemini (gemini-3.8-flash extraction / gemini-3.1-pro reasoning)',
			extractionRoute: geminiExtract,
			claimsRoute: geminiExtract,
			structuringRoute: geminiFrontier,
			leadRoute: geminiFrontier,
			dataProcessingPolicy: { allowExternalProviders: true, allowedExternalProviders: ['gemini'] }
		};
	}
	if (configId === 'D') {
		const frontier = process.env.OPENAI_API_KEY ? openaiFrontier : geminiFrontier;
		return {
			id: 'D',
			label: `Config D — Hybrid (local qwen2.5:14b extraction / ${frontier.provider}/${frontier.model} reasoning)`,
			extractionRoute: ollama14b,
			claimsRoute: ollama14b,
			structuringRoute: frontier,
			leadRoute: frontier,
			dataProcessingPolicy: { allowExternalProviders: true, allowedExternalProviders: [frontier.provider] }
		};
	}
	if (configId === 'E') {
		const frontier = process.env.OPENAI_API_KEY ? openaiFrontier : geminiFrontier;
		return {
			id: 'E',
			label: `Config E — Hybrid + Frontier Fallback (local qwen2.5:14b -> ${frontier.provider}/${frontier.model})`,
			extractionRoute: ollama14b,
			claimsRoute: ollama14b,
			structuringRoute: frontier,
			leadRoute: frontier,
			dataProcessingPolicy: { allowExternalProviders: true, allowedExternalProviders: [frontier.provider] },
			fallbackPolicy: {
				enabled: true,
				fallbackRoute: frontier,
				triggers: ['invalid_structured_output', 'timeout', 'missing_required_fields', 'unsupported_citations']
			}
		};
	}
	if (configId === 'E-local') {
		return {
			id: 'E-local',
			label: 'Config E-Local — Local Hybrid + Bounded Fallback (qwen2.5:14b -> qwen2.5:7b-instruct fallback)',
			extractionRoute: ollama14b,
			claimsRoute: ollama14b,
			structuringRoute: ollama14b,
			leadRoute: ollama14b,
			dataProcessingPolicy: { allowExternalProviders: false },
			fallbackPolicy: {
				enabled: true,
				fallbackRoute: ollama7b,
				triggers: ['invalid_structured_output', 'timeout', 'missing_required_fields', 'unsupported_citations']
			}
		};
	}
	const route: ModelRouteSelection = {
		provider: cliProvider || 'ollama',
		model: cliModel || 'qwen2.5:14b'
	};
	return {
		id: 'A',
		label: `Config A — Local Qwen (${route.provider}/${route.model})`,
		extractionRoute: route,
		claimsRoute: route,
		structuringRoute: route,
		leadRoute: route,
		dataProcessingPolicy: { allowExternalProviders: false }
	};
}

async function seedIsolatedAgentConfigs(db: Database, preset: ConfigPreset) {
	const now = new Date().toISOString();
	const mapping: Array<[string, ModelRouteSelection]> = [
		['insurance_coverage', preset.extractionRoute],
		['claims_analysis', preset.claimsRoute],
		['captive_structuring', preset.structuringRoute],
		['lead_captive_consultant', preset.leadRoute]
	];
	for (const [agentId, r] of mapping) {
		await db.insert(agentConfigs).values({
			agentId,
			enabled: true,
			provider: r.provider,
			model: r.model,
			reasoningEffort: r.reasoningEffort ?? null,
			systemPromptOverride: null,
			promptVersion: 'v3-suitability-eval',
			notes: preset.label,
			updatedAt: now
		});
	}
}

async function runVariant(
	variant: 'clean' | 'challenging',
	outDir: string,
	configId: string,
	cliModel?: string,
	cliProvider?: ModelProvider
) {
	const startedAt = Date.now();
	const preset = resolveConfigPreset(configId, cliModel, cliProvider);
	console.log(`\n============================================================`);
	console.log(`Running E2E Benchmark — ${preset.label} | Variant: ${variant.toUpperCase()}`);
	console.log(`============================================================`);

	const { d1, sqlite } = createIsolatedD1();
	const db = getDb(d1);
	const env: BenchmarkEnv = {
		OPENAI_API_KEY: process.env.OPENAI_API_KEY,
		GEMINI_API_KEY: process.env.GEMINI_API_KEY,
		ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
		OLLAMA_BASE_URL: process.env.OLLAMA_BASE_URL || 'http://localhost:11434',
		DOC_PARSER_URL: process.env.DOC_PARSER_URL || 'http://127.0.0.1:8789'
	};
	const activeProvider = preset.leadRoute.provider;
	const activeModel = preset.leadRoute.model;
	const fallbackEvents: FallbackEvent[] = [];
	let totalEstimatedCostUsd = 0;

	const defaultOllamaRoute = selectModelRoute('orchestrator', {
		OLLAMA_BASE_URL: env.OLLAMA_BASE_URL || 'http://localhost:11434'
	});
	let docParserHealthy = false;
	try {
		const h = await fetch(`${env.DOC_PARSER_URL}/health`);
		docParserHealthy = h.ok;
	} catch {
		docParserHealthy = false;
	}
	console.log(`Config: ${preset.id} | Doc Parser Healthy: ${docParserHealthy}`);

	await seedIsolatedAgentConfigs(db, preset);

	// Step 1: Create synthetic organization, client, and engagement
	const stepTimings: Record<string, number> = {};
	const t1 = Date.now();
	const orgId = crypto.randomUUID();
	const clientId = crypto.randomUUID();
	const engagementId = crypto.randomUUID();
	const now = new Date().toISOString();

	await db.insert(organizations).values({
		id: orgId,
		name: 'CaptiveStack Benchmark Org (Isolated)',
		organizationType: 'consultant',
		industrySlug: 'contractors',
		jurisdiction: 'BC',
		createdAt: now
	});

	await db.insert(clients).values({
		id: clientId,
		organizationId: orgId,
		name: 'Pacific Ridge Civil Infrastructure Ltd.',
		industrySlug: 'contractors',
		jurisdiction: 'BC',
		primaryContactName: 'Claire Henderson, CPA, CFO (Synthetic)',
		primaryContactEmail: 'c.henderson@pacificridgecivil.synthetic.test',
		createdAt: now,
		updatedAt: now
	});

	await db.insert(engagements).values({
		id: engagementId,
		organizationId: orgId,
		clientId,
		title: `Pacific Ridge Civil — Remediated Captive Suitability (${variant})`,
		status: 'Intake',
		summaryNotes: `Isolated remediated E2E benchmark run for ${variant} dataset.`,
		createdAt: now,
		updatedAt: now
	});
	stepTimings.step1_create_engagement_ms = Date.now() - t1;
	console.log(`[Step 1] Created isolated engagement ${engagementId}`);

	// Step 2: Upload all synthetic documents
	const t2 = Date.now();
	const docsDir = path.join(BENCHMARK_ROOT, 'documents', variant);
	const manifest: Array<{ file: string; category: DocumentCategory; mime: string; pages: number }> =
		JSON.parse(fs.readFileSync(path.join(docsDir, 'manifest.json'), 'utf-8'));

	const inMemoryR2 = new Map<string, Uint8Array>();
	const uploadedDocs: Array<{
		id: string;
		fileName: string;
		category: DocumentCategory;
		mimeType: string;
		blobKey: string;
		sizeBytes: number;
	}> = [];

	for (const item of manifest) {
		const fullPath = path.join(docsDir, item.file);
		const bytes = new Uint8Array(fs.readFileSync(fullPath));
		if (!isAllowedDocumentType(item.file, item.mime)) {
			throw new Error(`Upload rejected by isAllowedDocumentType: ${item.file}`);
		}
		if (bytes.byteLength > MAX_DOCUMENT_UPLOAD_BYTES) {
			throw new Error(`Upload exceeds MAX_DOCUMENT_UPLOAD_BYTES: ${item.file}`);
		}
		const docRecordId = crypto.randomUUID();
		const engDocId = crypto.randomUUID();
		const blobKey = `orgs/${orgId}/engagements/${engagementId}/${docRecordId}_${item.file}`;
		inMemoryR2.set(blobKey, bytes);

		await db.insert(documentRecords).values({
			id: docRecordId,
			organizationId: orgId,
			parentEntityType: 'Project',
			parentId: engagementId,
			fileName: item.file,
			blobKey,
			fileType: item.mime,
			status: 'Verified',
			createdAt: now
		});

		await db.insert(engagementDocuments).values({
			id: engDocId,
			organizationId: orgId,
			engagementId,
			documentRecordId: docRecordId,
			documentCategory: item.category,
			fileName: item.file,
			fileType: item.mime,
			blobKey,
			parseStatus: 'Pending',
			createdAt: now
		});

		uploadedDocs.push({
			id: engDocId,
			fileName: item.file,
			category: item.category,
			mimeType: item.mime,
			blobKey,
			sizeBytes: bytes.byteLength
		});
	}
	stepTimings.step2_upload_documents_ms = Date.now() - t2;
	console.log(`[Step 2] Uploaded ${uploadedDocs.length} documents to isolated R2 & DB`);

	// Step 3: Extract insurance program documents (idempotent findings + reconciliation)
	const t3 = Date.now();
	const programDocResults: Array<Record<string, unknown>> = [];
	const programDocs = uploadedDocs.filter((d) => d.category !== 'loss_run');
	const docInventory = uploadedDocs.map((d) => ({
		fileName: d.fileName,
		documentCategory: d.category
	}));

	for (const doc of programDocs) {
		const docStart = Date.now();
		console.log(`  [Step 3] Analyzing ${doc.fileName} (${doc.category})...`);
		const bytes = inMemoryR2.get(doc.blobKey)!;
		try {
			const result = await analyzeInsuranceProgramDocument({
				bytes,
				fileName: doc.fileName,
				mimeType: doc.mimeType,
				documentCategory: doc.category,
				clientName: 'Pacific Ridge Civil Infrastructure Ltd.',
				industrySlug: 'contractors',
				jurisdiction: 'BC',
				existingEngagementDocs: docInventory,
				env,
				db,
				engagementId,
				dataProcessingPolicy: preset.dataProcessingPolicy,
				fallbackPolicy: preset.fallbackPolicy
			});
			totalEstimatedCostUsd += result.estimatedCostUsd;
			if (result.fallbackEvent.triggered) {
				fallbackEvents.push(result.fallbackEvent);
				console.log(
					`    [FALLBACK] ${result.fallbackEvent.originatingModel} -> ${result.fallbackEvent.fallbackModel} (trigger: ${result.fallbackEvent.triggerReason})`
				);
			}

			await persistDocumentFindingsIdempotently({
				db,
				engagementId,
				sourceDocumentId: doc.id,
				documentCategory: doc.category,
				provider: result.provider,
				model: result.model,
				pageCount: result.pageCount,
				analysis: result.analysis
			});

			await db
				.update(engagementDocuments)
				.set({
					parseStatus: 'Parsed',
					pageCount: result.pageCount,
					extractedSummary: result.analysis.executiveSummary
				})
				.where(eq(engagementDocuments.id, doc.id));

			programDocResults.push({
				fileName: doc.fileName,
				category: doc.category,
				status: 'Success',
				durationMs: Date.now() - docStart,
				provider: result.provider,
				model: result.model,
				pageCount: result.pageCount,
				policiesExtracted: (result.analysis.policies || []).length,
				endorsementsExtracted: (result.analysis.endorsements || []).length,
				historicalPremiumsExtracted: (result.analysis.historicalPremiums || []).length,
				historicalExposuresExtracted: (result.analysis.historicalExposures || []).length,
				missingInfoCount: (result.analysis.missingInformation || []).length
			});
			console.log(
				`    -> OK (${Date.now() - docStart}ms): pol=${(result.analysis.policies || []).length} end=${(result.analysis.endorsements || []).length} hPrem=${(result.analysis.historicalPremiums || []).length} hExp=${(result.analysis.historicalExposures || []).length} miss=${(result.analysis.missingInformation || []).length}`
			);
		} catch (err: any) {
			await db
				.update(engagementDocuments)
				.set({ parseStatus: 'Failed' })
				.where(eq(engagementDocuments.id, doc.id));
			programDocResults.push({
				fileName: doc.fileName,
				category: doc.category,
				status: 'Failed',
				durationMs: Date.now() - docStart,
				error: err?.message || String(err)
			});
			console.log(`    -> FAILED (${Date.now() - docStart}ms): ${err?.message}`);
		}
	}

	// Step 3b: Run Engagement-Level Reconciliation
	const reconSummary = await reconcileEngagementProgram(db, engagementId);
	console.log(
		`[Step 3b] Reconciled: ${reconSummary.canonicalPolicyCount} canonical policies, $${reconSummary.totalCurrentAnnualPremium.toLocaleString()} current premium, ${reconSummary.endorsementsAppliedCount}/${reconSummary.endorsementsCount} endorsements applied, ${reconSummary.conflictsCount} conflicts (${reconSummary.openHighSeverityConflicts} High), ${reconSummary.historicalPremiumsCount} hist premiums, ${reconSummary.historicalExposuresCount} hist exposures`
	);
	stepTimings.step3_program_extraction_ms = Date.now() - t3;

	// Step 4: Normalize loss runs (CSV + PDF probe with DOC_PARSER_URL & grounding validation)
	const t4 = Date.now();
	const lossRunResults: Array<Record<string, unknown>> = [];
	const csvDoc = uploadedDocs.find((d) => d.fileName.endsWith('.csv'))!;
	const pdfLossRunDoc = uploadedDocs.find(
		(d) => d.category === 'loss_run' && d.fileName.endsWith('.pdf')
	)!;

	const csvRunId = crypto.randomUUID();
	await db.insert(agentRuns).values({
		id: csvRunId,
		engagementId,
		workflowType: 'claims_normalization',
		status: 'Running',
		startedAt: now
	});
	const csvStart = Date.now();
	const csvRes = await runClaimsAnalysisAgent({
		db,
		env,
		runId: csvRunId,
		engagementId,
		bytes: inMemoryR2.get(csvDoc.blobKey)!,
		fileName: csvDoc.fileName,
		mimeType: csvDoc.mimeType
	});

	const lossRunId = crypto.randomUUID();
	const csvTotalIncurred = csvRes.claims.reduce((acc, c) => acc + (c.incurredLoss || 0), 0);
	await db.insert(lossRuns).values({
		id: lossRunId,
		engagementId,
		sourceDocumentId: csvDoc.id,
		carrierName: csvRes.carrierName,
		valuationDate: csvRes.valuationDate || '2026-11-30',
		policyPeriodStart: csvRes.policyPeriodStart,
		policyPeriodEnd: csvRes.policyPeriodEnd,
		lineOfBusiness: csvRes.lineOfBusiness,
		claimCount: csvRes.claims.length,
		totalIncurred: csvTotalIncurred,
		dataQualityNotes: csvRes.dataQualityNotes,
		createdAt: now
	});

	for (const c of csvRes.claims) {
		await db.insert(claims).values({
			id: crypto.randomUUID(),
			lossRunId,
			engagementId,
			sourceDocumentId: csvDoc.id,
			sourcePageRef: c.sourcePageRef || null,
			claimNumber: c.claimNumber || null,
			policyYear: c.policyYear ?? null,
			lossDate: c.lossDate || null,
			reportDate: c.reportDate || null,
			lineOfBusiness: c.lineOfBusiness,
			originalLineOfBusiness: c.originalLineOfBusiness || c.lineOfBusiness,
			duplicateStatus: 'unique',
			claimStatus: c.claimStatus,
			paidLoss: c.paidLoss,
			outstandingReserve: c.outstandingReserve,
			lae: c.lae,
			incurredLoss: c.incurredLoss,
			recoveries: c.recoveries,
			deductibleAmount: c.deductibleAmount ?? null,
			exposureBasis: c.exposureBasis || null,
			description: c.description || null,
			sourceExcerpt: c.sourceExcerpt || null,
			verificationStatus: 'VERIFIED_PROVISION'
		});
	}
	await db
		.update(engagementDocuments)
		.set({ parseStatus: 'Parsed', pageCount: 1, extractedSummary: csvRes.dataQualityNotes })
		.where(eq(engagementDocuments.id, csvDoc.id));

	lossRunResults.push({
		fileName: csvDoc.fileName,
		status: 'Success',
		method: csvRes.method,
		modelUsed: csvRes.modelUsed,
		durationMs: Date.now() - csvStart,
		claimsCount: csvRes.claims.length,
		totalIncurred: Number(csvTotalIncurred.toFixed(2)),
		dataQualityNotes: csvRes.dataQualityNotes
	});

	// 4b. Probe PDF Loss Run (now routed through DOC_PARSER_URL + grounded validation!)
	const pdfLrRunId = crypto.randomUUID();
	await db.insert(agentRuns).values({
		id: pdfLrRunId,
		engagementId,
		workflowType: 'claims_normalization_pdf_probe',
		status: 'Running',
		startedAt: now
	});
	const pdfLrStart = Date.now();
	try {
		const pdfLrRes = await runClaimsAnalysisAgent({
			db,
			env,
			runId: pdfLrRunId,
			engagementId,
			bytes: inMemoryR2.get(pdfLossRunDoc.blobKey)!,
			fileName: pdfLossRunDoc.fileName,
			mimeType: pdfLossRunDoc.mimeType
		});
		// Record PDF loss run metadata (without duplicating CSV individual claims) so valuation date conflicts are detected
		await db.insert(lossRuns).values({
			id: crypto.randomUUID(),
			engagementId,
			sourceDocumentId: pdfLossRunDoc.id,
			carrierName: pdfLrRes.carrierName,
			valuationDate: pdfLrRes.valuationDate,
			policyPeriodStart: pdfLrRes.policyPeriodStart,
			policyPeriodEnd: pdfLrRes.policyPeriodEnd,
			lineOfBusiness: pdfLrRes.lineOfBusiness,
			claimCount: pdfLrRes.claims.length,
			totalIncurred: pdfLrRes.claims.reduce((acc, c) => acc + (c.incurredLoss || 0), 0),
			dataQualityNotes: pdfLrRes.dataQualityNotes,
			createdAt: now
		});
		await db
			.update(engagementDocuments)
			.set({ parseStatus: 'Parsed', pageCount: pdfLrRes.pageCount, extractedSummary: pdfLrRes.dataQualityNotes })
			.where(eq(engagementDocuments.id, pdfLossRunDoc.id));

		lossRunResults.push({
			fileName: pdfLossRunDoc.fileName,
			status: 'Success',
			method: pdfLrRes.method,
			modelUsed: pdfLrRes.modelUsed,
			durationMs: Date.now() - pdfLrStart,
			pageCount: pdfLrRes.pageCount,
			isAggregateSummaryOnly: pdfLrRes.isAggregateSummaryOnly,
			claimsCount: pdfLrRes.claims.length,
			carrierName: pdfLrRes.carrierName,
			valuationDate: pdfLrRes.valuationDate,
			dataQualityNotes: pdfLrRes.dataQualityNotes,
			sampleClaims: pdfLrRes.claims.slice(0, 5)
		});
		console.log(
			`[Step 4b] PDF Loss Run probe OK (${Date.now() - pdfLrStart}ms): ${pdfLrRes.claims.length} verified claims (summaryOnly=${pdfLrRes.isAggregateSummaryOnly}, valDate=${pdfLrRes.valuationDate})`
		);
	} catch (err: any) {
		lossRunResults.push({
			fileName: pdfLossRunDoc.fileName,
			status: 'Failed',
			durationMs: Date.now() - pdfLrStart,
			error: err?.message || String(err)
		});
		console.log(`[Step 4b] PDF Loss Run probe FAILED: ${err?.message}`);
	}

	// Re-run reconciliation now that loss runs are loaded (catches valuation-date conflicts + suppresses loss-run missing info)
	const finalRecon = await reconcileEngagementProgram(db, engagementId);

	// Compute deterministic claims analytics using TRUE historical premiums
	const [allDbPolicies, allDbClaims, histPremRows, histExpRows, conflictRows, endorsementRows] =
		await Promise.all([
			db.query.insurancePolicies.findMany({
				where: eq(insurancePolicies.engagementId, engagementId),
				with: { coverages: true, provisions: true }
			}),
			db.query.claims.findMany({ where: eq(claims.engagementId, engagementId) }),
			db.query.historicalPremiums.findMany({ where: eq(historicalPremiums.engagementId, engagementId) }),
			db.query.historicalExposures.findMany({ where: eq(historicalExposures.engagementId, engagementId) }),
			db.query.reconciliationConflicts.findMany({
				where: eq(reconciliationConflicts.engagementId, engagementId)
			}),
			db.query.policyEndorsements.findMany({ where: eq(policyEndorsements.engagementId, engagementId) })
		]);

	const historicalPremiumInputs = histPremRows
		.filter((p) => !p.isMissing && p.amount !== null && p.amount > 0)
		.map((p) => ({
			policyYear: p.policyYear,
			lineOfBusiness: p.lineOfBusiness,
			amount: p.amount as number,
			premiumBasis: (p.premiumBasis as PremiumBasis) || 'written',
			currency: p.currency,
			sourceDocumentId: p.sourceDocumentId
		}));

	const analytics = computeDeterministicClaimsAnalytics(
		allDbClaims.map((c) => ({
			claimNumber: c.claimNumber,
			policyYear: c.policyYear,
			lossDate: c.lossDate,
			reportDate: c.reportDate,
			lineOfBusiness: c.lineOfBusiness,
			originalLineOfBusiness: c.originalLineOfBusiness,
			claimStatus: c.claimStatus as 'Open' | 'Closed' | 'Reopened' | 'Unknown',
			paidLoss: c.paidLoss,
			outstandingReserve: c.outstandingReserve,
			lae: c.lae,
			incurredLoss: c.incurredLoss,
			recoveries: c.recoveries,
			deductibleAmount: c.deductibleAmount,
			exposureBasis: c.exposureBasis,
			description: c.description,
			sourcePageRef: c.sourcePageRef,
			sourceExcerpt: c.sourceExcerpt
		})),
		{ historicalPremiums: historicalPremiumInputs }
	);

	console.log(
		`[Step 4a] Deterministic Claims Analytics: active=${analytics.totalClaims} (dups excluded=${analytics.confirmedDuplicateCount}), reserve=$${analytics.totalReserve.toLocaleString()}, incurred=$${analytics.totalIncurred.toLocaleString()}, LR=${analytics.historicalLossRatio} (${analytics.lossRatioBasis}), LOBs=${analytics.byLineOfBusiness.length}`
	);

	await db.insert(claimsAnalysisSnapshots).values({
		id: crypto.randomUUID(),
		engagementId,
		engineVersion: analytics.engineVersion,
		totalClaims: analytics.totalClaims,
		openClaims: analytics.openClaims,
		totalPaid: analytics.totalPaid,
		totalReserve: analytics.totalReserve,
		totalLae: analytics.totalLae,
		totalIncurred: analytics.totalIncurred,
		averageSeverity: analytics.averageSeverity,
		medianSeverity: analytics.medianSeverity,
		largestClaim: analytics.largestClaim,
		largeLossCount: analytics.largeLossCount,
		largeLossThreshold: analytics.largeLossThreshold,
		top3ConcentrationPct: analytics.top3ConcentrationPct,
		historicalLossRatio: analytics.historicalLossRatio,
		yearsAnalyzed: analytics.yearsAnalyzed,
		credibilityLevel: analytics.credibilityLevel,
		metricsJson: JSON.stringify(analytics),
		createdAt: now
	});
	stepTimings.step4_claims_normalization_ms = Date.now() - t4;

	// Step 5: Review missing information & evaluate Data-Quality Decision Gate
	const t5 = Date.now();
	const [allMissingInfo, engDocsAfter, priorTasks] = await Promise.all([
		db.query.missingInfoRequests.findMany({ where: eq(missingInfoRequests.engagementId, engagementId) }),
		db.query.engagementDocuments.findMany({ where: eq(engagementDocuments.engagementId, engagementId) }),
		db.query.agentTasks.findMany({ where: eq(agentTasks.engagementId, engagementId) })
	]);

	const dataQualityGate = evaluateDataQualityGate({
		documents: engDocsAfter.map((d) => ({
			fileName: d.fileName,
			documentCategory: d.documentCategory,
			parseStatus: d.parseStatus
		})),
		canonicalPolicyCount: allDbPolicies.length,
		canonicalLinesOfBusiness: allDbPolicies.map((p) => p.lineOfBusiness),
		historicalPremiums: histPremRows.map((p) => ({
			policyYear: p.policyYear,
			lineOfBusiness: p.lineOfBusiness,
			isMissing: Boolean(p.isMissing)
		})),
		historicalExposures: histExpRows.map((e) => ({
			policyYear: e.policyYear,
			exposureType: e.exposureType,
			isMissing: Boolean(e.isMissing)
		})),
		claimsAnalytics: analytics,
		conflicts: conflictRows.map((c) => ({
			conflictType: c.conflictType,
			lineOfBusiness: c.lineOfBusiness,
			severity: c.severity,
			status: c.status,
			description: c.description
		})),
		missingInfoRequests: allMissingInfo.map((m) => ({
			priority: m.priority,
			status: m.status,
			question: m.question
		})),
		failedAgentTasks: priorTasks
			.filter((t) => t.status === 'Failed')
			.map((t) => ({ agentId: t.agentId, errorMessage: t.errorMessage }))
	});
	stepTimings.step5_missing_info_review_ms = Date.now() - t5;
	console.log(
		`[Step 5] Missing Info: ${allMissingInfo.length} open | Data-Quality Gate: ${dataQualityGate.gateStatus} (${dataQualityGate.blockingErrors.length} blocking, ${dataQualityGate.warnings.length} warnings)`
	);

	// Step 6: Run Preliminary Captive Suitability (only if Data-Quality Gate is not BLOCKED)
	const t6 = Date.now();
	const suitRunId = crypto.randomUUID();
	let suitabilityOutput: Record<string, unknown>;

	if (dataQualityGate.gateStatus === 'BLOCKED') {
		await db.insert(agentRuns).values({
			id: suitRunId,
			engagementId,
			workflowType: 'preliminary_suitability',
			status: 'Paused',
			summary: dataQualityGate.summary,
			startedAt: now,
			completedAt: new Date().toISOString()
		});
		suitabilityOutput = {
			status: 'BlockedByDataQualityGate',
			dataQualityGate
		};
		console.log(`[Step 6] Suitability BLOCKED by Data-Quality Gate: ${dataQualityGate.summary}`);
	} else {
		await db.insert(agentRuns).values({
			id: suitRunId,
			engagementId,
			workflowType: 'preliminary_suitability',
			status: 'Running',
			startedAt: now
		});

		const clientContext = {
			client: {
				name: 'Pacific Ridge Civil Infrastructure Ltd.',
				industrySlug: 'contractors',
				jurisdiction: 'BC'
			},
			dataQualityGate,
			insuranceProgram: allDbPolicies.map((p) => ({
				carrierName: p.carrierName,
				policyNumber: p.policyNumber,
				lineOfBusiness: p.lineOfBusiness,
				annualPremium: p.annualPremium,
				coverageTrigger: p.coverageTrigger,
				verificationStatus: p.verificationStatus,
				coverages: (p.coverages || []).map((c) => ({
					coverageName: c.coverageName,
					limitAmount: c.limitAmount,
					sublimitAmount: c.sublimitAmount,
					deductibleAmount: c.deductibleAmount,
					sirAmount: c.sirAmount,
					aggregateLimit: c.aggregateLimit
				})),
				keyProvisions: (p.provisions || []).map((pr) => ({
					type: pr.provisionType,
					title: pr.title,
					severity: pr.impactSeverity
				}))
			})),
			endorsements: endorsementRows.map((e) => ({
				endorsementNumber: e.endorsementNumber,
				lineOfBusiness: e.lineOfBusiness,
				title: e.title,
				effectSummary: e.effectSummary,
				appliedToCanonical: e.appliedToCanonical
			})),
			unresolvedConflicts: conflictRows.filter((c) => c.status === 'Open'),
			deterministicClaimsAnalytics: analytics,
			openMissingInfoCount: allMissingInfo.filter((r) => r.status === 'Open').length
		};

		try {
			console.log(`[Step 6] Running Captive Structuring -> Lead Captive Consultant...`);
			const { structuring, lead } = await runPreliminarySuitabilityOrchestration({
				db,
				env,
				runId: suitRunId,
				engagementId,
				clientContext,
				dataProcessingPolicy: preset.dataProcessingPolicy,
				fallbackPolicy: preset.fallbackPolicy
			});
			totalEstimatedCostUsd += structuring.estimatedCostUsd + lead.estimatedCostUsd;
			if (structuring.fallbackEvent.triggered) fallbackEvents.push(structuring.fallbackEvent);
			if (lead.fallbackEvent.triggered) fallbackEvents.push(lead.fallbackEvent);

			for (const layer of lead.data.riskLayerAssessments || []) {
				await db.insert(riskLayerAssessments).values({
					id: crypto.randomUUID(),
					engagementId,
					runId: suitRunId,
					lineOfBusiness: layer.lineOfBusiness,
					proposedLayerDescription: layer.proposedLayerDescription,
					attachmentPoint: layer.attachmentPoint,
					layerLimit: layer.layerLimit,
					aggregateCapNote: layer.aggregateCapNote,
					suitabilityCategory: layer.suitabilityCategory,
					recommendedStructureHint: layer.recommendedStructureHint,
					rationale: layer.rationale,
					keyRisks: layer.keyRisks,
					missingDataFlags: layer.missingDataFlags,
					confidence: layer.confidence,
					createdAt: now
				});
			}

			await db.insert(suitabilityDecisions).values({
				id: crypto.randomUUID(),
				engagementId,
				runId: suitRunId,
				overallRecommendation: lead.data.overallRecommendation,
				executiveSummary: lead.data.executiveSummary,
				structureComparisonNotes: lead.data.structureComparisonNotes,
				keyAssumptionsJson: JSON.stringify(lead.data.keyAssumptions || []),
				unresolvedIssuesJson: JSON.stringify(lead.data.unresolvedIssues || []),
				decisionStatus: 'PENDING',
				createdAt: now
			});

			suitabilityOutput = {
				status: 'Success',
				dataQualityGate,
				structuringModel: `${structuring.config.provider}/${structuring.config.model}`,
				structuringTokens: { input: structuring.inputTokens, output: structuring.outputTokens },
				structuringLatencyMs: structuring.latencyMs,
				structuringData: structuring.data,
				leadModel: `${lead.config.provider}/${lead.config.model}`,
				leadTokens: { input: lead.inputTokens, output: lead.outputTokens },
				leadLatencyMs: lead.latencyMs,
				leadData: lead.data
			};
			console.log(
				`  -> Overall Recommendation: ${lead.data.overallRecommendation} | Layers evaluated: ${(lead.data.riskLayerAssessments || []).length}`
			);
		} catch (err: any) {
			suitabilityOutput = {
				status: 'Failed',
				dataQualityGate,
				error: err?.message || String(err)
			};
			console.log(`  -> Suitability FAILED: ${err?.message}`);
		}
	}
	stepTimings.step6_preliminary_suitability_ms = Date.now() - t6;

	// Telemetry
	const [usageLogs, allAgentTasks, allProvisions] = await Promise.all([
		db.query.modelUsageLogs.findMany({
			where: eq(modelUsageLogs.engagementId, engagementId),
			orderBy: [desc(modelUsageLogs.createdAt)]
		}),
		db.query.agentTasks.findMany({ where: eq(agentTasks.engagementId, engagementId) }),
		db.query.policyProvisions.findMany({ where: eq(policyProvisions.engagementId, engagementId) })
	]);

	const totalInputTokens = usageLogs.reduce((acc, u) => acc + (u.inputTokens || 0), 0);
	const totalOutputTokens = usageLogs.reduce((acc, u) => acc + (u.outputTokens || 0), 0);
	const totalModelLatencyMs = usageLogs.reduce((acc, u) => acc + (u.latencyMs || 0), 0);
	const summedExtractedPremium = allDbPolicies.reduce((acc, p) => acc + (p.annualPremium || 0), 0);

	const outputPayload = {
		variant,
		executedAt: new Date().toISOString(),
		totalDurationMs: Date.now() - startedAt,
		runtimeConfig: {
			provider: activeProvider,
			model: activeModel,
			docParserUrl: env.DOC_PARSER_URL,
			docParserHealthy,
			defaultOllamaRouteWithoutOverride: defaultOllamaRoute
		},
		stepTimings,
		telemetry: {
			llmCallCount: usageLogs.length,
			failedLlmCalls: usageLogs.filter((u) => u.status !== 'Success').length,
			totalInputTokens,
			totalOutputTokens,
			totalTokens: totalInputTokens + totalOutputTokens,
			totalModelLatencyMs,
			actualCostUsd: Number(totalEstimatedCostUsd.toFixed(6)),
			fallbackCount: fallbackEvents.length,
			fallbackEvents,
			usageLogs
		},
		uploadedDocuments: uploadedDocs,
		programExtraction: {
			documentsProcessed: programDocResults.length,
			succeeded: programDocResults.filter((r) => r.status === 'Success').length,
			failed: programDocResults.filter((r) => r.status === 'Failed').length,
			extractedPoliciesCount: allDbPolicies.length,
			summedExtractedAnnualPremium: summedExtractedPremium,
			extractedPolicies: allDbPolicies,
			extractedProvisions: allProvisions,
			reconciliationSummary: finalRecon,
			endorsements: endorsementRows,
			reconciliationConflicts: conflictRows,
			historicalPremiums: histPremRows,
			historicalExposures: histExpRows,
			perDocumentResults: programDocResults
		},
		lossRunNormalization: {
			results: lossRunResults,
			deterministicSnapshot: analytics
		},
		missingInformationQueue: allMissingInfo,
		dataQualityGate,
		suitabilityAssessment: suitabilityOutput,
		reportGeneration: {
			serverSideReportGeneratorExists: false,
			reportAssemblyAgentImplemented: false,
			uiMechanism: 'window.print() browser print button only',
			status: 'DeferredPerRemediationScope'
		},
		agentTasks: allAgentTasks
	};

	const absOutDir = path.isAbsolute(outDir) ? outDir : path.join(BENCHMARK_ROOT, outDir);
	fs.mkdirSync(absOutDir, { recursive: true });
	const outPath = path.join(absOutDir, `${variant}_run_output.json`);
	fs.writeFileSync(outPath, JSON.stringify(outputPayload, null, 2), 'utf-8');
	console.log(`Saved run output -> ${outPath}`);

	// Generate and save full reviewable Preliminary Suitability Assessment Markdown Report
	const reportMd = generatePreliminarySuitabilityMarkdown({
		clientName: 'Pacific Ridge Civil Infrastructure Ltd.',
		jurisdiction: 'BC',
		industrySlug: 'contractors',
		engagementTitle: `Preliminary Captive Suitability (${variant})`,
		generatedAt: outputPayload.executedAt,
		modelConfigurationLabel: preset.label,
		dataQualityGate,
		policies: allDbPolicies,
		endorsements: endorsementRows.map((e) => ({
			endorsementNumber: e.endorsementNumber,
			lineOfBusiness: e.lineOfBusiness,
			title: e.title,
			effectSummary: e.effectSummary,
			appliedToCanonical: Boolean(e.appliedToCanonical),
			sourcePageRef: e.sourcePageRef
		})),
		conflicts: conflictRows.map((c) => ({
			conflictType: c.conflictType,
			lineOfBusiness: c.lineOfBusiness,
			severity: c.severity,
			status: c.status,
			description: c.description
		})),
		historicalPremiums: histPremRows.map((p) => ({
			policyYear: p.policyYear,
			lineOfBusiness: p.lineOfBusiness,
			amount: p.amount,
			premiumBasis: p.premiumBasis,
			isMissing: Boolean(p.isMissing)
		})),
		historicalExposures: histExpRows.map((e) => ({
			policyYear: e.policyYear,
			exposureType: e.exposureType,
			value: e.value,
			unit: e.unit,
			isMissing: Boolean(e.isMissing)
		})),
		claimsAnalytics: analytics,
		missingInfoRequests: allMissingInfo.map((m) => ({
			priority: m.priority,
			category: m.category,
			question: m.question,
			rationale: m.rationale,
			status: m.status
		})),
		structuringOutput: (suitabilityOutput as any)?.structuringData ?? null,
		leadOutput: (suitabilityOutput as any)?.leadData ?? null
	});
	const reportPath = path.join(absOutDir, `${variant}_PRELIMINARY_SUITABILITY_REPORT.md`);
	fs.writeFileSync(reportPath, reportMd, 'utf-8');
	console.log(`Saved suitability report -> ${reportPath}`);

	sqlite.close();
	return outputPayload;
}

async function main() {
	for (const fname of ['.env', '.env.local']) {
		const fpath = path.join(REPO_ROOT, fname);
		if (!fs.existsSync(fpath)) continue;
		for (const line of fs.readFileSync(fpath, 'utf-8').split(/\r?\n/)) {
			const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.+?)\s*$/);
			if (m && ['OPENAI_API_KEY', 'GEMINI_API_KEY', 'ANTHROPIC_API_KEY', 'OLLAMA_BASE_URL'].includes(m[1])) {
				const val = m[2].trim().replace(/^["']|["']$/g, '');
				if (val && !process.env[m[1]]) process.env[m[1]] = val;
			}
		}
	}

	const args = process.argv.slice(2);
	const getArg = (flag: string): string | undefined => {
		const idx = args.indexOf(flag);
		return idx >= 0 ? args[idx + 1] : undefined;
	};
	const variantArg = getArg('--variant') || 'both';
	const configId = getArg('--config') || 'A';
	const outDir = getArg('--out-dir') || path.join('results', 'remediated');
	const cliModel = getArg('--model');
	const cliProvider = getArg('--provider') as ModelProvider | undefined;

	if (variantArg === 'clean') {
		await runVariant('clean', outDir, configId, cliModel, cliProvider);
	} else if (variantArg === 'challenging') {
		await runVariant('challenging', outDir, configId, cliModel, cliProvider);
	} else {
		await runVariant('clean', outDir, configId, cliModel, cliProvider);
		await runVariant('challenging', outDir, configId, cliModel, cliProvider);
	}
}

main().catch((err) => {
	console.error('Benchmark runner fatal error:', err);
	process.exit(1);
});
