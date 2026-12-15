/**
 * Exports versioned, machine-readable isolated reasoning benchmark snapshots
 * (`tests/e2e-benchmark/snapshots/v1/{clean,challenging}_reasoning_snapshot.json`).
 *
 * Uses the reconciled canonical program & deterministic claims engine v2
 * (including fixed "Equip" alias and strict complete vs matched-period loss ratios),
 * while strictly EXCLUDING expected suitability recommendations and ground-truth answers.
 */

import fs from 'node:fs';
import path from 'node:path';
import {
	computeDeterministicClaimsAnalytics,
	normalizeLineOfBusiness,
	parseLossRunCsv,
	type PremiumBasis
} from '../../src/lib/server/analytics/claims';
import { evaluateDataQualityGate } from '../../src/lib/server/analytics/data-quality-gate';

const REPO_ROOT = path.resolve(process.cwd());
const BENCHMARK_ROOT = path.join(REPO_ROOT, 'tests', 'e2e-benchmark');
const SNAPSHOT_DIR = path.join(BENCHMARK_ROOT, 'snapshots', 'v1');

function buildSnapshot(variant: 'clean' | 'challenging') {
	// Source reconciled extraction records from the verified Config A run (never ground_truth.json!)
	const runPath = path.join(
		BENCHMARK_ROOT,
		'results',
		'model-compare',
		'config-A-qwen14b',
		`${variant}_run_output.json`
	);
	const run = JSON.parse(fs.readFileSync(runPath, 'utf-8'));

	// Re-parse original CSV & recompute deterministic analytics with fixed "Equip" alias and strict completeness
	const csvPath = path.join(
		BENCHMARK_ROOT,
		'documents',
		variant,
		'06_Master_Loss_Run_7Yr_2019_2025.csv'
	);
	const parsedClaims = parseLossRunCsv(fs.readFileSync(csvPath, 'utf-8'));

	const rawHistPrems: Array<{
		policyYear: number;
		lineOfBusiness: string;
		amount: number | null;
		premiumBasis: string;
		currency: string;
		isMissing: boolean;
		sourcePageRef?: string | null;
	}> = run.programExtraction.historicalPremiums || [];

	// Normalize LOB aliases (fixes bare "Equip" -> "Contractors Equipment")
	const normalizedHistPrems = rawHistPrems.map((p) => {
		const norm = normalizeLineOfBusiness(p.lineOfBusiness);
		return {
			policyYear: p.policyYear,
			lineOfBusiness: norm.recognized ? norm.canonical : p.lineOfBusiness,
			originalLineOfBusiness: p.lineOfBusiness,
			amount: p.amount,
			premiumBasis: (p.premiumBasis as PremiumBasis) || 'written',
			currency: p.currency || 'CAD',
			isMissing: Boolean(p.isMissing || p.amount === null || p.amount <= 0),
			sourcePageRef: p.sourcePageRef || null
		};
	});

	const validHistPrems = normalizedHistPrems
		.filter((p) => !p.isMissing && p.amount !== null && p.amount > 0)
		.map((p) => ({
			policyYear: p.policyYear,
			lineOfBusiness: p.lineOfBusiness,
			amount: p.amount as number,
			premiumBasis: p.premiumBasis,
			currency: p.currency
		}));

	const analytics = computeDeterministicClaimsAnalytics(parsedClaims, {
		historicalPremiums: validHistPrems
	});

	const policies = run.programExtraction.extractedPolicies || [];
	const endorsements = run.programExtraction.endorsements || [];
	const conflicts = run.programExtraction.reconciliationConflicts || [];
	const historicalExposures = run.programExtraction.historicalExposures || [];
	const missingInfoRequests = run.missingInformationQueue || [];

	const dataQualityGate = evaluateDataQualityGate({
		documents: (run.uploadedDocuments || []).map((d: any) => ({
			fileName: d.fileName,
			documentCategory: d.category,
			parseStatus: 'Parsed'
		})),
		canonicalPolicyCount: policies.length,
		canonicalLinesOfBusiness: policies.map((p: any) => p.lineOfBusiness),
		historicalPremiums: normalizedHistPrems.map((p) => ({
			policyYear: p.policyYear,
			lineOfBusiness: p.lineOfBusiness,
			isMissing: p.isMissing
		})),
		historicalExposures: historicalExposures.map((e: any) => ({
			policyYear: e.policyYear,
			exposureType: e.exposureType,
			isMissing: Boolean(e.isMissing)
		})),
		claimsAnalytics: analytics,
		conflicts: conflicts.map((c: any) => ({
			conflictType: c.conflictType,
			lineOfBusiness: c.lineOfBusiness,
			severity: c.severity,
			status: c.status,
			description: c.description
		})),
		missingInfoRequests: missingInfoRequests.map((m: any) => ({
			priority: m.priority,
			status: m.status,
			question: m.question
		})),
		failedAgentTasks: []
	});

	const snapshot = {
		snapshotVersion: 'v1',
		variant,
		exportedAt: new Date().toISOString(),
		syntheticNotice: 'SYNTHETIC TEST DATA — EXCLUDES EXPECTED RECOMMENDATIONS AND GROUND TRUTH',
		client: {
			name: 'Pacific Ridge Civil Infrastructure Ltd.',
			industrySlug: 'contractors',
			jurisdiction: 'BC',
			currency: 'CAD'
		},
		dataQualityGate,
		insuranceProgram: policies.map((p: any) => ({
			carrierName: p.carrierName,
			policyNumber: p.policyNumber,
			lineOfBusiness: p.lineOfBusiness,
			policyPeriodStart: p.policyPeriodStart,
			policyPeriodEnd: p.policyPeriodEnd,
			annualPremium: p.annualPremium,
			currency: p.currency,
			coverageTrigger: p.coverageTrigger,
			sourcePageRef: p.sourcePageRef,
			verificationStatus: p.verificationStatus,
			coverages: (p.coverages || []).map((c: any) => ({
				coverageName: c.coverageName,
				limitAmount: c.limitAmount,
				sublimitAmount: c.sublimitAmount,
				deductibleAmount: c.deductibleAmount,
				sirAmount: c.sirAmount,
				aggregateLimit: c.aggregateLimit,
				retentionNotes: c.retentionNotes,
				sourcePageRef: c.sourcePageRef,
				sourceExcerpt: c.sourceExcerpt
			})),
			keyProvisions: (p.provisions || []).map((pr: any) => ({
				type: pr.provisionType,
				title: pr.title,
				summary: pr.summary,
				severity: pr.impactSeverity,
				sourcePageRef: pr.sourcePageRef
			}))
		})),
		endorsements: endorsements.map((e: any) => ({
			endorsementNumber: e.endorsementNumber,
			lineOfBusiness: e.lineOfBusiness,
			title: e.title,
			effectSummary: e.effectSummary,
			appliedToCanonical: Boolean(e.appliedToCanonical),
			sourcePageRef: e.sourcePageRef
		})),
		historicalPremiums: normalizedHistPrems,
		historicalExposures: historicalExposures.map((e: any) => ({
			policyYear: e.policyYear,
			exposureType: e.exposureType,
			value: e.value,
			unit: e.unit,
			isMissing: Boolean(e.isMissing)
		})),
		deterministicClaimsAnalytics: analytics,
		unresolvedConflicts: conflicts.filter((c: any) => c.status === 'Open'),
		missingInformation: missingInfoRequests.map((m: any) => ({
			priority: m.priority,
			category: m.category,
			question: m.question,
			rationale: m.rationale,
			status: m.status
		})),
		authorizedProfessionalReviews: []
	};

	fs.mkdirSync(SNAPSHOT_DIR, { recursive: true });
	const outPath = path.join(SNAPSHOT_DIR, `${variant}_reasoning_snapshot.json`);
	fs.writeFileSync(outPath, JSON.stringify(snapshot, null, 2), 'utf-8');
	console.log(
		`Exported ${variant} snapshot -> ${outPath}\n` +
			`  Policies: ${policies.length} | Complete LR: ${analytics.completeHistoricalLossRatio} | Matched LR: ${analytics.matchedPeriodHistoricalLossRatio} | Prem Completeness: ${analytics.premiumCompletenessPct}% | Gate: ${dataQualityGate.gateStatus}`
	);
}

buildSnapshot('clean');
buildSnapshot('challenging');
