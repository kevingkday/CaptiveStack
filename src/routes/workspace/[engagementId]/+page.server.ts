import { error, fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { desc, eq } from 'drizzle-orm';
import { getDb } from '$lib/server/db';
import {
	auditLogs,
	DOCUMENT_CATEGORIES,
	documentRecords,
	engagementDocuments,
	engagements,
	insurancePolicies,
	missingInfoRequests,
	modelUsageLogs,
	policyCoverages,
	policyProvisions,
	type DocumentCategory
} from '$lib/server/db/schema';
import { canAccessOrganization } from '$lib/server/auth/tenancy';
import {
	isAllowedDocumentType,
	MAX_DOCUMENT_UPLOAD_BYTES
} from '$lib/server/storage/signing';
import { analyzeInsuranceProgramDocument } from '$lib/server/extraction/program';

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

	return {
		user: locals.user,
		engagement,
		programWideFindings,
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
	}
};
