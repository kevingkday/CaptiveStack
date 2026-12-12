import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { eq } from 'drizzle-orm';
import { getDb } from '$lib/server/db';
import { memberSurveys, projects } from '$lib/server/db/schema';
import { createPresignedDocumentUpload } from '$lib/server/storage';
import {
	isAllowedDocumentType,
	MAX_DOCUMENT_UPLOAD_BYTES
} from '$lib/server/storage/signing';
import { isDemoMode } from '$lib/server/auth/demo';
import { resolveSurveyAccess } from '$lib/server/survey/token';
import { canAccessOrganization, isPlatformAdminRole } from '$lib/server/auth/tenancy';

const VALID_PARENT_TYPES = new Set([
	'Project',
	'MemberSurvey',
	'Association',
	'FeasibilityAssessment'
]);

export const POST: RequestHandler = async ({ request, platform, locals }) => {
	try {
		const body = await request.json();
		const { parentEntityType, parentId, fileName, fileType, fileSize, surveyToken } = body ?? {};

		if (!parentEntityType || !parentId || !fileName || !fileType) {
			return json(
				{ error: 'Missing required parameters: parentEntityType, parentId, fileName, fileType' },
				{ status: 400 }
			);
		}

		if (!VALID_PARENT_TYPES.has(parentEntityType)) {
			return json({ error: 'Invalid parentEntityType' }, { status: 400 });
		}

		if (!isAllowedDocumentType(String(fileName), String(fileType))) {
			return json(
				{ error: 'Unsupported file type. Allowed: PDF, CSV, XLS, XLSX, DOCX, TXT.' },
				{ status: 415 }
			);
		}

		if (typeof fileSize === 'number' && fileSize > MAX_DOCUMENT_UPLOAD_BYTES) {
			return json(
				{ error: 'File exceeds the 25MB maximum document size.' },
				{ status: 413 }
			);
		}

		const db = platform?.env?.DB ? getDb(platform.env.DB) : null;
		const demoMode = isDemoMode(platform?.env);
		const signingSecret = platform?.env?.SESSION_SECRET || (demoMode ? 'dev-local-upload-secret' : '');

		if (!signingSecret) {
			return json(
				{ error: 'Upload signing secret is not configured on this environment.' },
				{ status: 503 }
			);
		}

		let resolvedOrgId: string | null = locals.user?.organizationId ?? null;

		// Authorization: require authenticated user OR valid surveyToken for MemberSurvey
		if (locals.user) {
			if (!isPlatformAdminRole(locals.user.role) && db && parentEntityType === 'Project') {
				const project = await db.query.projects.findFirst({
					where: eq(projects.id, parentId)
				});
				if (!project || !canAccessOrganization(locals.user, project.organizationId)) {
					return json({ error: 'Forbidden: project access denied.' }, { status: 403 });
				}
				resolvedOrgId = project.organizationId ?? resolvedOrgId;
			}
		} else if (parentEntityType === 'MemberSurvey' && typeof surveyToken === 'string' && surveyToken.length > 0) {
			if (db) {
				const survey = await db.query.memberSurveys.findFirst({
					where: eq(memberSurveys.token, surveyToken),
					with: { project: true }
				});
				const access = resolveSurveyAccess({
					token: surveyToken,
					demoMode,
					hasExactRecord: Boolean(survey && survey.id === parentId)
				});
				if (access === 'deny' || !survey) {
					return json({ error: 'Invalid or unauthorized survey token.' }, { status: 403 });
				}
				resolvedOrgId = survey.project?.organizationId ?? null;
			} else if (
				resolveSurveyAccess({ token: surveyToken, demoMode, hasExactRecord: true }) === 'deny'
			) {
				return json({ error: 'Invalid or unauthorized survey token.' }, { status: 403 });
			}
		} else {
			return json({ error: 'Authentication or valid survey token is required.' }, { status: 401 });
		}

		const result = await createPresignedDocumentUpload(db, {
			parentEntityType,
			parentId,
			organizationId: resolvedOrgId,
			fileName: String(fileName),
			fileType: String(fileType),
			fileSize: typeof fileSize === 'number' ? fileSize : undefined,
			signingSecret,
			surveyToken: typeof surveyToken === 'string' ? surveyToken : undefined
		});

		return json(result);
	} catch (err: any) {
		console.error('[Presigned URL Generation Error]', err);
		return json({ error: err.message || 'Failed to generate upload URL' }, { status: 500 });
	}
};
