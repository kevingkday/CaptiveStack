import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { desc, eq } from 'drizzle-orm';
import { getDb } from '$lib/server/db';
import {
	engagementActivityEvents,
	engagements,
	studyCheckpoints,
	studyRuns
} from '$lib/server/db/schema';
import { canAccessOrganization } from '$lib/server/auth/tenancy';
import {
	recoverInterruptedStudyRuns,
	transitionStudyRunStatus
} from '$lib/server/workflow/durable-runner';

export const GET: RequestHandler = async ({ params, locals, platform }) => {
	if (!locals.user) return json({ error: 'Authentication required.' }, { status: 401 });
	if (!platform?.env?.DB) return json({ error: 'Database binding unavailable.' }, { status: 503 });

	const db = getDb(platform.env.DB);
	const engagement = await db.query.engagements.findFirst({
		where: eq(engagements.id, params.engagementId)
	});
	if (!engagement) return json({ error: 'Engagement not found.' }, { status: 404 });
	if (!canAccessOrganization(locals.user, engagement.organizationId)) {
		return json({ error: 'Forbidden.' }, { status: 403 });
	}

	const latestRun = await db.query.studyRuns.findFirst({
		where: eq(studyRuns.engagementId, engagement.id),
		orderBy: [desc(studyRuns.startedAt)]
	});
	const checkpoints = latestRun
		? await db.query.studyCheckpoints.findMany({
				where: eq(studyCheckpoints.studyRunId, latestRun.id),
				orderBy: [desc(studyCheckpoints.seq)],
				limit: 20
			})
		: [];
	const events = await db.query.engagementActivityEvents.findMany({
		where: eq(engagementActivityEvents.engagementId, engagement.id),
		orderBy: [desc(engagementActivityEvents.createdAt)],
		limit: 15
	});

	// Plain-English response (no raw prompts, tokens, or model IDs exposed)
	return json({
		engagementId: engagement.id,
		engagementType: engagement.engagementType,
		activeRun: latestRun
			? {
					id: latestRun.id,
					status: latestRun.status,
					currentStepLabel: latestRun.currentStepLabel,
					waitingReason: latestRun.waitingReason,
					checkpointCount: latestRun.checkpointSeq,
					startedAt: latestRun.startedAt,
					lastHeartbeatAt: latestRun.lastHeartbeatAt,
					completedAt: latestRun.completedAt
				}
			: null,
		completedSteps: checkpoints.map((c) => ({
			seq: c.seq,
			stepKey: c.stepKey,
			status: c.status,
			createdAt: c.createdAt
		})),
		recentActivity: events.map((e) => ({
			headline: e.headline,
			detail: e.detail,
			severity: e.severity,
			createdAt: e.createdAt
		}))
	});
};

export const POST: RequestHandler = async ({ params, request, locals, platform }) => {
	if (!locals.user) return json({ error: 'Authentication required.' }, { status: 401 });
	if (!platform?.env?.DB) return json({ error: 'Database binding unavailable.' }, { status: 503 });

	const db = getDb(platform.env.DB);
	const engagement = await db.query.engagements.findFirst({
		where: eq(engagements.id, params.engagementId)
	});
	if (!engagement) return json({ error: 'Engagement not found.' }, { status: 404 });
	if (!canAccessOrganization(locals.user, engagement.organizationId)) {
		return json({ error: 'Forbidden.' }, { status: 403 });
	}

	const body = (await request.json().catch(() => ({}))) as {
		action?: 'pause' | 'resume' | 'cancel' | 'recover';
		studyRunId?: string;
		reason?: string;
	};

	if (body.action === 'recover') {
		const recovered = await recoverInterruptedStudyRuns(db, engagement.id);
		return json({ recovered });
	}

	const run = body.studyRunId
		? await db.query.studyRuns.findFirst({ where: eq(studyRuns.id, body.studyRunId) })
		: await db.query.studyRuns.findFirst({
				where: eq(studyRuns.engagementId, engagement.id),
				orderBy: [desc(studyRuns.startedAt)]
			});
	if (!run || run.engagementId !== engagement.id) {
		return json({ error: 'No active study run found.' }, { status: 404 });
	}

	if (body.action === 'pause') {
		await transitionStudyRunStatus(db, run.id, 'Paused', { reason: body.reason || 'Paused by user' });
	} else if (body.action === 'resume') {
		await transitionStudyRunStatus(db, run.id, 'Queued', { reason: 'Resumed by user' });
	} else if (body.action === 'cancel') {
		await transitionStudyRunStatus(db, run.id, 'Cancelled', { reason: body.reason || 'Cancelled by user' });
	} else {
		return json({ error: 'Unsupported action. Use pause, resume, cancel, or recover.' }, { status: 400 });
	}

	return json({ ok: true, studyRunId: run.id, action: body.action });
};
