import { error, fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { desc, eq } from 'drizzle-orm';
import { getDb } from '$lib/server/db';
import {
	actuarialCalculationRuns,
	agentRuns,
	agentTasks,
	auditLogs,
	claims,
	claimsAnalysisSnapshots,
	DECISION_GATE_STATUSES,
	DOCUMENT_CATEGORIES,
	documentRecords,
	engagementActivityEvents,
	engagementDocuments,
	engagements,
	feasibilityStudies,
	historicalExposures,
	historicalPremiums,
	insurancePolicies,
	lossRuns,
	methodologyReviews,
	missingInfoRequests,
	modelUsageLogs,
	policyCoverages,
	policyEndorsements,
	policyProvisions,
	PROFESSIONAL_REVIEW_STATUSES,
	PROFESSIONAL_ROLES,
	professionalReviews,
	reconciliationConflicts,
	researchArtifacts,
	retentionScenarios,
	riskLayerAssessments,
	studyAssumptions,
	studyRuns,
	studyTaskNodes,
	suitabilityDecisions,
	type DecisionGateStatus,
	type DocumentCategory,
	type ProfessionalReviewStatus,
	type ProfessionalRole
} from '$lib/server/db/schema';
import { canAccessOrganization } from '$lib/server/auth/tenancy';
import { canIssueFormalActuarialApproval } from '$lib/server/security/guards';
import {
	isAllowedDocumentType,
	MAX_DOCUMENT_UPLOAD_BYTES
} from '$lib/server/storage/signing';
import { analyzeInsuranceProgramDocument } from '$lib/server/extraction/program';
import { runClaimsAnalysisAgent } from '$lib/server/agents/claims-analysis';
import {
	computeDeterministicClaimsAnalytics,
	type PremiumBasis
} from '$lib/server/analytics/claims';
import { evaluateDataQualityGate } from '$lib/server/analytics/data-quality-gate';
import {
	evaluateRetentionScenario,
	type RetentionScenarioParams
} from '$lib/server/analytics/retention-model';
import {
	persistDocumentFindingsIdempotently,
	reconcileEngagementProgram
} from '$lib/server/reconciliation/program';
import {
	runIndependentReviewAgent,
	runPreliminarySuitabilityOrchestration,
	type IndependentReviewOutput
} from '$lib/server/agents/lead-consultant';
import {
	ensureFeasibilityStudyInitialized,
	invalidateApprovedReviewsOnMaterialChange,
	recordActivityEvent,
	requestSpecialistTaskRevision,
	saveStudyAssumption,
	type FeasibilitySpecialistRole
} from '$lib/server/agents/feasibility-orchestrator';
import {
	computeEngagementProgression,
	resolveWorkspacePermissions
} from '$lib/server/workspace/progression';

function sanitizeFileName(name: string): string {
	return name.replace(/[^a-zA-Z0-9._-]/g, '_');
}

export const load: PageServerLoad = async ({ params, locals, platform, url }) => {
	if (!locals.user) {
		throw redirect(303, `/login?redirectTo=${encodeURIComponent(url.pathname)}`);
	}

	if (!platform?.env?.DB) {
		throw error(503, 'Database binding unavailable.');
	}

	const db = getDb(platform.env.DB);
	const engagement = await db.query.engagements.findFirst({
		where: eq(engagements.id, params.engagementId),
		with: {
			client: true,
			documents: {
				orderBy: [desc(engagementDocuments.createdAt)]
			},
			policies: {
				with: {
					coverages: true,
					provisions: true
				},
				orderBy: [desc(insurancePolicies.createdAt)]
			},
			provisions: true,
			missingInfoRequests: {
				orderBy: [desc(missingInfoRequests.createdAt)]
			},
			lossRuns: {
				orderBy: [desc(lossRuns.createdAt)]
			},
			claims: true,
			claimsSnapshots: {
				orderBy: [desc(claimsAnalysisSnapshots.createdAt)],
				limit: 5
			},
			riskLayerAssessments: {
				orderBy: [desc(riskLayerAssessments.createdAt)]
			},
			suitabilityDecisions: {
				orderBy: [desc(suitabilityDecisions.createdAt)],
				limit: 5
			},
			endorsements: {
				orderBy: [desc(policyEndorsements.createdAt)]
			},
			reconciliationConflicts: {
				orderBy: [desc(reconciliationConflicts.createdAt)]
			},
			historicalPremiums: true,
			historicalExposures: true,
			professionalReviews: {
				orderBy: [desc(professionalReviews.updatedAt)]
			},
			activityEvents: {
				orderBy: [desc(engagementActivityEvents.createdAt)],
				limit: 40
			},
			retentionScenarios: {
				orderBy: [desc(retentionScenarios.createdAt)],
				limit: 20
			},
			studyAssumptions: {
				orderBy: [desc(studyAssumptions.updatedAt)]
			},
			studyRuns: {
				orderBy: [desc(studyRuns.startedAt)],
				limit: 5
			},
			researchArtifacts: {
				orderBy: [desc(researchArtifacts.createdAt)],
				limit: 20
			},
			actuarialCalculationRuns: {
				orderBy: [desc(actuarialCalculationRuns.createdAt)],
				limit: 25
			},
			methodologyReviews: {
				orderBy: [desc(methodologyReviews.createdAt)],
				limit: 5
			},
			agentRuns: {
				orderBy: [desc(agentRuns.startedAt)],
				limit: 10
			}
		}
	});

	if (!engagement) {
		throw error(404, 'Client engagement not found.');
	}

	if (!canAccessOrganization(locals.user, engagement.organizationId)) {
		throw error(403, 'Forbidden: you do not have access to this engagement.');
	}

	const permissions = resolveWorkspacePermissions(locals.user.role);
	const requestedView = url.searchParams.get('view') as 'client' | 'consultant' | 'reviewer' | null;
	const activeView =
		requestedView && permissions.allowedViews.includes(requestedView)
			? requestedView
			: permissions.defaultView;

	const programWideFindings = (engagement.provisions || []).filter((p) => !p.policyId);
	const latestClaimsSnapshot = engagement.claimsSnapshots?.[0] ?? null;
	const latestClaimsMetrics = latestClaimsSnapshot
		? JSON.parse(latestClaimsSnapshot.metricsJson)
		: null;
	const latestSuitability = engagement.suitabilityDecisions?.[0] ?? null;
	const parsedRecommendationStructure = latestSuitability?.recommendationStructureJson
		? JSON.parse(latestSuitability.recommendationStructureJson)
		: null;

	// Fetch latest independent review task output if present (never expose model IDs to client view)
	const latestIndepTask = await db.query.agentTasks.findFirst({
		where: eq(agentTasks.engagementId, engagement.id),
		orderBy: [desc(agentTasks.createdAt)]
	});
	const indepTasks = await db.query.agentTasks.findMany({
		where: eq(agentTasks.engagementId, engagement.id),
		orderBy: [desc(agentTasks.createdAt)],
		limit: 30
	});
	const latestReviewTask = indepTasks.find(
		(t) => t.agentId === 'independent_review' && t.status === 'Completed' && t.outputJson
	);
	let independentReviewOutput: IndependentReviewOutput | null = null;
	if (latestReviewTask?.outputJson) {
		try {
			independentReviewOutput = JSON.parse(latestReviewTask.outputJson) as IndependentReviewOutput;
		} catch {
			independentReviewOutput = null;
		}
	}

	// Deterministic Data-Quality Gate
	const failedTasksList = indepTasks
		.filter((t) => t.status === 'Failed')
		.map((t) => ({ agentId: t.agentId, errorMessage: t.errorMessage }));
	const dataQualityGate = evaluateDataQualityGate({
		documents: (engagement.documents || []).map((d) => ({
			fileName: d.fileName,
			documentCategory: d.documentCategory,
			parseStatus: d.parseStatus
		})),
		canonicalPolicyCount: (engagement.policies || []).length,
		canonicalLinesOfBusiness: (engagement.policies || []).map((p) => p.lineOfBusiness),
		conflicts: (engagement.reconciliationConflicts || []).map((c) => ({
			conflictType: c.conflictType,
			severity: c.severity,
			status: c.status,
			lineOfBusiness: c.lineOfBusiness,
			description: c.description
		})),
		historicalPremiums: (engagement.historicalPremiums || []).map((h) => ({
			policyYear: h.policyYear,
			lineOfBusiness: h.lineOfBusiness,
			isMissing: h.isMissing
		})),
		historicalExposures: (engagement.historicalExposures || []).map((e) => ({
			policyYear: e.policyYear,
			exposureType: e.exposureType,
			isMissing: e.isMissing
		})),
		claimsAnalytics: latestClaimsMetrics,
		missingInfoRequests: (engagement.missingInfoRequests || []).map((m) => ({
			priority: m.priority,
			status: m.status,
			question: m.question
		})),
		failedAgentTasks: failedTasksList
	});

	// 9-Stage Plain-English Progression
	const progression = computeEngagementProgression({
		hasClientProfile: Boolean(engagement.client?.name),
		totalDocuments: (engagement.documents || []).length,
		parsedDocuments: (engagement.documents || []).filter((d) => d.parseStatus === 'Parsed').length,
		failedDocuments: (engagement.documents || []).filter((d) => d.parseStatus === 'Failed').length,
		canonicalPoliciesCount: (engagement.policies || []).length,
		openHighConflictsCount: (engagement.reconciliationConflicts || []).filter(
			(c) => c.status === 'Open' && c.severity === 'High'
		).length,
		totalClaimsCount: latestClaimsSnapshot?.totalClaims || 0,
		hasClaimsSnapshot: Boolean(latestClaimsSnapshot),
		openRequiredQuestionsCount: (engagement.missingInfoRequests || []).filter(
			(m) => m.status === 'Open' && m.priority === 'Required'
		).length,
		dataQualityGate,
		hasSuitabilityDecision: Boolean(latestSuitability),
		retentionScenariosCount: (engagement.retentionScenarios || []).length,
		hasIndependentAiReview: Boolean(independentReviewOutput),
		independentReviewVerdict: independentReviewOutput?.reviewVerdict ?? null,
		professionalReviews: (engagement.professionalReviews || []).map((r) => ({
			reviewStatus: r.reviewStatus,
			professionalRole: r.professionalRole,
			reviewerName: r.reviewerName
		})),
		hasRunningRun: (engagement.agentRuns || []).some((r) => r.status === 'Running')
	});

	const hasApprovedProfReview = (engagement.professionalReviews || []).some(
		(r) => r.reviewStatus === 'Approved' || r.reviewStatus === 'ApprovedWithQualifications'
	);
	const reportStatusLabel = hasApprovedProfReview
		? 'Professionally Reviewed'
		: independentReviewOutput
			? 'AI-Reviewed Draft (Awaiting Professional Review)'
			: latestSuitability
				? 'Preliminary Draft'
				: 'Not Yet Generated';

	const parsedRetentionScenarios = (engagement.retentionScenarios || []).map((sc) => ({
		...sc,
		parsedResult: JSON.parse(sc.resultJson)
	}));

	// Persistent feasibility study DAG (for Consultant & Reviewer views)
	const { study: feasibilityStudy, nodes: studyTaskNodes } = permissions.canManageReconciliation ||
		permissions.canSubmitProfessionalReview
		? await ensureFeasibilityStudyInitialized(db, engagement.id, latestSuitability?.studyVersion || 'v1')
		: { study: null, nodes: [] };

	// Only expose technical usage logs to authorized Consultant/Admin users — NEVER to normal Client view
	const usageLogs =
		permissions.canAccessAdminAgents && activeView === 'consultant'
			? await db.query.modelUsageLogs.findMany({
					where: eq(modelUsageLogs.engagementId, engagement.id),
					orderBy: [desc(modelUsageLogs.createdAt)],
					limit: 20
				})
			: [];

	// Strip agentRuns technical summaries & model/provider IDs in client view
	const latestStudyRun = engagement.studyRuns?.[0] ?? null;
	const safeEngagement =
		activeView === 'client'
			? {
					...engagement,
					agentRuns: [],
					methodologyReviews: (engagement.methodologyReviews || []).map((mr) => ({
						...mr,
						reviewerProvider: 'independent_ai',
						reviewerModel: 'redacted'
					}))
				}
			: engagement;

	return {
		user: locals.user,
		permissions,
		activeView,
		engagement: safeEngagement,
		latestStudyRun: latestStudyRun
			? {
					id: latestStudyRun.id,
					status: latestStudyRun.status,
					engagementType: latestStudyRun.engagementType,
					currentStepLabel: latestStudyRun.currentStepLabel,
					waitingReason: latestStudyRun.waitingReason,
					checkpointSeq: latestStudyRun.checkpointSeq,
					startedAt: latestStudyRun.startedAt,
					lastHeartbeatAt: latestStudyRun.lastHeartbeatAt,
					completedAt: latestStudyRun.completedAt
				}
			: null,
		programWideFindings,
		latestClaimsSnapshot,
		latestClaimsMetrics,
		latestSuitability,
		parsedRecommendationStructure,
		independentReviewOutput,
		dataQualityGate,
		progression,
		reportStatusLabel,
		parsedRetentionScenarios,
		feasibilityStudy,
		studyTaskNodes,
		usageLogs,
		latestRunStatus: engagement.agentRuns?.[0]?.status ?? null,
		hasLatestIndepTask: Boolean(latestIndepTask),
		documentCategories: [...DOCUMENT_CATEGORIES],
		professionalRoles: [...PROFESSIONAL_ROLES],
		professionalReviewStatuses: [...PROFESSIONAL_REVIEW_STATUSES]
	};
};

export const actions: Actions = {
	uploadDocument: async ({ request, params, platform, locals }) => {
		if (!locals.user) return fail(401, { error: 'Authentication required.' });
		if (!platform?.env?.DB) return fail(503, { error: 'Database binding unavailable.' });

		const db = getDb(platform.env.DB);
		const engagement = await db.query.engagements.findFirst({
			where: eq(engagements.id, params.engagementId)
		});
		if (!engagement) return fail(404, { error: 'Engagement not found.' });
		if (!canAccessOrganization(locals.user, engagement.organizationId)) {
			return fail(403, { error: 'Forbidden.' });
		}

		const formData = await request.formData();
		const file = formData.get('file');
		const rawCategory = formData.get('documentCategory')?.toString() || 'policy';
		const documentCategory: DocumentCategory = (DOCUMENT_CATEGORIES as readonly string[]).includes(rawCategory)
			? (rawCategory as DocumentCategory)
			: 'other';

		if (!file || !(file instanceof File) || file.size === 0) {
			return fail(400, { error: 'Please select a non-empty insurance document to upload.' });
		}

		if (file.size > MAX_DOCUMENT_UPLOAD_BYTES) {
			return fail(413, { error: 'File exceeds the 25MB upload limit.' });
		}

		const fileType = file.type || 'application/octet-stream';
		if (!isAllowedDocumentType(file.name, fileType)) {
			return fail(415, { error: 'Unsupported file type. Allowed: PDF, CSV, XLS, XLSX, DOCX, TXT.' });
		}

		if (!platform.env.DOCUMENTS_BUCKET) {
			return fail(503, { error: 'Cloudflare R2 bucket (DOCUMENTS_BUCKET) is not bound.' });
		}

		const now = new Date().toISOString();
		const documentRecordId = crypto.randomUUID();
		const engagementDocId = crypto.randomUUID();
		const safeName = sanitizeFileName(file.name);
		const orgPrefix = engagement.organizationId ? `orgs/${engagement.organizationId}/` : '';
		const blobKey = `${orgPrefix}engagements/${engagement.id}/${documentRecordId}_${safeName}`;

		const bytes = await file.arrayBuffer();
		await platform.env.DOCUMENTS_BUCKET.put(blobKey, bytes, {
			httpMetadata: { contentType: fileType }
		});

		await db.insert(documentRecords).values({
			id: documentRecordId,
			organizationId: engagement.organizationId ?? null,
			parentEntityType: 'Project',
			parentId: engagement.id,
			fileName: file.name,
			blobKey,
			fileType,
			status: 'Verified',
			createdAt: now
		});

		await db.insert(engagementDocuments).values({
			id: engagementDocId,
			organizationId: engagement.organizationId ?? null,
			engagementId: engagement.id,
			documentRecordId,
			documentCategory,
			fileName: file.name,
			fileType,
			blobKey,
			parseStatus: 'Pending',
			createdAt: now
		});

		await db.insert(auditLogs).values({
			id: crypto.randomUUID(),
			userId: locals.user.id,
			action: 'ENGAGEMENT_DOCUMENT_UPLOADED',
			targetEntity: `Engagement:${engagement.id}`,
			details: JSON.stringify({ engagementDocId, fileName: file.name, documentCategory }),
			timestamp: now
		});

		return {
			uploadSuccess: true,
			uploadedFileName: file.name
		};
	},

	analyzeDocument: async ({ request, params, platform, locals }) => {
		if (!locals.user) return fail(401, { error: 'Authentication required.' });
		if (!platform?.env?.DB) return fail(503, { error: 'Database binding unavailable.' });

		const db = getDb(platform.env.DB);
		const engagement = await db.query.engagements.findFirst({
			where: eq(engagements.id, params.engagementId),
			with: { client: true }
		});
		if (!engagement) return fail(404, { error: 'Engagement not found.' });
		if (!canAccessOrganization(locals.user, engagement.organizationId)) {
			return fail(403, { error: 'Forbidden.' });
		}

		const formData = await request.formData();
		const documentId = formData.get('documentId')?.toString() || '';
		if (!documentId) return fail(400, { error: 'Missing documentId.' });

		const doc = await db.query.engagementDocuments.findFirst({
			where: eq(engagementDocuments.id, documentId)
		});
		if (!doc || doc.engagementId !== engagement.id) {
			return fail(404, { error: 'Document not found in this engagement.' });
		}

		if (!platform.env.DOCUMENTS_BUCKET) {
			return fail(503, { error: 'Cloudflare R2 bucket (DOCUMENTS_BUCKET) is not bound.' });
		}

		const obj = await platform.env.DOCUMENTS_BUCKET.get(doc.blobKey);
		if (!obj) {
			return fail(404, { error: 'Document file not found in R2 storage.' });
		}

		const bytes = new Uint8Array(await obj.arrayBuffer());
		const now = new Date().toISOString();

		try {
			const existingDocs = await db.query.engagementDocuments.findMany({
				where: eq(engagementDocuments.engagementId, engagement.id)
			});

			const result = await analyzeInsuranceProgramDocument({
				bytes,
				fileName: doc.fileName,
				mimeType: doc.fileType,
				documentCategory: doc.documentCategory,
				clientName: engagement.client?.name || 'Client',
				industrySlug: engagement.client?.industrySlug || 'other',
				jurisdiction: engagement.client?.jurisdiction || 'OTHER',
				existingEngagementDocs: existingDocs.map((d) => ({
					fileName: d.fileName,
					documentCategory: d.documentCategory
				})),
				env: platform.env,
				db,
				engagementId: engagement.id
			});

			// Persist raw findings idempotently, then rebuild canonical policies/conflicts/history
			await persistDocumentFindingsIdempotently({
				db,
				engagementId: engagement.id,
				sourceDocumentId: doc.id,
				documentCategory: doc.documentCategory,
				provider: result.provider,
				model: result.model,
				pageCount: result.pageCount,
				analysis: result.analysis
			});

			const reconciliation = await reconcileEngagementProgram(db, engagement.id);

			await db
				.update(engagementDocuments)
				.set({
					parseStatus: 'Parsed',
					pageCount: result.pageCount,
					extractedSummary: result.analysis.executiveSummary
				})
				.where(eq(engagementDocuments.id, doc.id));

			if (engagement.status === 'Intake') {
				await db
					.update(engagements)
					.set({ status: 'ProgramAnalysis', updatedAt: now })
					.where(eq(engagements.id, engagement.id));
			}

			return {
				analysisSuccess: true,
				modelUsed: `${result.provider}/${result.model}`,
				policiesExtracted: reconciliation.canonicalPolicyCount,
				missingInfoCreated: reconciliation.deduplicatedMissingInfoCount,
				conflictsDetected: reconciliation.conflictsCount
			};
		} catch (err: any) {
			await db
				.update(engagementDocuments)
				.set({ parseStatus: 'Failed' })
				.where(eq(engagementDocuments.id, doc.id));
			return fail(502, { error: err?.message || 'AI program extraction failed.' });
		}
	},

	respondMissingInfo: async ({ request, params, platform, locals }) => {
		if (!locals.user) return fail(401, { error: 'Authentication required.' });
		if (!platform?.env?.DB) return fail(503, { error: 'Database binding unavailable.' });

		const db = getDb(platform.env.DB);
		const engagement = await db.query.engagements.findFirst({
			where: eq(engagements.id, params.engagementId)
		});
		if (!engagement) return fail(404, { error: 'Engagement not found.' });
		if (!canAccessOrganization(locals.user, engagement.organizationId)) {
			return fail(403, { error: 'Forbidden.' });
		}

		const formData = await request.formData();
		const requestId = formData.get('requestId')?.toString() || '';
		const status = formData.get('status')?.toString() === 'Dismissed' ? 'Dismissed' : 'Answered';
		const clientResponse = formData.get('clientResponse')?.toString().trim() || null;

		if (!requestId) return fail(400, { error: 'Missing requestId.' });

		await db
			.update(missingInfoRequests)
			.set({
				status,
				clientResponse,
				resolvedAt: new Date().toISOString()
			})
			.where(eq(missingInfoRequests.id, requestId));

		return { missingInfoUpdated: true };
	},

	normalizeLossRun: async ({ request, params, platform, locals }) => {
		if (!locals.user) return fail(401, { error: 'Authentication required.' });
		if (!platform?.env?.DB) return fail(503, { error: 'Database binding unavailable.' });

		const db = getDb(platform.env.DB);
		const engagement = await db.query.engagements.findFirst({
			where: eq(engagements.id, params.engagementId),
			with: { policies: true }
		});
		if (!engagement) return fail(404, { error: 'Engagement not found.' });
		if (!canAccessOrganization(locals.user, engagement.organizationId)) {
			return fail(403, { error: 'Forbidden.' });
		}

		const formData = await request.formData();
		const documentId = formData.get('documentId')?.toString() || '';
		if (!documentId) return fail(400, { error: 'Missing loss run documentId.' });

		const doc = await db.query.engagementDocuments.findFirst({
			where: eq(engagementDocuments.id, documentId)
		});
		if (!doc || doc.engagementId !== engagement.id) {
			return fail(404, { error: 'Document not found in this engagement.' });
		}

		if (!platform.env.DOCUMENTS_BUCKET) {
			return fail(503, { error: 'Cloudflare R2 bucket (DOCUMENTS_BUCKET) is not bound.' });
		}

		const obj = await platform.env.DOCUMENTS_BUCKET.get(doc.blobKey);
		if (!obj) return fail(404, { error: 'Loss run file not found in R2 storage.' });

		const bytes = new Uint8Array(await obj.arrayBuffer());
		const runId = crypto.randomUUID();
		const now = new Date().toISOString();

		await db.insert(agentRuns).values({
			id: runId,
			engagementId: engagement.id,
			workflowType: 'claims_normalization',
			status: 'Running',
			triggeredByUserId: locals.user.id,
			startedAt: now
		});

		try {
			const res = await runClaimsAnalysisAgent({
				db,
				env: platform.env,
				runId,
				engagementId: engagement.id,
				bytes,
				fileName: doc.fileName,
				mimeType: doc.fileType
			});

			const lossRunId = crypto.randomUUID();
			const totalIncurred = res.claims.reduce((acc, c) => acc + (c.incurredLoss || 0), 0);

			await db.insert(lossRuns).values({
				id: lossRunId,
				engagementId: engagement.id,
				sourceDocumentId: doc.id,
				carrierName: res.carrierName,
				valuationDate: res.valuationDate,
				policyPeriodStart: res.policyPeriodStart,
				policyPeriodEnd: res.policyPeriodEnd,
				lineOfBusiness: res.lineOfBusiness,
				claimCount: res.claims.length,
				totalIncurred,
				dataQualityNotes: res.dataQualityNotes,
				createdAt: now
			});

			for (const c of res.claims) {
				await db.insert(claims).values({
					id: crypto.randomUUID(),
					lossRunId,
					engagementId: engagement.id,
					sourceDocumentId: doc.id,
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

			// Recompute deterministic snapshot across ALL normalized claims using true historical premiums
			const [allClaims, histPremRows] = await Promise.all([
				db.query.claims.findMany({
					where: eq(claims.engagementId, engagement.id)
				}),
				db.query.historicalPremiums.findMany({
					where: eq(historicalPremiums.engagementId, engagement.id)
				})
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
				allClaims.map((c) => ({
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

			await db.insert(claimsAnalysisSnapshots).values({
				id: crypto.randomUUID(),
				engagementId: engagement.id,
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

			await db
				.update(engagementDocuments)
				.set({ parseStatus: 'Parsed', extractedSummary: res.dataQualityNotes })
				.where(eq(engagementDocuments.id, doc.id));

			await db
				.update(agentRuns)
				.set({
					status: 'Completed',
					summary: `Normalized ${res.claims.length} claims via ${res.modelUsed}`,
					completedAt: new Date().toISOString()
				})
				.where(eq(agentRuns.id, runId));

			await db
				.update(engagements)
				.set({ status: 'ClaimsAnalysis', updatedAt: now })
				.where(eq(engagements.id, engagement.id));

			return {
				claimsSuccess: true,
				claimsNormalized: res.claims.length,
				claimsMethod: res.modelUsed
			};
		} catch (err: any) {
			await db
				.update(agentRuns)
				.set({
					status: 'Failed',
					summary: err?.message || 'Claims normalization failed',
					completedAt: new Date().toISOString()
				})
				.where(eq(agentRuns.id, runId));
			return fail(502, { error: err?.message || 'Claims normalization failed.' });
		}
	},

	runSuitability: async ({ params, platform, locals }) => {
		if (!locals.user) return fail(401, { error: 'Authentication required.' });
		if (!platform?.env?.DB) return fail(503, { error: 'Database binding unavailable.' });

		const db = getDb(platform.env.DB);
		const engagement = await db.query.engagements.findFirst({
			where: eq(engagements.id, params.engagementId),
			with: {
				client: true,
				policies: { with: { coverages: true, provisions: true } },
				claimsSnapshots: { orderBy: [desc(claimsAnalysisSnapshots.createdAt)], limit: 1 },
				missingInfoRequests: true
			}
		});
		if (!engagement) return fail(404, { error: 'Engagement not found.' });
		if (!canAccessOrganization(locals.user, engagement.organizationId)) {
			return fail(403, { error: 'Forbidden.' });
		}

		const runId = crypto.randomUUID();
		const now = new Date().toISOString();

		await db.insert(agentRuns).values({
			id: runId,
			engagementId: engagement.id,
			workflowType: 'preliminary_suitability',
			status: 'Running',
			triggeredByUserId: locals.user.id,
			startedAt: now
		});

		try {
			const [
				engDocs,
				histPremRows,
				histExpRows,
				conflictRows,
				endorsementRows,
				failedTasks
			] = await Promise.all([
				db.query.engagementDocuments.findMany({
					where: eq(engagementDocuments.engagementId, engagement.id)
				}),
				db.query.historicalPremiums.findMany({
					where: eq(historicalPremiums.engagementId, engagement.id)
				}),
				db.query.historicalExposures.findMany({
					where: eq(historicalExposures.engagementId, engagement.id)
				}),
				db.query.reconciliationConflicts.findMany({
					where: eq(reconciliationConflicts.engagementId, engagement.id)
				}),
				db.query.policyEndorsements.findMany({
					where: eq(policyEndorsements.engagementId, engagement.id)
				}),
				db.query.agentTasks.findMany({
					where: eq(agentTasks.engagementId, engagement.id)
				})
			]);

			const latestSnapshot = engagement.claimsSnapshots?.[0];
			const parsedMetrics = latestSnapshot ? JSON.parse(latestSnapshot.metricsJson) : null;

			const dataQualityGate = evaluateDataQualityGate({
				documents: engDocs.map((d) => ({
					fileName: d.fileName,
					documentCategory: d.documentCategory,
					parseStatus: d.parseStatus
				})),
				canonicalPolicyCount: (engagement.policies || []).length,
				canonicalLinesOfBusiness: (engagement.policies || []).map((p) => p.lineOfBusiness),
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
				claimsAnalytics: parsedMetrics,
				conflicts: conflictRows.map((c) => ({
					conflictType: c.conflictType,
					severity: c.severity,
					status: c.status,
					description: c.description
				})),
				missingInfoRequests: (engagement.missingInfoRequests || []).map((m) => ({
					priority: m.priority,
					status: m.status,
					question: m.question
				})),
				failedAgentTasks: failedTasks
					.filter((t) => t.status === 'Failed')
					.map((t) => ({ agentId: t.agentId, errorMessage: t.errorMessage }))
			});

			if (dataQualityGate.gateStatus === 'BLOCKED') {
				await db
					.update(agentRuns)
					.set({
						status: 'Paused',
						summary: dataQualityGate.summary,
						completedAt: new Date().toISOString()
					})
					.where(eq(agentRuns.id, runId));
				return fail(422, {
					error: dataQualityGate.summary,
					dataQualityGate
				});
			}

			const clientContext = {
				client: {
					name: engagement.client?.name,
					industrySlug: engagement.client?.industrySlug,
					jurisdiction: engagement.client?.jurisdiction
				},
				dataQualityGate,
				insuranceProgram: (engagement.policies || []).map((p) => ({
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
				deterministicClaimsAnalytics: parsedMetrics || { note: 'No loss runs normalized yet.' },
				openMissingInfoCount: (engagement.missingInfoRequests || []).filter((r) => r.status === 'Open').length
			};

			const { structuring, lead } = await runPreliminarySuitabilityOrchestration({
				db,
				env: platform.env,
				runId,
				engagementId: engagement.id,
				clientContext
			});

			for (const layer of lead.data.riskLayerAssessments || []) {
				await db.insert(riskLayerAssessments).values({
					id: crypto.randomUUID(),
					engagementId: engagement.id,
					runId,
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
				engagementId: engagement.id,
				runId,
				overallRecommendation: lead.data.overallRecommendation,
				executiveSummary: lead.data.executiveSummary,
				structureComparisonNotes: lead.data.structureComparisonNotes,
				keyAssumptionsJson: JSON.stringify(lead.data.keyAssumptions || []),
				unresolvedIssuesJson: JSON.stringify(lead.data.unresolvedIssues || []),
				recommendationStructureJson: lead.data.recommendationStructure
					? JSON.stringify(lead.data.recommendationStructure)
					: null,
				studyVersion: 'v1',
				decisionStatus: 'PENDING',
				createdAt: now
			});

			await recordActivityEvent(db, {
				engagementId: engagement.id,
				stage: 'captive_suitability',
				eventType: 'suitability_completed',
				headline: `Completed preliminary captive suitability evaluation across ${lead.data.riskLayerAssessments.length} coverage lines.`,
				detail: 'Coverage-level recommendations and alternative risk-financing pathways are ready for review.',
				severity: 'success'
			});

			await db
				.update(agentRuns)
				.set({
					status: 'Completed',
					summary: `Structuring (${structuring.config.model}) -> Lead Consultant (${lead.config.model})`,
					completedAt: new Date().toISOString()
				})
				.where(eq(agentRuns.id, runId));

			await db
				.update(engagements)
				.set({ status: 'SuitabilityReview', updatedAt: now })
				.where(eq(engagements.id, engagement.id));

			return {
				suitabilitySuccess: true,
				leadModel: `${lead.config.provider}/${lead.config.model}`,
				structuringModel: `${structuring.config.provider}/${structuring.config.model}`,
				layersEvaluated: lead.data.riskLayerAssessments.length
			};
		} catch (err: any) {
			await db
				.update(agentRuns)
				.set({
					status: 'Failed',
					summary: err?.message || 'Suitability orchestration failed',
					completedAt: new Date().toISOString()
				})
				.where(eq(agentRuns.id, runId));
			return fail(502, { error: err?.message || 'Suitability orchestration failed.' });
		}
	},

	recordDecisionGate: async ({ request, params, platform, locals }) => {
		if (!locals.user) return fail(401, { error: 'Authentication required.' });
		if (!platform?.env?.DB) return fail(503, { error: 'Database binding unavailable.' });

		const db = getDb(platform.env.DB);
		const engagement = await db.query.engagements.findFirst({
			where: eq(engagements.id, params.engagementId)
		});
		if (!engagement) return fail(404, { error: 'Engagement not found.' });
		if (!canAccessOrganization(locals.user, engagement.organizationId)) {
			return fail(403, { error: 'Forbidden.' });
		}

		const formData = await request.formData();
		const decisionId = formData.get('decisionId')?.toString() || '';
		const rawStatus = formData.get('decisionStatus')?.toString() || '';
		const decisionRationale = formData.get('decisionRationale')?.toString().trim() || null;

		if (!decisionId || !(DECISION_GATE_STATUSES as readonly string[]).includes(rawStatus)) {
			return fail(400, { error: 'Invalid decision gate parameters.' });
		}

		const decisionStatus = rawStatus as DecisionGateStatus;
		const now = new Date().toISOString();

		await db
			.update(suitabilityDecisions)
			.set({
				decisionStatus,
				decisionRationale,
				decidedByUserId: locals.user.id,
				decidedAt: now
			})
			.where(eq(suitabilityDecisions.id, decisionId));

		const nextEngagementStatus =
			decisionStatus === 'PROCEED_TO_FEASIBILITY'
				? 'FeasibilityStudy'
				: decisionStatus === 'NOT_APPROPRIATE'
					? 'Closed'
					: 'SuitabilityReview';

		await db
			.update(engagements)
			.set({ status: nextEngagementStatus, updatedAt: now })
			.where(eq(engagements.id, engagement.id));

		await db.insert(auditLogs).values({
			id: crypto.randomUUID(),
			userId: locals.user.id,
			action: 'SUITABILITY_DECISION_GATE_RECORDED',
			targetEntity: `Engagement:${engagement.id}`,
			details: JSON.stringify({ decisionId, decisionStatus, decisionRationale }),
			timestamp: now
		});

		return { decisionRecorded: decisionStatus };
	},

	startAssessment: async ({ params, platform, locals }) => {
		if (!locals.user) return fail(401, { error: 'Authentication required.' });
		if (!platform?.env?.DB) return fail(503, { error: 'Database binding unavailable.' });

		const db = getDb(platform.env.DB);
		const engagement = await db.query.engagements.findFirst({
			where: eq(engagements.id, params.engagementId),
			with: {
				client: true,
				documents: true,
				policies: { with: { coverages: true, provisions: true } },
				claims: true,
				claimsSnapshots: { orderBy: [desc(claimsAnalysisSnapshots.createdAt)], limit: 1 },
				missingInfoRequests: true
			}
		});
		if (!engagement) return fail(404, { error: 'Engagement not found.' });
		if (!canAccessOrganization(locals.user, engagement.organizationId)) {
			return fail(403, { error: 'Forbidden.' });
		}

		const now = new Date().toISOString();
		const runId = crypto.randomUUID();
		await db.insert(agentRuns).values({
			id: runId,
			engagementId: engagement.id,
			workflowType: 'preliminary_suitability',
			status: 'Running',
			triggeredByUserId: locals.user.id,
			summary: 'Automated preliminary suitability workflow',
			startedAt: now
		});

		await recordActivityEvent(db, {
			engagementId: engagement.id,
			stage: 'insurance_document_review',
			eventType: 'assessment_started',
			headline: 'Started automated preliminary captive suitability assessment.',
			detail: 'Reviewing uploaded documents, reconciling policies, analyzing claims, and evaluating suitability.',
			severity: 'info'
		});

		try {
			const docs = engagement.documents || [];
			const pendingProgramDocs = docs.filter(
				(d) => d.documentCategory !== 'loss_run' && d.parseStatus !== 'Parsed'
			);
			const pendingLossRunDocs = docs.filter(
				(d) => d.documentCategory === 'loss_run' && d.parseStatus !== 'Parsed'
			);

			// 1. Process pending program documents if R2 bucket is available
			let processedDocsCount = 0;
			if (platform.env.DOCUMENTS_BUCKET) {
				for (const doc of pendingProgramDocs) {
					const obj = await platform.env.DOCUMENTS_BUCKET.get(doc.blobKey);
					if (!obj) continue;
					const bytes = new Uint8Array(await obj.arrayBuffer());
					try {
						const { analysis, provider, model, pageCount } = await analyzeInsuranceProgramDocument({
							fileName: doc.fileName,
							mimeType: doc.fileType,
							documentCategory: doc.documentCategory,
							bytes,
							clientName: engagement.client?.name || 'Prospective Client',
							industrySlug: engagement.client?.industrySlug || 'other',
							jurisdiction: engagement.client?.jurisdiction || 'OTHER',
							env: platform.env,
							db,
							engagementId: engagement.id,
							existingEngagementDocs: docs.map((d) => ({
								fileName: d.fileName,
								documentCategory: d.documentCategory
							})),
							dataProcessingPolicy: {
								allowExternalProviders: Boolean(platform.env.OPENAI_API_KEY)
							},
							fallbackPolicy: {
								enabled: Boolean(platform.env.OPENAI_API_KEY),
								fallbackRoute: {
									provider: 'openai',
									model: 'gpt-6.3-astra',
									reasoningEffort: 'medium'
								},
								triggers: [
									'invalid_structured_output',
									'timeout',
									'missing_required_fields',
									'unsupported_citations'
								]
							}
						});
						await persistDocumentFindingsIdempotently({
							db,
							engagementId: engagement.id,
							sourceDocumentId: doc.id,
							documentCategory: doc.documentCategory,
							provider,
							model,
							pageCount,
							analysis
						});
						await db
							.update(engagementDocuments)
							.set({
								parseStatus: 'Parsed',
								pageCount: pageCount ?? doc.pageCount,
								extractedSummary: analysis.executiveSummary
							})
							.where(eq(engagementDocuments.id, doc.id));
						processedDocsCount += 1;
					} catch (docErr: any) {
						await db
							.update(engagementDocuments)
							.set({
								parseStatus: 'Failed',
								extractedSummary: docErr?.message || 'Document could not be processed'
							})
							.where(eq(engagementDocuments.id, doc.id));
					}
				}
			}

			// 2. Reconcile program & endorsements if any findings exist
			if (processedDocsCount > 0) {
				const recon = await reconcileEngagementProgram(db, engagement.id);
				await recordActivityEvent(db, {
					engagementId: engagement.id,
					stage: 'insurance_document_review',
					eventType: 'program_reconciled',
					headline: `Reviewed ${processedDocsCount} insurance document(s) and reconciled ${recon.canonicalPolicyCount} coverages.`,
					detail:
						recon.openHighSeverityConflicts > 0
							? `Flagged ${recon.openHighSeverityConflicts} material conflict(s) for consultant review.`
							: 'All policy declarations and endorsements reconciled cleanly.',
					severity: recon.openHighSeverityConflicts > 0 ? 'warning' : 'success'
				});
			}

			// 3. Process pending loss run documents
			let claimsProcessed = 0;
			if (platform.env.DOCUMENTS_BUCKET) {
				for (const lrDoc of pendingLossRunDocs) {
					const obj = await platform.env.DOCUMENTS_BUCKET.get(lrDoc.blobKey);
					if (!obj) continue;
					const bytes = new Uint8Array(await obj.arrayBuffer());
					try {
						const lrRes = await runClaimsAnalysisAgent({
							db,
							env: platform.env,
							runId,
							engagementId: engagement.id,
							fileName: lrDoc.fileName,
							mimeType: lrDoc.fileType,
							bytes
						});
						const lossRunId = crypto.randomUUID();
						await db.insert(lossRuns).values({
							id: lossRunId,
							engagementId: engagement.id,
							sourceDocumentId: lrDoc.id,
							carrierName: lrRes.carrierName,
							valuationDate: lrRes.valuationDate,
							policyPeriodStart: lrRes.policyPeriodStart,
							policyPeriodEnd: lrRes.policyPeriodEnd,
							lineOfBusiness: lrRes.lineOfBusiness,
							claimCount: lrRes.claims.length,
							totalIncurred: lrRes.claims.reduce((s, c) => s + (c.incurredLoss || 0), 0),
							dataQualityNotes: lrRes.dataQualityNotes,
							createdAt: now
						});
						for (const c of lrRes.claims) {
							await db.insert(claims).values({
								id: crypto.randomUUID(),
								lossRunId,
								engagementId: engagement.id,
								sourceDocumentId: lrDoc.id,
								sourcePageRef: c.sourcePageRef || null,
								claimNumber: c.claimNumber,
								policyYear: c.policyYear,
								lossDate: c.lossDate,
								reportDate: c.reportDate,
								lineOfBusiness: c.lineOfBusiness,
								originalLineOfBusiness: c.originalLineOfBusiness || c.lineOfBusiness,
								duplicateStatus: 'unique',
								claimStatus: c.claimStatus,
								paidLoss: c.paidLoss,
								outstandingReserve: c.outstandingReserve,
								lae: c.lae,
								incurredLoss: c.incurredLoss,
								recoveries: c.recoveries,
								deductibleAmount: c.deductibleAmount,
								description: c.description,
								sourceExcerpt: c.sourceExcerpt || null,
								verificationStatus: 'VERIFIED_PROVISION'
							});
						}
						await db
							.update(engagementDocuments)
							.set({ parseStatus: 'Parsed', extractedSummary: lrRes.dataQualityNotes })
							.where(eq(engagementDocuments.id, lrDoc.id));
						claimsProcessed += lrRes.claims.length;
					} catch (lrErr: any) {
						await db
							.update(engagementDocuments)
							.set({
								parseStatus: 'Failed',
								extractedSummary: lrErr?.message || 'Loss run could not be processed'
							})
							.where(eq(engagementDocuments.id, lrDoc.id));
					}
				}
			}

			// 4. Refresh deterministic claims analytics & Data-Quality Gate
			const [freshDocs, freshPolicies, freshClaims, freshHistPrem, freshHistExp, freshConflicts, freshMissing, freshEndorsements] =
				await Promise.all([
					db.query.engagementDocuments.findMany({ where: eq(engagementDocuments.engagementId, engagement.id) }),
					db.query.insurancePolicies.findMany({
						where: eq(insurancePolicies.engagementId, engagement.id),
						with: { coverages: true, provisions: true }
					}),
					db.query.claims.findMany({ where: eq(claims.engagementId, engagement.id) }),
					db.query.historicalPremiums.findMany({ where: eq(historicalPremiums.engagementId, engagement.id) }),
					db.query.historicalExposures.findMany({ where: eq(historicalExposures.engagementId, engagement.id) }),
					db.query.reconciliationConflicts.findMany({ where: eq(reconciliationConflicts.engagementId, engagement.id) }),
					db.query.missingInfoRequests.findMany({ where: eq(missingInfoRequests.engagementId, engagement.id) }),
					db.query.policyEndorsements.findMany({ where: eq(policyEndorsements.engagementId, engagement.id) })
				]);

			let latestAnalytics = null;
			if (freshClaims.length > 0) {
				latestAnalytics = computeDeterministicClaimsAnalytics(
					freshClaims.map((c) => ({
						claimNumber: c.claimNumber,
						policyYear: c.policyYear,
						lossDate: c.lossDate,
						reportDate: c.reportDate,
						lineOfBusiness: c.lineOfBusiness,
						originalLineOfBusiness: c.originalLineOfBusiness,
						claimStatus: c.claimStatus as any,
						paidLoss: c.paidLoss,
						outstandingReserve: c.outstandingReserve,
						lae: c.lae,
						incurredLoss: c.incurredLoss,
						recoveries: c.recoveries,
						deductibleAmount: c.deductibleAmount,
						description: c.description
					})),
					{
						historicalPremiums: freshHistPrem
							.filter((h) => h.amount !== null && !h.isMissing)
							.map((h) => ({
								policyYear: h.policyYear,
								lineOfBusiness: h.lineOfBusiness,
								amount: h.amount as number,
								premiumBasis: h.premiumBasis as PremiumBasis
							}))
					}
				);

				await db.insert(claimsAnalysisSnapshots).values({
					id: crypto.randomUUID(),
					engagementId: engagement.id,
					engineVersion: latestAnalytics.engineVersion,
					totalClaims: latestAnalytics.totalClaims,
					openClaims: latestAnalytics.openClaims,
					totalPaid: latestAnalytics.totalPaid,
					totalReserve: latestAnalytics.totalReserve,
					totalLae: latestAnalytics.totalLae,
					totalIncurred: latestAnalytics.totalIncurred,
					averageSeverity: latestAnalytics.averageSeverity,
					medianSeverity: latestAnalytics.medianSeverity,
					largestClaim: latestAnalytics.largestClaim,
					largeLossCount: latestAnalytics.largeLossCount,
					largeLossThreshold: latestAnalytics.largeLossThreshold,
					top3ConcentrationPct: latestAnalytics.top3ConcentrationPct,
					historicalLossRatio:
						latestAnalytics.completeHistoricalLossRatio ??
						latestAnalytics.matchedPeriodHistoricalLossRatio,
					yearsAnalyzed: latestAnalytics.yearsAnalyzed,
					credibilityLevel: latestAnalytics.credibilityLevel,
					metricsJson: JSON.stringify(latestAnalytics),
					createdAt: now
				});

				if (claimsProcessed > 0 || latestAnalytics.confirmedDuplicateCount > 0) {
					await recordActivityEvent(db, {
						engagementId: engagement.id,
						stage: 'claims_analysis',
						eventType: 'claims_analyzed',
						headline: `Analyzed ${latestAnalytics.totalClaims} historical claims across ${latestAnalytics.yearsAnalyzed} policy years.`,
						detail:
							latestAnalytics.confirmedDuplicateCount > 0
								? `Identified and excluded ${latestAnalytics.confirmedDuplicateCount} duplicate claim record(s).`
								: 'Historical loss ratios and severity metrics calculated.',
						severity: 'success'
					});
				}
			}

			const gate = evaluateDataQualityGate({
				documents: freshDocs.map((d) => ({
					fileName: d.fileName,
					documentCategory: d.documentCategory,
					parseStatus: d.parseStatus
				})),
				canonicalPolicyCount: freshPolicies.length,
				canonicalLinesOfBusiness: freshPolicies.map((p) => p.lineOfBusiness),
				conflicts: freshConflicts.map((c) => ({
					conflictType: c.conflictType,
					severity: c.severity,
					status: c.status,
					lineOfBusiness: c.lineOfBusiness,
					description: c.description
				})),
				historicalPremiums: freshHistPrem.map((h) => ({
					policyYear: h.policyYear,
					lineOfBusiness: h.lineOfBusiness,
					isMissing: h.isMissing
				})),
				historicalExposures: freshHistExp.map((e) => ({
					policyYear: e.policyYear,
					exposureType: e.exposureType,
					isMissing: e.isMissing
				})),
				claimsAnalytics: latestAnalytics,
				missingInfoRequests: freshMissing.map((m) => ({
					priority: m.priority,
					status: m.status,
					question: m.question
				})),
				failedAgentTasks: []
			});

			if (gate.gateStatus === 'BLOCKED') {
				await db
					.update(agentRuns)
					.set({ status: 'Paused', summary: gate.summary, completedAt: new Date().toISOString() })
					.where(eq(agentRuns.id, runId));
				await recordActivityEvent(db, {
					engagementId: engagement.id,
					stage: 'captive_suitability',
					eventType: 'gate_blocked',
					headline: 'Additional information is required before completing suitability assessment.',
					detail: gate.blockingErrors.map((b) => b.message).join(' '),
					severity: 'action_required'
				});
				return {
					assessmentPaused: true,
					reason: gate.summary
				};
			}

			// 5. Run Preliminary Suitability + Independent AI Review
			const clientContext = {
				client: {
					name: engagement.client?.name,
					industrySlug: engagement.client?.industrySlug,
					jurisdiction: engagement.client?.jurisdiction
				},
				dataQualityGate: gate,
				insuranceProgram: freshPolicies.map((p) => ({
					carrierName: p.carrierName,
					policyNumber: p.policyNumber,
					lineOfBusiness: p.lineOfBusiness,
					annualPremium: p.annualPremium,
					premiumAllocationType: p.premiumAllocationType,
					coverageTrigger: p.coverageTrigger,
					verificationStatus: p.verificationStatus,
					coverages: (p.coverages || []).map((c) => ({
						coverageName: c.coverageName,
						limitAmount: c.limitAmount,
						sublimitAmount: c.sublimitAmount,
						deductibleAmount: c.deductibleAmount,
						sirAmount: c.sirAmount,
						aggregateLimit: c.aggregateLimit
					}))
				})),
				endorsements: freshEndorsements.map((e) => ({
					endorsementNumber: e.endorsementNumber,
					lineOfBusiness: e.lineOfBusiness,
					title: e.title,
					effectSummary: e.effectSummary,
					appliedToCanonical: e.appliedToCanonical
				})),
				unresolvedConflicts: freshConflicts.filter((c) => c.status === 'Open'),
				deterministicClaimsAnalytics: latestAnalytics || { note: 'No claims normalized yet.' }
			};

			const { lead } = await runPreliminarySuitabilityOrchestration({
				db,
				env: platform.env,
				runId,
				engagementId: engagement.id,
				clientContext
			});

			await db.delete(riskLayerAssessments).where(eq(riskLayerAssessments.engagementId, engagement.id));
			for (const layer of lead.data.riskLayerAssessments || []) {
				await db.insert(riskLayerAssessments).values({
					id: crypto.randomUUID(),
					engagementId: engagement.id,
					runId,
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
				engagementId: engagement.id,
				runId,
				overallRecommendation: lead.data.overallRecommendation,
				executiveSummary: lead.data.executiveSummary,
				structureComparisonNotes: lead.data.structureComparisonNotes,
				keyAssumptionsJson: JSON.stringify(lead.data.keyAssumptions || []),
				unresolvedIssuesJson: JSON.stringify(lead.data.unresolvedIssues || []),
				recommendationStructureJson: lead.data.recommendationStructure
					? JSON.stringify(lead.data.recommendationStructure)
					: null,
				studyVersion: 'v1',
				decisionStatus: 'PENDING',
				createdAt: now
			});

			await recordActivityEvent(db, {
				engagementId: engagement.id,
				stage: 'captive_suitability',
				eventType: 'suitability_completed',
				headline: `Completed coverage-by-coverage captive suitability assessment across ${lead.data.riskLayerAssessments.length} insurance lines.`,
				detail: 'Alternative insurance and risk-financing pathways compared.',
				severity: 'success'
			});

			// Independent AI Review (best-effort if Gemini key configured)
			try {
				const reviewRes = await runIndependentReviewAgent({
					db,
					env: platform.env,
					runId,
					engagementId: engagement.id,
					clientContext,
					leadAssessment: lead.data
				});
				await recordActivityEvent(db, {
					engagementId: engagement.id,
					stage: 'independent_review',
					eventType: 'independent_review_completed',
					headline:
						reviewRes.data.reviewVerdict === 'SOUND_WITH_QUALIFICATIONS'
							? 'Independent quality review completed with qualifications.'
							: 'Independent quality review flagged items for consultant attention.',
					detail: reviewRes.data.executiveCritique,
					severity:
						reviewRes.data.reviewVerdict === 'SOUND_WITH_QUALIFICATIONS' ? 'success' : 'warning'
				});
			} catch {
				// Independent review optional if secondary provider unavailable
			}

			await db
				.update(agentRuns)
				.set({
					status: 'Completed',
					summary: 'Automated preliminary assessment completed.',
					completedAt: new Date().toISOString()
				})
				.where(eq(agentRuns.id, runId));

			await db
				.update(engagements)
				.set({ status: 'SuitabilityReview', updatedAt: now })
				.where(eq(engagements.id, engagement.id));

			return { assessmentStartedSuccess: true };
		} catch (err: any) {
			await db
				.update(agentRuns)
				.set({
					status: 'Failed',
					summary: err?.message || 'Assessment interrupted',
					completedAt: new Date().toISOString()
				})
				.where(eq(agentRuns.id, runId));
			await recordActivityEvent(db, {
				engagementId: engagement.id,
				stage: 'captive_suitability',
				eventType: 'assessment_error',
				headline: 'Automated assessment paused due to a processing error. You can safely retry.',
				detail: err?.message || 'Unexpected processing error.',
				severity: 'warning'
			});
			return fail(502, { error: 'Assessment could not be completed. Please retry or check pending files.' });
		}
	},

	pauseAssessment: async ({ params, platform, locals }) => {
		if (!locals.user) return fail(401, { error: 'Authentication required.' });
		if (!platform?.env?.DB) return fail(503, { error: 'Database binding unavailable.' });
		const db = getDb(platform.env.DB);
		const runs = await db.query.agentRuns.findMany({
			where: eq(agentRuns.engagementId, params.engagementId)
		});
		const now = new Date().toISOString();
		for (const r of runs.filter((x) => x.status === 'Running')) {
			await db
				.update(agentRuns)
				.set({ status: 'Paused', completedAt: now })
				.where(eq(agentRuns.id, r.id));
		}
		await recordActivityEvent(db, {
			engagementId: params.engagementId,
			stage: 'captive_suitability',
			eventType: 'assessment_paused',
			headline: 'Assessment paused by user.',
			detail: 'You can resume at any time without losing completed work.',
			severity: 'info'
		});
		return { assessmentPaused: true };
	},

	answerQuestion: async ({ request, params, platform, locals }) => {
		if (!locals.user) return fail(401, { error: 'Authentication required.' });
		if (!platform?.env?.DB) return fail(503, { error: 'Database binding unavailable.' });

		const db = getDb(platform.env.DB);
		const formData = await request.formData();
		const questionId = formData.get('questionId')?.toString() || '';
		const responseText = formData.get('clientResponse')?.toString().trim() || '';
		const actionMode = formData.get('actionMode')?.toString() || 'answer'; // 'answer' | 'unavailable'

		if (!questionId) return fail(400, { error: 'Missing question identifier.' });

		const existing = await db.query.missingInfoRequests.findFirst({
			where: eq(missingInfoRequests.id, questionId)
		});
		if (!existing || existing.engagementId !== params.engagementId) {
			return fail(404, { error: 'Question not found.' });
		}

		const now = new Date().toISOString();
		if (actionMode === 'unavailable') {
			await db
				.update(missingInfoRequests)
				.set({
					status: 'Unavailable',
					unavailableReason: responseText || 'Marked unavailable by client',
					resolvedAt: now
				})
				.where(eq(missingInfoRequests.id, questionId));
			await recordActivityEvent(db, {
				engagementId: params.engagementId,
				stage: 'insurance_document_review',
				eventType: 'question_marked_unavailable',
				headline: `Information marked unavailable: ${existing.category}.`,
				detail: responseText || 'Affected coverages will remain qualified.',
				severity: 'warning'
			});
			return { questionUpdated: true };
		}

		if (!responseText) return fail(400, { error: 'Please enter a response before submitting.' });
		await db
			.update(missingInfoRequests)
			.set({
				status: 'Answered',
				clientResponse: responseText,
				resolvedAt: now
			})
			.where(eq(missingInfoRequests.id, questionId));

		await recordActivityEvent(db, {
			engagementId: params.engagementId,
			stage: 'insurance_document_review',
			eventType: 'question_answered',
			headline: `Client answered outstanding question on ${existing.category}.`,
			detail: responseText.slice(0, 180),
			severity: 'success'
		});
		return { questionUpdated: true };
	},

	runRetentionScenario: async ({ request, params, platform, locals }) => {
		if (!locals.user) return fail(401, { error: 'Authentication required.' });
		if (!platform?.env?.DB) return fail(503, { error: 'Database binding unavailable.' });

		const db = getDb(platform.env.DB);
		const engagement = await db.query.engagements.findFirst({
			where: eq(engagements.id, params.engagementId),
			with: { claims: true }
		});
		if (!engagement) return fail(404, { error: 'Engagement not found.' });
		if (!canAccessOrganization(locals.user, engagement.organizationId)) {
			return fail(403, { error: 'Forbidden.' });
		}

		const formData = await request.formData();
		const scenarioName =
			formData.get('scenarioName')?.toString().trim() || 'Custom Retention Scenario';
		const lineOfBusiness = formData.get('lineOfBusiness')?.toString().trim() || 'ALL';
		const basis =
			formData.get('basis')?.toString() === 'per_occurrence' ? 'per_occurrence' : 'per_claim';
		const existingDeductible = Number(formData.get('existingDeductible') || 0);
		const proposedDeductible = Number(formData.get('proposedDeductible') || 0);
		const attachmentPoint = Number(formData.get('attachmentPoint') || 0);
		const rawLayerLimit = formData.get('layerLimit')?.toString().trim();
		const layerLimit = rawLayerLimit ? Number(rawLayerLimit) : null;
		const rawAggLimit = formData.get('aggregateRetentionLimit')?.toString().trim();
		const aggregateRetentionLimit = rawAggLimit ? Number(rawAggLimit) : null;
		const restrictionsRaw = formData.get('coverageRestrictions')?.toString().trim() || '';
		const coverageRestrictions = restrictionsRaw
			? restrictionsRaw.split(',').map((s) => s.trim()).filter(Boolean)
			: [];

		const scenarioParams: RetentionScenarioParams = {
			scenarioName,
			lineOfBusiness,
			basis,
			existingDeductible: Number.isFinite(existingDeductible) ? existingDeductible : 0,
			proposedDeductible: Number.isFinite(proposedDeductible) ? proposedDeductible : 0,
			attachmentPoint: Number.isFinite(attachmentPoint) ? attachmentPoint : 0,
			layerLimit: layerLimit !== null && Number.isFinite(layerLimit) ? layerLimit : null,
			aggregateRetentionLimit:
				aggregateRetentionLimit !== null && Number.isFinite(aggregateRetentionLimit)
					? aggregateRetentionLimit
					: null,
			coverageRestrictions
		};

		const result = evaluateRetentionScenario(
			(engagement.claims || []).map((c) => ({
				claimNumber: c.claimNumber,
				policyYear: c.policyYear,
				lossDate: c.lossDate,
				lineOfBusiness: c.lineOfBusiness,
				claimStatus: c.claimStatus,
				paidLoss: c.paidLoss,
				outstandingReserve: c.outstandingReserve,
				lae: c.lae,
				incurredLoss: c.incurredLoss,
				recoveries: c.recoveries,
				deductibleAmount: c.deductibleAmount,
				duplicateStatus: c.duplicateStatus,
				description: c.description
			})),
			scenarioParams
		);

		await db.insert(retentionScenarios).values({
			id: crypto.randomUUID(),
			engagementId: engagement.id,
			scenarioName,
			lineOfBusiness: result.canonicalLineOfBusiness,
			retentionBasis: basis,
			existingDeductible: scenarioParams.existingDeductible,
			proposedDeductible: scenarioParams.proposedDeductible,
			attachmentPoint: scenarioParams.attachmentPoint,
			layerLimit: scenarioParams.layerLimit,
			aggregateRetentionLimit: scenarioParams.aggregateRetentionLimit,
			coverageRestrictionsJson: JSON.stringify(coverageRestrictions),
			resultJson: JSON.stringify(result),
			dataSuitabilityStatus: result.dataSuitabilityStatus,
			requestedBy: locals.user.role === 'Admin' || locals.user.role === 'CaptiveStackAdministrator'
				? 'consultant'
				: 'client',
			createdAt: new Date().toISOString()
		});

		await recordActivityEvent(db, {
			engagementId: engagement.id,
			stage: 'risk_retention_analysis',
			eventType: 'retention_scenario_run',
			headline: `Evaluated retrospective retention scenario "${scenarioName}" for ${result.canonicalLineOfBusiness}.`,
			detail: `Historical retained share: ${result.totals.retainedSharePct}% (retrospective calculation only).`,
			severity: 'info'
		});

		return { retentionScenarioSaved: true, scenarioName };
	},

	resolveConflict: async ({ request, params, platform, locals }) => {
		if (!locals.user) return fail(401, { error: 'Authentication required.' });
		const perms = resolveWorkspacePermissions(locals.user.role);
		if (!perms.canManageReconciliation) return fail(403, { error: 'Consultant access required.' });
		if (!platform?.env?.DB) return fail(503, { error: 'Database binding unavailable.' });

		const db = getDb(platform.env.DB);
		const formData = await request.formData();
		const conflictId = formData.get('conflictId')?.toString() || '';
		const resolutionNotes = formData.get('resolutionNotes')?.toString().trim() || '';
		if (!conflictId || !resolutionNotes) {
			return fail(400, { error: 'Provide resolution notes to close a reconciliation conflict.' });
		}

		await db
			.update(reconciliationConflicts)
			.set({ status: 'Resolved', resolutionNotes })
			.where(eq(reconciliationConflicts.id, conflictId));

		await recordActivityEvent(db, {
			engagementId: params.engagementId,
			stage: 'insurance_document_review',
			eventType: 'conflict_resolved',
			headline: 'Consultant resolved a policy reconciliation discrepancy.',
			detail: resolutionNotes.slice(0, 180),
			severity: 'success'
		});
		return { conflictResolved: true };
	},

	saveAssumption: async ({ request, params, platform, locals }) => {
		if (!locals.user) return fail(401, { error: 'Authentication required.' });
		const perms = resolveWorkspacePermissions(locals.user.role);
		if (!perms.canManageReconciliation) return fail(403, { error: 'Consultant access required.' });
		if (!platform?.env?.DB) return fail(503, { error: 'Database binding unavailable.' });

		const db = getDb(platform.env.DB);
		const formData = await request.formData();
		const category = formData.get('category')?.toString().trim() || 'Retention';
		const title = formData.get('title')?.toString().trim() || '';
		const valueText = formData.get('valueText')?.toString().trim() || '';
		const rationale = formData.get('rationale')?.toString().trim() || '';
		const isMaterial = formData.get('isMaterial')?.toString() !== 'false';

		if (!title || !valueText || !rationale) {
			return fail(400, { error: 'Title, value, and rationale are required.' });
		}

		const { invalidatedReviewsCount } = await saveStudyAssumption(db, {
			engagementId: params.engagementId,
			category,
			title,
			valueText,
			rationale,
			isMaterial,
			userId: locals.user.id
		});

		return { assumptionSaved: true, invalidatedReviewsCount };
	},

	submitProfessionalReview: async ({ request, params, platform, locals }) => {
		if (!locals.user) return fail(401, { error: 'Authentication required.' });
		const perms = resolveWorkspacePermissions(locals.user.role);
		if (!perms.canSubmitProfessionalReview) {
			return fail(403, { error: 'Authorized professional reviewer role required.' });
		}
		if (!platform?.env?.DB) return fail(503, { error: 'Database binding unavailable.' });

		const db = getDb(platform.env.DB);
		const formData = await request.formData();
		const rawRole = formData.get('professionalRole')?.toString() || 'CasualtyActuary';
		const rawStatus = formData.get('reviewStatus')?.toString() || 'InProgress';
		const scopeOfReview = formData.get('scopeOfReview')?.toString().trim() || 'Preliminary Suitability Assessment';
		const reviewerComments = formData.get('reviewerComments')?.toString().trim() || null;
		const supportingOpinionRef = formData.get('supportingOpinionRef')?.toString().trim() || null;
		const reviewedStudyVersion = formData.get('reviewedStudyVersion')?.toString().trim() || 'v1';

		if (!(PROFESSIONAL_ROLES as readonly string[]).includes(rawRole)) {
			return fail(400, { error: 'Invalid professional role.' });
		}
		if (!(PROFESSIONAL_REVIEW_STATUSES as readonly string[]).includes(rawStatus)) {
			return fail(400, { error: 'Invalid review status.' });
		}

		// Phase 2 & 8 Governance: Formal CasualtyActuary approval requires verified actuarial credentials
		if (
			rawRole === 'CasualtyActuary' &&
			(rawStatus === 'Approved' || rawStatus === 'ApprovedWithQualifications')
		) {
			const credCheck = canIssueFormalActuarialApproval({
				role: locals.user.role,
				professionalCredentials: (locals.user as any).professionalCredentials,
				credentialVerified: (locals.user as any).credentialVerified
			});
			if (!credCheck.allowed) {
				return fail(403, { error: credCheck.reason || 'Verified actuarial credentials required.' });
			}
		}

		const now = new Date().toISOString();
		await db.insert(professionalReviews).values({
			id: crypto.randomUUID(),
			engagementId: params.engagementId,
			reviewStatus: rawStatus as ProfessionalReviewStatus,
			reviewerUserId: locals.user.id,
			reviewerName: locals.user.name || locals.user.email,
			professionalRole: rawRole as ProfessionalRole,
			reviewDate: now.slice(0, 10),
			scopeOfReview,
			reviewedStudyVersion,
			reviewerComments,
			supportingOpinionRef,
			createdAt: now,
			updatedAt: now
		});

		await recordActivityEvent(db, {
			engagementId: params.engagementId,
			stage: 'professional_approval',
			eventType: 'professional_review_submitted',
			headline: `Professional review recorded by ${locals.user.name || locals.user.email} (${rawRole}): ${rawStatus}.`,
			detail: reviewerComments || scopeOfReview,
			severity: rawStatus === 'Approved' || rawStatus === 'ApprovedWithQualifications' ? 'success' : 'warning'
		});

		return { professionalReviewSaved: true };
	},

	requestRevision: async ({ request, params, platform, locals }) => {
		if (!locals.user) return fail(401, { error: 'Authentication required.' });
		const perms = resolveWorkspacePermissions(locals.user.role);
		if (!perms.canManageReconciliation && !perms.canSubmitProfessionalReview) {
			return fail(403, { error: 'Consultant or Reviewer access required.' });
		}
		if (!platform?.env?.DB) return fail(503, { error: 'Database binding unavailable.' });

		const db = getDb(platform.env.DB);
		const formData = await request.formData();
		const studyId = formData.get('studyId')?.toString() || '';
		const specialistRole = formData.get('specialistRole')?.toString() as FeasibilitySpecialistRole;
		const feedback = formData.get('feedback')?.toString().trim() || '';
		if (!studyId || !specialistRole || !feedback) {
			return fail(400, { error: 'Study ID, specialist role, and revision feedback are required.' });
		}

		await requestSpecialistTaskRevision(db, {
			studyId,
			engagementId: params.engagementId,
			specialistRole,
			feedback
		});
		await invalidateApprovedReviewsOnMaterialChange(
			db,
			params.engagementId,
			`Revision requested for ${specialistRole}: ${feedback}`
		);
		return { revisionRequested: true };
	}
};
