import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { eq } from 'drizzle-orm';
import { getDb } from '$lib/server/db';
import { documentRecords, memberSurveys } from '$lib/server/db/schema';
import { isDemoMode } from '$lib/server/auth/demo';
import { resolveSurveyAccess } from '$lib/server/survey/token';
import { canAccessOrganization, isPlatformAdminRole } from '$lib/server/auth/tenancy';
import { isSafeBlobKey } from '$lib/server/storage/signing';

function sanitizeDownloadFilename(name: string): string {
	return name.replace(/[^a-zA-Z0-9._ -]/g, '_');
}

export const GET: RequestHandler = async ({ url, platform, locals }) => {
	const docId = url.searchParams.get('docId')?.trim() || '';
	const surveyToken = url.searchParams.get('surveyToken')?.trim() || '';

	if (!docId) {
		throw error(400, 'Missing document identifier (docId).');
	}

	if (!locals.user && !surveyToken) {
		throw error(401, 'Authentication or valid survey token is required to download documents.');
	}

	if (!platform?.env?.DB) {
		throw error(503, 'Database binding unavailable.');
	}

	const db = getDb(platform.env.DB);
	const record = await db.query.documentRecords.findFirst({
		where: eq(documentRecords.id, docId)
	});

	if (!record || !isSafeBlobKey(record.blobKey)) {
		throw error(404, 'Document not found.');
	}

	// Enforce tenant or survey-token authorization
	let authorized = false;

	if (locals.user) {
		if (isPlatformAdminRole(locals.user.role)) {
			authorized = true;
		} else if (canAccessOrganization(locals.user, record.organizationId)) {
			authorized = true;
		}
	}

	if (!authorized && surveyToken && record.parentEntityType === 'MemberSurvey') {
		const demoMode = isDemoMode(platform?.env);
		const survey = await db.query.memberSurveys.findFirst({
			where: eq(memberSurveys.token, surveyToken)
		});
		const access = resolveSurveyAccess({
			token: surveyToken,
			demoMode,
			hasExactRecord: Boolean(survey && survey.id === record.parentId)
		});
		if (access === 'allow') {
			authorized = true;
		}
	}

	if (!authorized) {
		throw error(403, 'Forbidden: you do not have access to this document.');
	}

	if (!platform.env.DOCUMENTS_BUCKET) {
		throw error(503, 'Document storage bucket (DOCUMENTS_BUCKET) is not configured.');
	}

	const obj = await platform.env.DOCUMENTS_BUCKET.get(record.blobKey);
	if (!obj) {
		throw error(404, 'Stored document object not found.');
	}

	const safeName = sanitizeDownloadFilename(record.fileName);
	const headers = new Headers();
	headers.set('Content-Type', obj.httpMetadata?.contentType || record.fileType || 'application/octet-stream');
	headers.set('Content-Disposition', `attachment; filename="${safeName}"`);
	headers.set('X-Content-Type-Options', 'nosniff');
	headers.set('Cache-Control', 'private, no-store');

	return new Response(obj.body as BodyInit, {
		status: 200,
		headers
	});
};
