/**
 * Isolated Frontier Reasoning Benchmark Runner (Configs A, B, C, D).
 *
 * Feeds the IDENTICAL versioned reasoning snapshots (`snapshots/v1/{clean,challenging}_reasoning_snapshot.json`)
 * to:
 *   A — Local Ollama `qwen2.5:14b` baseline
 *   B — OpenAI Frontier `gpt-6.3-astra` (reasoningEffort: 'high')
 *   C — Google Gemini Frontier `gemini-3.1-pro-preview`
 *   D — OpenAI `gpt-6.3-astra` (high) + Independent Review Agent on `gemini-3.1-pro-preview`
 *
 * Preserves raw outputs, validation failures, tokens, latency, actual API costs,
 * and generates complete 10-section reviewable Markdown suitability reports.
 * NEVER logs or exposes API keys.
 */

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { D1Database } from '@cloudflare/workers-types';

import { getDb, type Database } from '../../src/lib/server/db/index';
import { agentConfigs, clients, engagements, organizations } from '../../src/lib/server/db/schema';
import type { DataProcessingPolicy, ModelRouteSelection, ProviderEnv } from '../../src/lib/server/ai/router';
import {
	runIndependentReviewAgent,
	runPreliminarySuitabilityOrchestration,
	type IndependentReviewOutput,
	type LeadSuitabilityAssessmentOutput
} from '../../src/lib/server/agents/lead-consultant';
import type { CaptiveStructuringOutput } from '../../src/lib/server/agents/captive-structuring';
import { generatePreliminarySuitabilityMarkdown } from '../../src/lib/server/reports/preliminary-suitability';

const REPO_ROOT = path.resolve(process.cwd());
const BENCHMARK_ROOT = path.join(REPO_ROOT, 'tests', 'e2e-benchmark');
const SNAPSHOT_DIR = path.join(BENCHMARK_ROOT, 'snapshots', 'v1');
const OUT_ROOT = path.join(BENCHMARK_ROOT, 'results', 'frontier-reasoning');
const DRIZZLE_DIR = path.join(REPO_ROOT, 'drizzle');

function loadLocalEnvSilently() {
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
}

function createIsolatedD1(): { d1: D1Database; sqlite: DatabaseSync } {
	const sqlite = new DatabaseSync(':memory:');
	sqlite.exec('PRAGMA foreign_keys = OFF;');
	for (const file of fs.readdirSync(DRIZZLE_DIR).filter((f) => f.endsWith('.sql')).sort()) {
		const stmts = fs
			.readFileSync(path.join(DRIZZLE_DIR, file), 'utf-8')
			.split('--> statement-breakpoint')
			.map((s) => s.trim())
			.filter(Boolean);
		for (const stmt of stmts) {
			try {
				sqlite.exec(stmt);
			} catch (err: any) {
				if (!String(err?.message || '').includes('duplicate column')) throw err;
			}
		}
	}
	const makePrepared = (query: string, boundParams: unknown[] = []) => ({
		bind(...params: unknown[]) {
			return makePrepared(query, params);
		},
		async all() {
			return { results: sqlite.prepare(query).all(...(boundParams as any[])), success: true, meta: {} };
		},
		async raw(options?: { columnNames?: boolean }) {
			const rows = sqlite.prepare(query).all(...(boundParams as any[])) as Record<string, unknown>[];
			if (rows.length === 0) return [];
			const cols = Object.keys(rows[0]);
			const matrix = rows.map((r) => cols.map((c) => r[c]));
			return options?.columnNames ? [cols, ...matrix] : matrix;
		},
		async first(colName?: string) {
			const row = sqlite.prepare(query).get(...(boundParams as any[])) as Record<string, unknown> | undefined;
			if (!row) return null;
			return colName ? row[colName] : row;
		},
		async run() {
			const info = sqlite.prepare(query).run(...(boundParams as any[]));
			return { success: true, meta: { changes: Number(info.changes) }, results: [] };
		}
	});
	const d1 = {
		prepare: (q: string) => makePrepared(q),
		batch: async (stmts: any[]) => Promise.all(stmts.map((s) => s.all())),
		exec: async (q: string) => {
			sqlite.exec(q);
			return { count: 1, duration: 0 };
		}
	} as unknown as D1Database;
	return { d1, sqlite };
}

