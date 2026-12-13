import { error, fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { desc, eq } from 'drizzle-orm';
import { getDb } from '$lib/server/db';
import {
	agentRuns,
	auditLogs,
	claims,
	claimsAnalysisSnapshots,
	DECISION_GATE_STATUSES,
	DOCUMENT_CATEGORIES,
	documentRecords,
	engagementDocuments,
	engagements,
	insurancePolicies,
	lossRuns,
	missingInfoRequests,
	modelUsageLogs,
	policyCoverages,
	policyProvisions,
	riskLayerAssessments,
	suitabilityDecisions,
	type DecisionGateStatus,
	type DocumentCategory
} from '$lib/server/db/schema';
import { canAccessOrganization } from '$lib/server/auth/tenancy';
import {
	isAllowedDocumentType,
	MAX_DOCUMENT_UPLOAD_BYTES
} from '$lib/server/storage/signing';
import { analyzeInsuranceProgramDocument } from '$lib/server/extraction/program';
import { runClaimsAnalysisAgent } from '$lib/server/agents/claims-analysis';
import { computeDeterministicClaimsAnalytics } from '$lib/server/analytics/claims';
import { runPreliminarySuitabilityOrchestration } from '$lib/server/agents/lead-consultant';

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
			}
		}
	});

	if (!engagement) {
		throw error(404, 'Client engagement not found.');
	}

	if (!canAccessOrganization(locals.user, engagement.organizationId)) {
		throw error(403, 'Forbidden: you do not have access to this engagement.');
	}

	const usageLogs = await db.query.modelUsageLogs.findMany({
		where: eq(modelUsageLogs.engagementId, engagement.id),
		orderBy: [desc(modelUsageLogs.createdAt)],
		limit: 20
	});

	const programWideFindings = (engagement.provisions || []).filter((p) => !p.policyId);
	const latestClaimsSnapshot = engagement.claimsSnapshots?.[0] ?? null;
	const latestClaimsMetrics = latestClaimsSnapshot
		? JSON.parse(latestClaimsSnapshot.metricsJson)
		: null;
	const latestSuitability = engagement.suitabilityDecisions?.[0] ?? null;

	return {
		user: locals.user,
		engagement,
		programWideFindings,
		latestClaimsSnapshot,
		latestClaimsMetrics,
		latestSuitability,
		usageLogs,
		documentCategories: [...DOCUMENT_CATEGORIES],
		hasOpenAiKey: Boolean(platform.env.OPENAI_API_KEY),
		hasR2Bucket: Boolean(platform.env.DOCUMENTS_BUCKET)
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
			const result = await analyzeInsuranceProgramDocument({
				bytes,
				fileName: doc.fileName,
				mimeType: doc.fileType,
				documentCategory: doc.documentCategory,
				clientName: engagement.client?.name || 'Client',
				industrySlug: engagement.client?.industrySlug || 'other',
				jurisdiction: engagement.client?.jurisdiction || 'OTHER',
				env: platform.env,
				db,
				engagementId: engagement.id
			});

			for (const pol of result.analysis.policies) {
				const policyId = crypto.randomUUID();
				await db.insert(insurancePolicies).values({
					id: policyId,
					engagementId: engagement.id,
					sourceDocumentId: doc.id,
					sourcePageRef: pol.sourcePageRef || null,
					carrierName: pol.carrierName || 'Unknown Carrier',
					policyNumber: pol.policyNumber || null,
					lineOfBusiness: pol.lineOfBusiness || 'Commercial Lines',
					policyPeriodStart: pol.policyPeriodStart || null,
					policyPeriodEnd: pol.policyPeriodEnd || null,
					annualPremium: pol.annualPremium,
					currency: pol.currency || 'USD',
					coverageTrigger: pol.coverageTrigger || 'Unknown',
					namedInsuredsJson: JSON.stringify(pol.namedInsureds || []),
					exposuresJson: JSON.stringify(pol.exposures || []),
					verificationStatus: pol.verificationStatus,
					confidence: pol.confidence,
					createdAt: now
				});

				for (const cov of pol.coverages || []) {
					await db.insert(policyCoverages).values({
						id: crypto.randomUUID(),
						policyId,
						engagementId: engagement.id,
						sourceDocumentId: doc.id,
						sourcePageRef: cov.sourcePageRef || null,
						coverageName: cov.coverageName,
						limitAmount: cov.limitAmount,
						sublimitAmount: cov.sublimitAmount,
						deductibleAmount: cov.deductibleAmount,
						sirAmount: cov.sirAmount,
						aggregateLimit: cov.aggregateLimit,
						retentionNotes: cov.retentionNotes || null,
						verificationStatus: cov.verificationStatus,
						sourceExcerpt: cov.sourceExcerpt || null
					});
				}

				for (const prov of pol.provisions || []) {
					await db.insert(policyProvisions).values({
						id: crypto.randomUUID(),
						policyId,
						engagementId: engagement.id,
						sourceDocumentId: doc.id,
						sourcePageRef: prov.sourcePageRef || null,
						provisionType: prov.provisionType,
						title: prov.title,
						summary: prov.summary,
						impactSeverity: prov.impactSeverity,
						requiresBrokerReview: prov.requiresBrokerReview,
						verificationStatus: prov.verificationStatus,
						sourceExcerpt: prov.sourceExcerpt || null
					});
				}
			}

			for (const finding of result.analysis.programWideFindings || []) {
				await db.insert(policyProvisions).values({
					id: crypto.randomUUID(),
					policyId: null,
					engagementId: engagement.id,
					sourceDocumentId: doc.id,
					sourcePageRef: finding.sourcePageRef || null,
					provisionType: finding.provisionType,
					title: finding.title,
					summary: finding.summary,
					impactSeverity: finding.impactSeverity,
					requiresBrokerReview: finding.requiresBrokerReview,
					verificationStatus: finding.verificationStatus,
					sourceExcerpt: finding.sourceExcerpt || null
				});
			}

			for (const reqItem of result.analysis.missingInformation || []) {
				await db.insert(missingInfoRequests).values({
					id: crypto.randomUUID(),
					engagementId: engagement.id,
					category: reqItem.category,
					question: reqItem.question,
					rationale: reqItem.rationale,
					priority: reqItem.priority,
					status: 'Open',
					createdAt: now
				});
			}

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
				policiesExtracted: result.analysis.policies.length,
				missingInfoCreated: result.analysis.missingInformation.length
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
					claimStatus: c.claimStatus,
					paidLoss: c.paidLoss,
					outstandingReserve: c.outstandingReserve,
					lae: c.lae,
					incurredLoss: c.incurredLoss,
					recoveries: c.recoveries,
					deductibleAmount: c.deductibleAmount ?? null,
					exposureBasis: c.exposureBasis || null,
					description: c.description || null,
					verificationStatus: 'VERIFIED_PROVISION'
				});
			}

			// Recompute deterministic snapshot across ALL normalized claims in the engagement
			const allClaims = await db.query.claims.findMany({
				where: eq(claims.engagementId, engagement.id)
			});

			const totalAnnualPremium = (engagement.policies || []).reduce(
				(acc, p) => acc + (p.annualPremium || 0),
				0
			);

			const analytics = computeDeterministicClaimsAnalytics(
				allClaims.map((c) => ({
					claimNumber: c.claimNumber,
					policyYear: c.policyYear,
					lossDate: c.lossDate,
					reportDate: c.reportDate,
					lineOfBusiness: c.lineOfBusiness,
					claimStatus: c.claimStatus as 'Open' | 'Closed' | 'Reopened' | 'Unknown',
					paidLoss: c.paidLoss,
					outstandingReserve: c.outstandingReserve,
					lae: c.lae,
					incurredLoss: c.incurredLoss,
					recoveries: c.recoveries,
					deductibleAmount: c.deductibleAmount,
					exposureBasis: c.exposureBasis,
					description: c.description,
					sourcePageRef: c.sourcePageRef
				})),
				{ annualPremium: totalAnnualPremium > 0 ? totalAnnualPremium : null }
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
			const latestSnapshot = engagement.claimsSnapshots?.[0];
			const clientContext = {
				client: {
					name: engagement.client?.name,
					industrySlug: engagement.client?.industrySlug,
					jurisdiction: engagement.client?.jurisdiction
				},
				insuranceProgram: (engagement.policies || []).map((p) => ({
					carrierName: p.carrierName,
					lineOfBusiness: p.lineOfBusiness,
					annualPremium: p.annualPremium,
					coverageTrigger: p.coverageTrigger,
					verificationStatus: p.verificationStatus,
					coverages: (p.coverages || []).map((c) => ({
						coverageName: c.coverageName,
						limitAmount: c.limitAmount,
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
				deterministicClaimsAnalytics: latestSnapshot
					? JSON.parse(latestSnapshot.metricsJson)
					: { note: 'No loss runs normalized yet.' },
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
				decisionStatus: 'PENDING',
				createdAt: now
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
	}
};
