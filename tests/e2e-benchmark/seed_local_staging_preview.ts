/**
 * Seeds the local isolated Wrangler D1 SQLite database (.wrangler/staging-preview-state)
 * with the synthetic benchmark client (Pacific Ridge Civil Infrastructure Ltd.) so we
 * can verify the complete Client, Consultant, and Professional Reviewer workspace UI
 * locally without touching production.
 */

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { parseLossRunCsv } from '../../src/lib/server/analytics/claims';
import { evaluateRetentionScenario, type RetentionClaimInput } from '../../src/lib/server/analytics/retention-model';
import { hashPassword } from '../../src/lib/server/auth/password';

const ROOT = process.cwd();
const D1_DIR = path.join(
	ROOT,
	'.wrangler',
	'staging-preview-state',
	'v3',
	'd1',
	'miniflare-D1DatabaseObject'
);

const sqliteFiles = fs.readdirSync(D1_DIR).filter((f) => f.endsWith('.sqlite'));
if (sqliteFiles.length === 0) {
	throw new Error(`No local D1 sqlite file found in ${D1_DIR}. Run wrangler d1 migrations apply first.`);
}
const dbPath = path.join(D1_DIR, sqliteFiles[0]);
const db = new DatabaseSync(dbPath);

const snapshot = JSON.parse(
	fs.readFileSync(path.join(ROOT, 'tests/e2e-benchmark/snapshots/v1/clean_reasoning_snapshot.json'), 'utf8')
);
const frontierRes = JSON.parse(
	fs.readFileSync(
		path.join(
			ROOT,
			'tests/e2e-benchmark/results/frontier-reasoning/config-B-openai-gpt63-astra/clean_reasoning_output.json'
		),
		'utf8'
	)
);
const cleanDocsDir = path.join(ROOT, 'tests/e2e-benchmark/documents/clean');
const csvFileName = fs.readdirSync(cleanDocsDir).find((f) => f.toLowerCase().endsWith('.csv'));
const lossRunCsvText = csvFileName ? fs.readFileSync(path.join(cleanDocsDir, csvFileName), 'utf8') : '';
const claimsJson = lossRunCsvText ? parseLossRunCsv(lossRunCsvText) : [];

const now = new Date().toISOString();
const orgId = 'org-pacific-ridge-staging';
const userId = 'user-staging-admin';
const sessionToken = 'staging_preview_session_pacific_ridge_2026';
const clientId = 'client-pacific-ridge-staging';
const engagementId = 'eng-pacific-ridge-staging';

// Clear prior staging rows idempotently
db.exec(`
	DELETE FROM engagements WHERE id = '${engagementId}';
	DELETE FROM clients WHERE id = '${clientId}';
	DELETE FROM sessions WHERE id = '${sessionToken}';
	DELETE FROM users WHERE id = '${userId}';
	DELETE FROM organizations WHERE id = '${orgId}';
`);

db.prepare(
	`INSERT INTO organizations (id, name, organization_type, industry_slug, jurisdiction, created_at) VALUES (?, ?, ?, ?, ?, ?)`
).run(orgId, 'Pacific Ridge Civil Infrastructure (Synthetic Staging)', 'business', 'civil-construction', 'BC, Canada', now);

const passwordHash = await hashPassword('StagingPreview2026!');
db.prepare(
	`INSERT INTO users (id, email, password_hash, role, name, organization_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`
).run(userId, 'consultant@captivestack.test', passwordHash, 'Admin', 'Kevin Day (Consultant)', orgId, now);

db.prepare(
	`INSERT INTO sessions (id, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)`
).run(sessionToken, userId, Math.floor(Date.now() / 1000) + 86400 * 7, now);

db.prepare(
	`INSERT INTO clients (id, organization_id, name, industry_slug, jurisdiction, primary_contact_name, primary_contact_email, created_at, updated_at)
	 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
).run(
	clientId,
	orgId,
	'Pacific Ridge Civil Infrastructure Ltd. (Synthetic)',
	'civil-construction',
	'BC, Canada',
	'Jordan Ellis, CFO',
	'cfo@pacificridge.synthetic.test',
	now,
	now
);

db.prepare(
	`INSERT INTO engagements (id, organization_id, client_id, title, status, lead_consultant_user_id, summary_notes, created_at, updated_at)
	 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
).run(
	engagementId,
	orgId,
	clientId,
	'2026 Preliminary Captive Suitability & Retention Assessment',
	'SuitabilityReview',
	userId,
	'Synthetic BC civil construction client benchmark ($85.2M revenue, 220 FTE, 75 vehicles, $18.2M equipment).',
	now,
	now
);