interface ReasoningConfig {
	id: 'A' | 'B' | 'C' | 'D';
	slug: string;
	label: string;
	structuringRoute: ModelRouteSelection;
	leadRoute: ModelRouteSelection;
	independentReviewRoute?: ModelRouteSelection;
	policy: DataProcessingPolicy;
}

const REASONING_CONFIGS: ReasoningConfig[] = [
	{
		id: 'A',
		slug: 'config-A-qwen14b',
		label: 'Config A — Local Ollama (qwen2.5:14b)',
		structuringRoute: { provider: 'ollama', model: 'qwen2.5:14b' },
		leadRoute: { provider: 'ollama', model: 'qwen2.5:14b' },
		policy: { allowExternalProviders: false }
	},
	{
		id: 'B',
		slug: 'config-B-openai-gpt63-astra',
		label: 'Config B — OpenAI Frontier (gpt-6.3-astra, reasoningEffort=high)',
		structuringRoute: { provider: 'openai', model: 'gpt-6.3-astra', reasoningEffort: 'high' },
		leadRoute: { provider: 'openai', model: 'gpt-6.3-astra', reasoningEffort: 'high' },
		policy: { allowExternalProviders: true, allowedExternalProviders: ['openai'] }
	},
	{
		id: 'C',
		slug: 'config-C-gemini-38-flash',
		label: 'Config C — Google Gemini (gemini-3.8-flash; gemini-3.1-pro-preview HTTP 429 quota exceeded)',
		structuringRoute: { provider: 'gemini', model: 'gemini-3.8-flash' },
		leadRoute: { provider: 'gemini', model: 'gemini-3.8-flash' },
		policy: { allowExternalProviders: true, allowedExternalProviders: ['gemini'] }
	},
	{
		id: 'D',
		slug: 'config-D-openai-astra-plus-gemini-review',
		label: 'Config D — OpenAI gpt-6.3-astra (high) + Cross-Provider Independent Review (gemini-3.8-flash)',
		structuringRoute: { provider: 'openai', model: 'gpt-6.3-astra', reasoningEffort: 'high' },
		leadRoute: { provider: 'openai', model: 'gpt-6.3-astra', reasoningEffort: 'high' },
		independentReviewRoute: { provider: 'gemini', model: 'gemini-3.8-flash' },
		policy: { allowExternalProviders: true, allowedExternalProviders: ['openai', 'gemini'] }
	}
];

