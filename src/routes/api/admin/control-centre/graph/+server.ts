import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getDb } from '$lib/server/db';
import { isPlatformAdminRole } from '$lib/server/auth/tenancy';
import { buildAgentGraphSnapshot } from '$lib/server/observability/event-bus';

export const GET: RequestHandler = async ({ url, locals, platform }) => {
	if (!locals.user || !isPlatformAdminRole(locals.user.role)) {
		return json({ error: 'Administrator access required.' }, { status: 403 });
	}
	if (!platform?.env?.DB) {
		return json({ error: 'Database binding unavailable.' }, { status: 503 });
	}
	const db = getDb(platform.env.DB);
	const engagementId = url.searchParams.get('engagementId');
	const studyRunId = url.searchParams.get('studyRunId');
	const maxSeqRaw = url.searchParams.get('maxSeq');
	const maxSeq = maxSeqRaw !== null && maxSeqRaw !== '' ? Number.parseInt(maxSeqRaw, 10) : null;

	const snapshot = await buildAgentGraphSnapshot(db, {
		engagementId,
		studyRunId,
		maxSeq: maxSeq !== null && Number.isFinite(maxSeq) ? maxSeq : null
	});

	return json(snapshot);
};
