import type { Database } from '$lib/server/db';
import { documentRecords } from '$lib/server/db/schema';
import { signUploadPayload, UPLOAD_URL_TTL_SECONDS } from './signing';

export interface PresignedUploadResult {
	uploadUrl: string;
	downloadUrl: string;
	blobKey: string;
	documentId: string;
	method: 'PUT' | 'POST';
	headers: Record<string, string>;
	expiresAt: string;
}

function sanitizeFileName(name: string): string {
	return name.replace(/[^a-zA-Z0-9._-]/g, '_');
}

/**
 * Generates an HMAC-signed edge upload destination and records the pending document in D1.
 * Zero local disk storage: files route directly to Cloudflare R2 storage.
 */
export async function createPresignedDocumentUpload(
	db: Database | null,
	options: {
		parentEntityType: 'Project' | 'MemberSurvey' | 'Association' | 'FeasibilityAssessment';
		parentId: string;
		organizationId?: string | null;
		fileName: string;
		fileType: string;
		fileSize?: number;
		signingSecret: string;
		surveyToken?: string;
	}
): Promise<PresignedUploadResult> {
	const documentId = crypto.randomUUID();
	const safeName = sanitizeFileName(options.fileName);
	const tenantPrefix = options.organizationId ? `orgs/${options.organizationId}/` : '';
	const blobKey = `${tenantPrefix}${options.parentEntityType.toLowerCase()}s/${options.parentId}/${documentId}_${safeName}`;

	const exp = Math.floor(Date.now() / 1000) + UPLOAD_URL_TTL_SECONDS;
	const sig = await signUploadPayload(
		{
			key: blobKey,
			docId: documentId,
			contentType: options.fileType,
			exp
		},
		options.signingSecret
	);

	const uploadUrl = `/api/documents/upload?key=${encodeURIComponent(blobKey)}&docId=${encodeURIComponent(documentId)}&type=${encodeURIComponent(options.fileType)}&exp=${exp}&sig=${sig}`;
	const downloadUrl = options.surveyToken
		? `/api/documents/download?docId=${encodeURIComponent(documentId)}&surveyToken=${encodeURIComponent(options.surveyToken)}`
		: `/api/documents/download?docId=${encodeURIComponent(documentId)}`;

	if (db) {
		await db.insert(documentRecords).values({
			id: documentId,
			organizationId: options.organizationId ?? null,
			parentEntityType: options.parentEntityType,
			parentId: options.parentId,
			fileName: options.fileName,
			blobKey,
			fileType: options.fileType,
			status: 'PendingUpload',
			createdAt: new Date().toISOString()
		});
	}

	return {
		uploadUrl,
		downloadUrl,
		blobKey,
		documentId,
		method: 'PUT',
		headers: {
			'Content-Type': options.fileType
		},
		expiresAt: new Date(exp * 1000).toISOString()
	};
}