// Documents
const docDefs = [
	['doc-1', 'policy', '01_Commercial_General_Liability_Policy.pdf', 'application/pdf', 4],
	['doc-2', 'policy', '02_Commercial_Automobile_Policy.pdf', 'application/pdf', 3],
	['doc-3', 'policy', '03_Contractors_Equipment_and_Property_Package.pdf', 'application/pdf', 4],
	['doc-4', 'policy', '04_Excess_Cyber_DO_Policies.pdf', 'application/pdf', 5],
	['doc-5', 'endorsement', '05_Policy_Endorsements_Bundle.pdf', 'application/pdf', 3],
	['doc-6', 'loss_run', '06_Loss_Run_7Yr_Normalized.csv', 'text/csv', 1],
	['doc-7', 'premium_history', '07_Historical_Premium_Schedule_2019_2025.pdf', 'application/pdf', 2],
	['doc-8', 'exposure_schedule', '08_Historical_Exposure_Schedule_2019_2025.pdf', 'application/pdf', 2]
];
for (const [id, cat, fn, ft, pc] of docDefs) {
	db.prepare(
		`INSERT INTO engagement_documents (id, organization_id, engagement_id, document_category, file_name, file_type, blob_key, page_count, parse_status, extracted_summary, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Parsed', ?, ?)`
	).run(id, orgId, engagementId, cat, fn, ft, `staging/${fn}`, pc, `Reviewed ${fn}`, now);
}

// Canonical Policies + Coverages
const programPolicies = snapshot.insuranceProgram || [];
for (let i = 0; i < programPolicies.length; i++) {
	const p = programPolicies[i];
	const polId = `pol-staging-${i + 1}`;
	const isPkg = p.lineOfBusiness === 'Contractors Equipment' || p.lineOfBusiness === 'Commercial Property';
	db.prepare(
		`INSERT INTO insurance_policies (
			id, engagement_id, source_document_id, source_page_ref, carrier_name, policy_number,
			line_of_business, policy_period_start, policy_period_end, annual_premium, currency,
			coverage_trigger, canonical_key, premium_allocation_type, package_policy_number,
			verification_status, confidence, created_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'CAD', ?, ?, ?, ?, 'VERIFIED_PROVISION', 0.96, ?)`
	).run(
		polId,
		engagementId,
		'doc-1',
		'Page 1',
		p.carrierName,
		p.policyNumber,
		p.lineOfBusiness,
		p.policyPeriodStart,
		p.policyPeriodEnd,
		p.annualPremium,
		p.coverageTrigger || 'Occurrence',
		`${p.lineOfBusiness.toLowerCase()}|${p.policyPeriodStart}`,
		isPkg ? 'coverage_allocated' : 'standalone',
		isPkg ? p.policyNumber : null,
		now
	);

	for (const c of p.coverages || []) {
		db.prepare(
			`INSERT INTO policy_coverages (
				id, policy_id, engagement_id, source_document_id, source_page_ref, coverage_name,
				limit_amount, sublimit_amount, deductible_amount, aggregate_limit, verification_status
			) VALUES (?, ?, ?, 'doc-1', 'Page 1', ?, ?, ?, ?, ?, 'VERIFIED_PROVISION')`
		).run(
			crypto.randomUUID(),
			polId,
			engagementId,
			c.coverageName,
			c.limitAmount,
			c.sublimitAmount ?? null,
			c.deductibleAmount,
			c.aggregateLimit ?? null
		);
	}
}

// Endorsements
for (const e of snapshot.endorsements || []) {
	db.prepare(
		`INSERT INTO policy_endorsements (
			id, engagement_id, source_document_id, source_page_ref, endorsement_number, line_of_business,
			title, effect_summary, applied_to_canonical, created_at
		) VALUES (?, ?, 'doc-5', 'Page 1', ?, ?, ?, ?, 1, ?)`
	).run(crypto.randomUUID(), engagementId, e.endorsementNumber, e.lineOfBusiness, e.title, e.effectSummary, now);
}

