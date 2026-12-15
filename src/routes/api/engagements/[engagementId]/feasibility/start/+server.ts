import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { eq } from 'drizzle-orm';
import { getDb } from '$lib/server/db';
import { engagements } from '$lib/server/db/schema';
import { canAccessOrganization } from '$lib/server/auth/tenancy';
import { checkRateLimit } from '$lib/server/security/guards';
import {
	startDurableStudyRun,
	type EngagementPathway,
	type NewProgramSpecification
} from '$lib/server/workflow/durable-runner';

/**
 * Non-blocking Durable Feasibility Study Starter (HTTP 202 Accepted).
 * Never holds an HTTP request open for the duration of a study; returns immediately
 * with a durable studyRunId so the user can close their browser and return later.
 */
export const POST: RequestHandler = async ({ params, request, locals, platform }) => {
	if (!locals.user) {
		return json({ error: 'Authentication required.' }, { status: 401 });
	}
	const rl = checkRateLimit(`feasibility-start:${locals.user.id}`, 10, 60_000);
	if (!rl.allowed) {
		return json(
			{ error: `Rate limit exceeded. Retry in ${rl.retryAfterSeconds}s.` },
			{ status: 429 }
		);
	}
	if (!platform?.env?.DB) {
		return json({ error: 'Database binding unavailable.' }, { status: 503 });
	}

	const db = getDb(platform.env.DB);
	const engagement = await db.query.engagements.findFirst({
		where: eq(engagements.id, params.engagementId)
	});
	if (!engagement) {
		return json({ error: 'Engagement not found.' }, { status: 404 });
	}
	if (!canAccessOrganization(locals.user, engagement.organizationId)) {
		return json({ error: 'Forbidden.' }, { status: 403 });
	}

	let body: {
		engagementType?: EngagementPathway;
		newProgramSpec?: NewProgramSpecification;
		budgets?: {
			maxIterations?: number;
			maxRevisions?: number;
			budgetUsd?: number;
			maxDurationSec?: number;
		};
	} = {};
	try {
		body = await request.json();
	} catch {
		body = {};
	}

	const engagementType: EngagementPathway =
		body.engagementType === 'new_program' || engagement.engagementType === 'new_program'
			? 'new_program'
			: 'existing_program';

	const run = await startDurableStudyRun(db, {
		engagementId: engagement.id,
		engagementType,
		newProgramSpec: body.newProgramSpec ?? null,
		triggeredByUserId: locals.user.id,
		budgets: body.budgets
	});

	return json(
		{
			accepted: true,
			studyRunId: run.id,
			status: run.status,
			engagementType: run.engagementType,
			currentStepLabel: run.currentStepLabel
		},
		{ status: 202 }
	);
};
