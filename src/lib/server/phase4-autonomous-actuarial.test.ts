import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
// @ts-expect-error node:sqlite is built-in in Node 24+
import { DatabaseSync } from 'node:sqlite';
import { eq } from 'drizzle-orm';
import { getDb } from './db';
import {
	clients,
	engagements,
	organizations,
	professionalReviews,
	studyRuns,
	studyTaskNodes
} from './db/schema';
import { canAccessOrganization } from './auth/tenancy';
import {
	canIssueFormalActuarialApproval,
	checkRateLimit,
	resetRateLimitsForTests,
	sanitizeExternalResearchQuery
} from './security/guards';
import {
	evaluateStudyBudget,
	executeIdempotentCheckpoint,
	executeLeadConsultantTool,
	recoverInterruptedStudyRuns,
	startDurableStudyRun,
	transitionStudyRunStatus
} from './workflow/durable-runner';
import { validateMethodologyReviewOutput } from './agents/actuarial-methodology-review';
import { evaluateRetentionScenario } from './analytics/retention-model';

function createInMemoryD1() {
	const sqlite = new DatabaseSync(':memory:');
	const drizzleDir = path.join(process.cwd(), 'drizzle');
	const sqlFiles = fs
		.readdirSync(drizzleDir)
		.filter((f) => f.endsWith('.sql'))
		.sort();
	for (const f of sqlFiles) {
		const content = fs.readFileSync(path.join(drizzleDir, f), 'utf8');
		const stmts = content
			.split('--> statement-breakpoint')
			.map((s) => s.trim())
			.filter(Boolean);
		for (const stmt of stmts) {
			sqlite.exec(stmt);
		}
	}
	const d1Shim: any = {
		prepare(sql: string) {
			let bound: any[] = [];
			const stmtObj: any = {
				bind(...args: any[]) {
					bound = args;
					return stmtObj;
				},
				async all() {
					return { results: sqlite.prepare(sql).all(...bound), success: true, meta: {} };
				},
				async raw() {
					return sqlite
						.prepare(sql)
						.all(...bound)
						.map((r: any) => Object.values(r));
				},
				async run() {
					return { success: true, meta: sqlite.prepare(sql).run(...bound) };
				},
				async first() {
					return sqlite.prepare(sql).get(...bound) ?? null;
				}
			};
			return stmtObj;
		}
	};
	return getDb(d1Shim);
}

describe('Phase 2 — Security Verification, Multi-Tenant Isolation & Query Sanitization', () => {
	it('enforces strict tenant isolation across two synthetic organizations', () => {
		const tenantAUser = { id: 'u-a', role: 'AssociationMember' as const, organizationId: 'org-A' };
		const tenantBUser = { id: 'u-b', role: 'AssociationMember' as const, organizationId: 'org-B' };
		const adminUser = { id: 'u-adm', role: 'Admin' as const, organizationId: null };

		assert.equal(canAccessOrganization(tenantAUser, 'org-A'), true);
		assert.equal(canAccessOrganization(tenantAUser, 'org-B'), false);
		assert.equal(canAccessOrganization(tenantBUser, 'org-A'), false);
		assert.equal(canAccessOrganization(tenantAUser, null), false);
		assert.equal(canAccessOrganization(adminUser, 'org-B'), true);
	});

	it('strips confidential client names, policy numbers, FEINs, and emails from external search queries', () => {
		const res = sanitizeExternalResearchQuery(
			'Pacific Ridge Civil Infrastructure Ltd. CGL loss cost benchmark POL-2025-9912 cfo@pacificridge.ca 12-3456789',
			{
				clientNames: ['Pacific Ridge Civil Infrastructure Ltd.'],
				policyNumbers: ['POL-2025-9912'],
				emails: ['cfo@pacificridge.ca']
			}
		);
		assert.equal(res.hadConfidentialLeakAttempt, true);
		assert.ok(!res.sanitizedQuery.includes('Pacific Ridge'));
		assert.ok(!res.sanitizedQuery.includes('POL-2025-9912'));
		assert.ok(!res.sanitizedQuery.includes('cfo@pacificridge.ca'));
		assert.ok(!res.sanitizedQuery.includes('12-3456789'));
		assert.ok(res.sanitizedQuery.includes('CGL loss cost benchmark'));
	});

	it('blocks unverified or non-actuary users from issuing formal actuarial approval', () => {
		assert.equal(
			canIssueFormalActuarialApproval({
				role: 'AdviserReviewer',
				professionalCredentials: 'FCAS',
				credentialVerified: false
			}).allowed,
			false
		);
		assert.equal(
			canIssueFormalActuarialApproval({
				role: 'AdviserReviewer',
				professionalCredentials: 'CPA',
				credentialVerified: true
			}).allowed,
			false
		);
		assert.equal(
			canIssueFormalActuarialApproval({
				role: 'AdviserReviewer',
				professionalCredentials: 'FCAS, MAAA',
				credentialVerified: true
			}).allowed,
			true
		);
	});

	it('enforces sliding-window rate limiting on sensitive endpoints', () => {
		resetRateLimitsForTests();
		const r1 = checkRateLimit('user-1', 2, 60_000, 1000);
		const r2 = checkRateLimit('user-1', 2, 60_000, 2000);
		const r3 = checkRateLimit('user-1', 2, 60_000, 3000);
		assert.equal(r1.allowed, true);
		assert.equal(r2.allowed, true);
		assert.equal(r3.allowed, false);
		assert.ok(r3.retryAfterSeconds >= 1);
	});
});

