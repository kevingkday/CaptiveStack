import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { eq } from 'drizzle-orm';
import { getDb } from '$lib/server/db';
import { documentRecords } from '$lib/server/db/schema';
import { isDemoMode } from '$lib/server/auth/demo';
import {
	MAX_DOCUMENT_UPLOAD_BYTES,
	verifyUploadPayload
} from '$lib/server/storage/signing';

export const PUT: RequestHandler = async ({ request, url, platform }) => {
	const key = url.searchParams.get('key') || '';
	const docId = url.searchParams.get('docId') || '';
	const contentType = url.searchParams.get('type') || 'application/octet-stream';
	const expRaw = url.searchParams.get('exp') || '';
	const sig = url.searchParams.get('sig') || '';
	const exp = Number.parseInt(expRaw, 10);

	if (!key || !docId || !sig || !Number.isFinite(exp)) {
		return json({ error: 'Missing required signed upload parameters.' }, { status: 400 });
	}

	const demoMode = isDemoMode(platform?.env);
	const signingSecret = platform?.env?.SESSION_SECRET || (demoMode ? 'dev-local-upload-secret' : '');
	if (!signingSecret) {
		return json({ error: 'Upload signing secret is not configured.' }, { status: 503 });
	}

	const isValidSig = await verifyUploadPayload(
		{ key, docId, contentType, exp },
		sig,
		signingSecret
	);
	if (!isValidSig) {
		return json({ error: 'Invalid or expired upload signature.' }, { status: 403 });
	}

	const arrayBuffer = await request.arrayBuffer();
	if (arrayBuffer.byteLength === 0) {
		return json({ error: 'Uploaded file is empty.' }, { status: 400 });
	}
	if (arrayBuffer.byteLength > MAX_DOCUMENT_UPLOAD_BYTES) {
		return json({ error: 'Uploaded file exceeds 25MB limit.' }, { status: 413 });
	}

	const isProduction = platform?.env?.ENVIRONMENT === 'production' || (!demoMode && Boolean(platform?.env?.DB));

	if (platform?.env?.DOCUMENTS_BUCKET) {
		try {
			await platform.env.DOCUMENTS_BUCKET.put(key, arrayBuffer, {
				httpMetadata: {
					contentType
				}
			});
		} catch (err) {
			console.error('[R2 Storage Upload Error]', err);
			return json({ error: 'Failed to write document to R2 storage.' }, { status: 500 });
		}
	} else if (isProduction) {
		return json(
			{ error: 'Document storage bucket (DOCUMENTS_BUCKET) is not bound in this environment.' },
			{ status: 503 }
		);
	}

	if (platform?.env?.DB) {
		try {
			const db = getDb(platform.env.DB);
			await db
				.update(documentRecords)
				.set({ status: 'Verified' })
				.where(eq(documentRecords.id, docId));
		} catch (err) {
			console.error('[D1 Document Status Update Error]', err);
			return json({ error: 'Failed to update document status.' }, { status: 500 });
		}
	}

	return json({
		success: true,
		documentId: docId,
		blobKey: key,
		status: 'Verified',
		storedInR2: Boolean(platform?.env?.DOCUMENTS_BUCKET),
		message: 'Document uploaded and verified.'
	});
};