// Historical Premiums & Exposures
for (const hp of snapshot.historicalPremiums || []) {
	db.prepare(
		`INSERT INTO historical_premiums (id, engagement_id, source_document_id, policy_year, line_of_business, premium_basis, amount, currency, is_missing, created_at)
		 VALUES (?, ?, 'doc-7', ?, ?, 'earned', ?, 'CAD', 0, ?)`
	).run(crypto.randomUUID(), engagementId, hp.policyYear, hp.lineOfBusiness, hp.amount, now);
}
for (const he of snapshot.historicalExposures || []) {
	db.prepare(
		`INSERT INTO historical_exposures (id, engagement_id, source_document_id, policy_year, exposure_type, value, unit, is_missing, created_at)
		 VALUES (?, ?, 'doc-8', ?, ?, ?, ?, 0, ?)`
	).run(crypto.randomUUID(), engagementId, he.policyYear, he.exposureType, he.value, he.unit || null, now);
}

// Loss Run + 330 Normalized Claims + Claims Snapshot
const lrId = 'lr-staging-1';
db.prepare(
	`INSERT INTO loss_runs (id, engagement_id, source_document_id, carrier_name, valuation_date, line_of_business, claim_count, total_incurred, created_at)
	 VALUES (?, ?, 'doc-6', 'Multi-Carrier Combined Loss Run', '2026-03-31', 'Multi-Line', ?, ?, ?)`
).run(lrId, engagementId, snapshot.deterministicClaimsAnalytics.totalClaims, snapshot.deterministicClaimsAnalytics.totalIncurred, now);

const retentionClaims: RetentionClaimInput[] = [];
for (const c of claimsJson) {
	const cNum = c.claimNumber ?? c.claim_number ?? null;
	const pYr = c.policyYear ?? c.policy_year ?? null;
	const lDate = c.lossDate ?? c.loss_date ?? null;
	const lob = c.lineOfBusiness ?? c.line_of_business ?? 'Unknown';
	const cStat = c.claimStatus ?? c.claim_status ?? 'Unknown';
	const paid = c.paidLoss ?? c.paid_loss ?? 0;
	const resv = c.outstandingReserve ?? c.outstanding_reserve ?? 0;
	const lae = c.lae ?? 0;
	const inc = c.incurredLoss ?? c.incurred_loss ?? 0;
	const rec = c.recoveries ?? 0;
	const ded = c.deductibleAmount ?? c.deductible_amount ?? null;
	db.prepare(
		`INSERT INTO claims (
			id, loss_run_id, engagement_id, source_document_id, claim_number, policy_year, loss_date,
			line_of_business, original_line_of_business, duplicate_status, claim_status,
			paid_loss, outstanding_reserve, lae, incurred_loss, recoveries, deductible_amount, description, verification_status
		) VALUES (?, ?, ?, 'doc-6', ?, ?, ?, ?, ?, 'unique', ?, ?, ?, ?, ?, ?, ?, ?, 'VERIFIED_PROVISION')`
	).run(
		crypto.randomUUID(),
		lrId,
		engagementId,
		cNum,
		pYr,
		lDate,
		lob,
		lob,
		cStat,
		paid,
		resv,
		lae,
		inc,
		rec,
		ded,
		c.description || null
	);
	retentionClaims.push({
		claimNumber: cNum,
		policyYear: pYr,
		lossDate: lDate,
		lineOfBusiness: lob,
		claimStatus: cStat,
		paidLoss: paid,
		outstandingReserve: resv,
		lae,
		incurredLoss: inc,
		recoveries: rec,
		deductibleAmount: ded,
		duplicateStatus: 'unique',
		description: c.description || null
	});
}