describe('Phases 1, 3, 4, 8 & 9 — Durable Runs, New Program Pathway, Dynamic Tools & Retention Hardening', () => {
	it('supports durable background execution, idempotent checkpoints, recovery, and budget limits', async () => {
		const db = createInMemoryD1();
		const now = new Date().toISOString();
		await db.insert(organizations).values({ id: 'org-1', name: 'Org 1', createdAt: now });
		await db.insert(clients).values({ id: 'cli-1', organizationId: 'org-1', name: 'Golf Classic Co', createdAt: now, updatedAt: now });
		await db.insert(engagements).values({
			id: 'eng-new-1',
			organizationId: 'org-1',
			clientId: 'cli-1',
			title: 'Hole-in-One Prize Indemnity',
			status: 'Intake',
			createdAt: now,
			updatedAt: now
		});

		// Start New Insurance Program pathway (no historical policies/loss runs required)
		const run = await startDurableStudyRun(db, {
			engagementId: 'eng-new-1',
			engagementType: 'new_program',
			newProgramSpec: {
				productName: 'Charity Golf Hole-in-One Prize Indemnity',
				riskDescription: 'Amateur golfers attempting a 165-yard par-3 hole-in-one.',
				proposedCoverageAndEligibility: 'Verified amateur participants only.',
				expectedInsuredPopulation: '2,000 amateur tournament shots',
				exposureUnitsDescription: 'Individual par-3 tee shots',
				estimatedAnnualExposureUnits: 2000,
				proposedPolicyLimit: 50000,
				potentialExclusions: ['Professional golfers', 'Unwitnessed shots']
			},
			budgets: { maxIterations: 5, maxRevisions: 2, budgetUsd: 2.0, maxDurationSec: 300 }
		});
		assert.equal(run.status, 'Queued');
		assert.equal(run.engagementType, 'new_program');

		// Verify historical-only DAG nodes were skipped for new_program
		const nodes = await db.query.studyTaskNodes.findMany({
			where: eq(studyTaskNodes.engagementId, 'eng-new-1')
		});
		const claimsNode = nodes.find((n) => n.specialistRole === 'claims_and_exposure_analysis');
		const researchNode = nodes.find((n) => n.specialistRole === 'actuarial_research');
		assert.equal(claimsNode?.status, 'Skipped');
		assert.equal(researchNode?.status, 'Ready');

		// Idempotent checkpointing (executes once, returns cached on retry)
		let execCount = 0;
		const step1 = await executeIdempotentCheckpoint(db, {
			studyRunId: run.id,
			engagementId: 'eng-new-1',
			stepKey: 'actuarial_research',
			idempotencyKey: `${run.id}:research:v1`,
			humanStepLabel: 'Researching comparable insurance risks',
			executor: async () => {
				execCount += 1;
				return { output: { pBase: 0.00008 }, costUsd: 0.02 };
			}
		});
		const step1Retry = await executeIdempotentCheckpoint(db, {
			studyRunId: run.id,
			engagementId: 'eng-new-1',
			stepKey: 'actuarial_research',
			idempotencyKey: `${run.id}:research:v1`,
			humanStepLabel: 'Researching comparable insurance risks',
			executor: async () => {
				execCount += 1;
				return { output: { pBase: 0.99 }, costUsd: 0.02 };
			}
		});
		assert.equal(execCount, 1);
		assert.equal(step1.fromCache, false);
		assert.equal(step1Retry.fromCache, true);
		assert.equal(step1Retry.output.pBase, 0.00008);

		// Simulate interrupted run (stale heartbeat) and verify automatic recovery
		const staleTime = new Date(Date.now() - 300_000).toISOString();
		await db.update(studyRuns).set({ status: 'Running', lastHeartbeatAt: staleTime }).where(eq(studyRuns.id, run.id));
		const recovered = await recoverInterruptedStudyRuns(db, 'eng-new-1', 60_000);
		assert.deepEqual(recovered, [run.id]);

		// Dynamic Lead Consultant tool: challenge + invalidate prior professional approval
		await db.insert(professionalReviews).values({
			id: 'pr-1',
			engagementId: 'eng-new-1',
			reviewStatus: 'Approved',
			reviewerName: 'Actuary A, FCAS',
			professionalRole: 'CasualtyActuary',
			scopeOfReview: 'Pricing',
			reviewedStudyVersion: 'v1',
			createdAt: now,
			updatedAt: now
		});
		const chal = await executeLeadConsultantTool(db, {
			studyRunId: run.id,
			engagementId: 'eng-new-1',
			studyId: run.studyId!,
			toolName: 'challenge_and_revise_task',
			args: { specialistRole: 'actuarial_modelling', feedback: 'Test overdispersed skill heterogeneity.' }
		});
		assert.equal(chal.invalidatedReviews, 1);

		// Budget enforcement
		const overBudget = evaluateStudyBudget({
			iterationCount: 2,
			maxIterations: 10,
			revisionCount: 0,
			maxRevisions: 3,
			spentUsd: 5.25,
			budgetUsd: 5.0,
			startedAt: now,
			maxDurationSec: 900
		});
		assert.equal(overBudget.withinBudget, false);
		assert.equal(overBudget.breachedLimit, 'spend_usd');

		// Pause & Cancel transitions
		await transitionStudyRunStatus(db, run.id, 'Paused', { reason: 'User paused' });
		const paused = await db.query.studyRuns.findFirst({ where: eq(studyRuns.id, run.id) });
		assert.equal(paused?.status, 'Paused');
	});

	it('rejects superficial rubber-stamp methodology reviews', () => {
		const bad = validateMethodologyReviewOutput({
			verdict: 'ACCEPTABLE_WITH_QUALIFICATIONS',
			specificFindings: [],
			recommendedCorrectiveActions: []
		});
		assert.equal(bad.valid, false);
	});

	it('flags mixed-currency claims and policy-limit right-censoring in retrospective retention engine', () => {
		const res = evaluateRetentionScenario(
			[
				{ claimNumber: '1', policyYear: 2024, lineOfBusiness: 'Commercial Automobile', paidLoss: 500000, outstandingReserve: 0, incurredLoss: 500000, policyLimitAmount: 500000, currency: 'CAD' },
				{ claimNumber: '2', policyYear: 2024, lineOfBusiness: 'Commercial Automobile', paidLoss: 20000, outstandingReserve: 0, incurredLoss: 20000, currency: 'USD' }
			],
			{
				scenarioName: 'Mixed Currency Check',
				lineOfBusiness: 'Commercial Automobile',
				basis: 'per_claim',
				existingDeductible: 10000,
				proposedDeductible: 10000,
				attachmentPoint: 10000,
				layerLimit: 100000,
				aggregateRetentionLimit: null
			}
		);
		assert.equal(res.dataSuitabilityStatus, 'UNSUITABLE_INSUFFICIENT_DATA');
		assert.ok(res.dataFlags.some((f) => f.code === 'MIXED_CURRENCY_DATA'));
		assert.ok(res.dataFlags.some((f) => f.code === 'POTENTIAL_RIGHT_CENSORING'));
	});
});