async function runSingle(cfg: ReasoningConfig, variant: 'clean' | 'challenging', env: ProviderEnv) {
	const snapshot = JSON.parse(
		fs.readFileSync(path.join(SNAPSHOT_DIR, `${variant}_reasoning_snapshot.json`), 'utf-8')
	);
	const { d1, sqlite } = createIsolatedD1();
	const db = getDb(d1);
	const now = new Date().toISOString();
	const orgId = crypto.randomUUID();
	const clientId = crypto.randomUUID();
	const engagementId = crypto.randomUUID();

	await db.insert(organizations).values({
		id: orgId,
		name: 'Frontier Benchmark Org',
		organizationType: 'consultant',
		createdAt: now
	});
	await db.insert(clients).values({
		id: clientId,
		organizationId: orgId,
		name: snapshot.client.name,
		industrySlug: snapshot.client.industrySlug,
		jurisdiction: snapshot.client.jurisdiction,
		createdAt: now,
		updatedAt: now
	});
	await db.insert(engagements).values({
		id: engagementId,
		organizationId: orgId,
		clientId,
		title: `Frontier Reasoning Benchmark (${cfg.id} / ${variant})`,
		status: 'SuitabilityReview',
		createdAt: now,
		updatedAt: now
	});

	const agentMap: Array<[string, ModelRouteSelection]> = [
		['captive_structuring', cfg.structuringRoute],
		['lead_captive_consultant', cfg.leadRoute]
	];
	if (cfg.independentReviewRoute) {
		agentMap.push(['independent_review', cfg.independentReviewRoute]);
	}
	for (const [agentId, r] of agentMap) {
		await db.insert(agentConfigs).values({
			agentId,
			enabled: true,
			provider: r.provider,
			model: r.model,
			reasoningEffort: r.reasoningEffort ?? null,
			promptVersion: 'v4-frontier-reasoning',
			notes: cfg.label,
			updatedAt: now
		});
	}

	// Build concise model input from snapshot (excluding ground truth / expected answers)
	const clientContext = {
		client: snapshot.client,
		dataQualityGate: snapshot.dataQualityGate,
		insuranceProgram: snapshot.insuranceProgram,
		endorsements: snapshot.endorsements,
		historicalExposures: snapshot.historicalExposures,
		deterministicClaimsAnalytics: snapshot.deterministicClaimsAnalytics,
		unresolvedConflicts: snapshot.unresolvedConflicts,
		missingInformation: snapshot.missingInformation
	};

	const startedAt = Date.now();
	const runId = crypto.randomUUID();
	console.log(`\n[Frontier Reasoning] ${cfg.label} | ${variant.toUpperCase()}...`);

	let status: 'Success' | 'Failed' = 'Success';
	let errorMessage: string | null = null;
	let structuringData: CaptiveStructuringOutput | null = null;
	let leadData: LeadSuitabilityAssessmentOutput | null = null;
	let independentReviewData: IndependentReviewOutput | null = null;
	let totalInputTokens = 0;
	let totalOutputTokens = 0;
	let totalCostUsd = 0;
	const perAgentStats: Record<string, unknown> = {};

	try {
		const { structuring, lead } = await runPreliminarySuitabilityOrchestration({
			db,
			env,
			runId,
			engagementId,
			clientContext,
			dataProcessingPolicy: cfg.policy
		});
		structuringData = structuring.data;
		leadData = lead.data;
		totalInputTokens += structuring.inputTokens + lead.inputTokens;
		totalOutputTokens += structuring.outputTokens + lead.outputTokens;
		totalCostUsd += structuring.estimatedCostUsd + lead.estimatedCostUsd;
		perAgentStats.captive_structuring = {
			provider: structuring.config.provider,
			model: structuring.config.model,
			reasoningEffort: structuring.config.reasoningEffort ?? null,
			inputTokens: structuring.inputTokens,
			outputTokens: structuring.outputTokens,
			latencyMs: structuring.latencyMs,
			costUsd: structuring.estimatedCostUsd
		};
		perAgentStats.lead_captive_consultant = {
			provider: lead.config.provider,
			model: lead.config.model,
			reasoningEffort: lead.config.reasoningEffort ?? null,
			inputTokens: lead.inputTokens,
			outputTokens: lead.outputTokens,
			latencyMs: lead.latencyMs,
			costUsd: lead.estimatedCostUsd
		};

		if (cfg.independentReviewRoute && leadData) {
			console.log(`  -> Invoking Cross-Provider Independent Review (${cfg.independentReviewRoute.provider}/${cfg.independentReviewRoute.model})...`);
			const rev = await runIndependentReviewAgent({
				db,
				env,
				runId,
				engagementId,
				clientContext,
				leadAssessment: leadData,
				dataProcessingPolicy: cfg.policy
			});
			independentReviewData = rev.data;
			totalInputTokens += rev.inputTokens;
			totalOutputTokens += rev.outputTokens;
			totalCostUsd += rev.estimatedCostUsd;
			perAgentStats.independent_review = {
				provider: rev.config.provider,
				model: rev.config.model,
				inputTokens: rev.inputTokens,
				outputTokens: rev.outputTokens,
				latencyMs: rev.latencyMs,
				costUsd: rev.estimatedCostUsd,
				verdict: rev.data.reviewVerdict
			};
		}

		console.log(
			`  -> OK (${((Date.now() - startedAt) / 1000).toFixed(1)}s): overall=${leadData?.overallRecommendation}, layers=${leadData?.riskLayerAssessments?.length}, tokens=${totalInputTokens + totalOutputTokens}, cost=$${totalCostUsd.toFixed(4)}` +
				(independentReviewData ? `, review=${independentReviewData.reviewVerdict}` : '')
		);
	} catch (err: any) {
		status = 'Failed';
		errorMessage = err?.message || String(err);
		console.log(`  -> FAILED (${((Date.now() - startedAt) / 1000).toFixed(1)}s): ${errorMessage}`);
	}

	const outDir = path.join(OUT_ROOT, cfg.slug);
	fs.mkdirSync(outDir, { recursive: true });

	const outputPayload = {
		configId: cfg.id,
		configLabel: cfg.label,
		variant,
		executedAt: new Date().toISOString(),
		durationMs: Date.now() - startedAt,
		status,
		errorMessage,
		totalInputTokens,
		totalOutputTokens,
		totalTokens: totalInputTokens + totalOutputTokens,
		actualApiCostUsd: Number(totalCostUsd.toFixed(6)),
		perAgentStats,
		structuringData,
		leadData,
		independentReviewData
	};

	fs.writeFileSync(
		path.join(outDir, `${variant}_reasoning_output.json`),
		JSON.stringify(outputPayload, null, 2),
		'utf-8'
	);

	const reportMd = generatePreliminarySuitabilityMarkdown({
		clientName: snapshot.client.name,
		jurisdiction: snapshot.client.jurisdiction,
		industrySlug: snapshot.client.industrySlug,
		engagementTitle: `Preliminary Captive Suitability (${variant}) — Isolated Reasoning Snapshot v1`,
		generatedAt: outputPayload.executedAt,
		modelConfigurationLabel: cfg.label,
		dataQualityGate: snapshot.dataQualityGate,
		policies: snapshot.insuranceProgram,
		endorsements: snapshot.endorsements,
		conflicts: snapshot.unresolvedConflicts,
		historicalPremiums: snapshot.historicalPremiums,
		historicalExposures: snapshot.historicalExposures,
		claimsAnalytics: snapshot.deterministicClaimsAnalytics,
		missingInfoRequests: snapshot.missingInformation,
		structuringOutput: structuringData,
		leadOutput: leadData,
		independentReviewOutput: independentReviewData,
		professionalReviews: snapshot.authorizedProfessionalReviews
	});
	fs.writeFileSync(
		path.join(outDir, `${variant}_PRELIMINARY_SUITABILITY_REPORT.md`),
		reportMd,
		'utf-8'
	);

	sqlite.close();
	return outputPayload;
}