const ca = snapshot.deterministicClaimsAnalytics;
db.prepare(
	`INSERT INTO claims_analysis_snapshots (
		id, engagement_id, engine_version, total_claims, open_claims, total_paid, total_reserve,
		total_lae, total_incurred, average_severity, median_severity, largest_claim,
		large_loss_count, large_loss_threshold, top3_concentration_pct, historical_loss_ratio,
		years_analyzed, credibility_level, metrics_json, created_at
	) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
).run(
	crypto.randomUUID(),
	engagementId,
	ca.engineVersion,
	ca.totalClaims,
	ca.openClaims,
	ca.totalPaid,
	ca.totalReserve,
	ca.totalLae,
	ca.totalIncurred,
	ca.averageSeverity,
	ca.medianSeverity,
	ca.largestClaim,
	ca.largeLossCount,
	ca.largeLossThreshold,
	ca.top3ConcentrationPct,
	ca.completeHistoricalLossRatio,
	ca.yearsAnalyzed,
	ca.credibilityLevel,
	JSON.stringify(ca),
	now
);

// Preliminary Suitability + Separated Recommendation Structure
const lead = frontierRes.leadData;
const recStruct = {
	currentRecommendedArrangement:
		'Maintain traditional coverage on Excess Liability, Cyber, Commercial Property, and D&O while evaluating working-layer risk-financing options for Commercial Automobile, Commercial General Liability, and Contractors Equipment.',
	potentialRiskFinancingOpportunities: [
		'Joining an established member-owned construction group captive for Commercial Auto and CGL working layers.',
		'Higher deductible or partial retention structure on Contractors Equipment frequent minor physical damage claims.'
	],
	candidateRetentionScenarios: [
		{
			scenarioName: 'Auto Working Layer ($10k–$100k, $350k Agg)',
			lineOfBusiness: 'Commercial Automobile',
			description: 'Client retains $10k deductible; captive layer $10k–$100k per claim with $350k annual aggregate cap.',
			preliminaryHypothesisNote: 'Preliminary hypothesis only; requires prospective actuarial simulation and fronting quotes.'
		},
		{
			scenarioName: 'CGL Working Layer ($25k–$150k, $400k Agg)',
			lineOfBusiness: 'Commercial General Liability',
			description: 'Client retains $25k deductible; captive layer $25k–$150k per claim with $400k annual aggregate cap.',
			preliminaryHypothesisNote: 'Preliminary hypothesis only; open reserves require actuarial loss development (IBNR).'
		}
	],
	furtherFeasibilityRecommended: 'CONDITIONAL',
	conditionsBeforeProceeding: [
		'Obtain multi-valuation loss triangles for actuarial loss development (LDF/IBNR) review.',
		'Confirm letter-of-credit (LOC) capacity and surety bonding impact with banking partners.',
		'Verify group captive minimum premium and collateral requirements with a licensed broker.'
	]
};

db.prepare(
	`INSERT INTO suitability_decisions (
		id, engagement_id, overall_recommendation, executive_summary, structure_comparison_notes,
		key_assumptions_json, unresolved_issues_json, recommendation_structure_json, study_version, decision_status, created_at
	) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'v1', 'PENDING', ?)`
).run(
	crypto.randomUUID(),
	engagementId,
	lead.overallRecommendation,
	lead.executiveSummary,
	lead.structureComparisonNotes,
	JSON.stringify(lead.keyAssumptions || []),
	JSON.stringify(lead.unresolvedIssues || []),
	JSON.stringify(recStruct),
	now
);

for (const layer of lead.riskLayerAssessments || []) {
	db.prepare(
		`INSERT INTO risk_layer_assessments (
			id, engagement_id, line_of_business, proposed_layer_description, attachment_point,
			layer_limit, aggregate_cap_note, suitability_category, recommended_structure_hint,
			rationale, key_risks, missing_data_flags, confidence, created_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
	).run(
		crypto.randomUUID(),
		engagementId,
		layer.lineOfBusiness,
		layer.proposedLayerDescription,
		layer.attachmentPoint,
		layer.layerLimit,
		layer.aggregateCapNote,
		layer.suitabilityCategory,
		layer.recommendedStructureHint,
		layer.rationale,
		layer.keyRisks,
		layer.missingDataFlags,
		layer.confidence,
		now
	);
}

// Pre-computed Retrospective Retention Scenarios
const preScenarios = [
	{
		scenarioName: 'Auto Working Layer ($10k–$100k, $350k Agg)',
		lineOfBusiness: 'Commercial Automobile',
		basis: 'per_claim' as const,
		existingDeductible: 10000,
		proposedDeductible: 10000,
		attachmentPoint: 10000,
		layerLimit: 90000,
		aggregateRetentionLimit: 350000,
		lossBasisDeclared: 'ground_up' as const
	},
	{
		scenarioName: 'CGL Working Layer ($25k–$150k, $400k Agg)',
		lineOfBusiness: 'Commercial General Liability',
		basis: 'per_claim' as const,
		existingDeductible: 25000,
		proposedDeductible: 25000,
		attachmentPoint: 25000,
		layerLimit: 125000,
		aggregateRetentionLimit: 400000,
		lossBasisDeclared: 'ground_up' as const
	}
];

for (const sc of preScenarios) {
	const res = evaluateRetentionScenario(retentionClaims, sc);
	db.prepare(
		`INSERT INTO retention_scenarios (
			id, engagement_id, scenario_name, line_of_business, retention_basis,
			existing_deductible, proposed_deductible, attachment_point, layer_limit,
			aggregate_retention_limit, result_json, data_suitability_status, requested_by, created_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'consultant', ?)`
	).run(
		crypto.randomUUID(),
		engagementId,
		sc.scenarioName,
		res.canonicalLineOfBusiness,
		sc.basis,
		sc.existingDeductible,
		sc.proposedDeductible,
		sc.attachmentPoint,
		sc.layerLimit,
		sc.aggregateRetentionLimit,
		JSON.stringify(res),
		res.dataSuitabilityStatus,
		now
	);
}

// Actionable Outstanding Questions
db.prepare(
	`INSERT INTO missing_info_requests (
		id, engagement_id, category, question, rationale, priority, status, affected_area, can_continue_without, created_at
	) VALUES (?, ?, ?, ?, ?, ?, 'Open', ?, 1, ?)`
).run(
	crypto.randomUUID(),
	engagementId,
	'Banking & Collateral',
	'What available credit facility capacity exists for a bank letter of credit (LOC) without constraining your civil construction surety bonding program?',
	'Group captives and fronted retention programs require collateral for unpaid loss reserves; surety underwriters review LOC encumbrances closely.',
	'Recommended',
	'Risk Retention & Capital Financing',
	now
);

db.prepare(
	`INSERT INTO missing_info_requests (
		id, engagement_id, category, question, rationale, priority, status, affected_area, can_continue_without, created_at
	) VALUES (?, ?, ?, ?, ?, ?, 'Open', ?, 1, ?)`
).run(
	crypto.randomUUID(),
	engagementId,
	'Claims Valuation History',
	'Can your broker provide annual historical valuation snapshots (2020–2025 loss triangles) to support actuarial loss development?',
	'Required before moving from preliminary suitability to a full prospective actuarial feasibility study.',
	'Required',
	'Prospective Actuarial Feasibility',
	now
);

// Human-Readable Activity Events
const events = [
	['insurance_document_review', 'program_reconciled', 'Reviewed 8 insurance documents and reconciled 7 active coverages ($952,500 annual premium).', 'Policy endorsements applied to effective deductibles and sublimits.', 'success'],
	['claims_analysis', 'claims_analyzed', 'Analyzed 330 historical claims across 7 policy years (PY 2019–2025).', 'Calculated complete historical loss ratio of 75.28% on matched earned premiums.', 'success'],
	['captive_suitability', 'suitability_completed', 'Compared 7 risk-financing pathways across all 7 insurance coverages.', 'Identified Commercial Auto, CGL, and Contractors Equipment as candidates for further retention analysis.', 'success'],
	['risk_retention_analysis', 'retention_scenario_run', 'Evaluated 2 retrospective historical retention scenarios for Auto and CGL.', 'Results reflect reported historical losses only; actuarial review required before final structure.', 'info']
];
for (const [stage, type, headline, detail, severity] of events) {
	db.prepare(
		`INSERT INTO engagement_activity_events (id, engagement_id, stage, event_type, headline, detail, severity, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
	).run(crypto.randomUUID(), engagementId, stage, type, headline, detail, severity, now);
}

console.log(`✅ Seeded local staging preview DB: ${dbPath}`);
console.log(`   Engagement URL: http://localhost:4173/workspace/${engagementId}`);
console.log(`   Session Cookie: captivestack_session=${sessionToken}`);