async function main() {
	loadLocalEnvSilently();
	const env: ProviderEnv = {
		OPENAI_API_KEY: process.env.OPENAI_API_KEY,
		GEMINI_API_KEY: process.env.GEMINI_API_KEY,
		OLLAMA_BASE_URL: process.env.OLLAMA_BASE_URL || 'http://localhost:11434'
	};

	if (!env.OPENAI_API_KEY || !env.GEMINI_API_KEY) {
		throw new Error('Missing OPENAI_API_KEY or GEMINI_API_KEY. Live frontier execution is mandatory.');
	}

	const args = process.argv.slice(2);
	const onlyIdx = args.indexOf('--configs');
	const selectedIds = onlyIdx >= 0 ? args[onlyIdx + 1].split(',') : ['A', 'B', 'C', 'D'];

	const summary: Record<string, unknown> = {};
	for (const cfg of REASONING_CONFIGS) {
		if (!selectedIds.includes(cfg.id)) continue;
		const cleanRes = await runSingle(cfg, 'clean', env);
		const chalRes = await runSingle(cfg, 'challenging', env);
		summary[cfg.slug] = { clean: cleanRes, challenging: chalRes };
	}

	fs.writeFileSync(
		path.join(OUT_ROOT, 'frontier_reasoning_summary.json'),
		JSON.stringify(summary, null, 2),
		'utf-8'
	);
	console.log(`\nSaved frontier reasoning summary -> ${path.join(OUT_ROOT, 'frontier_reasoning_summary.json')}`);
}

main().catch((err) => {
	console.error('Frontier reasoning benchmark failed:', err);
	process.exit(1);
});
