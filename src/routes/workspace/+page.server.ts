import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { desc, eq } from 'drizzle-orm';
import { getDb } from '$lib/server/db';
import { auditLogs, clients, engagements } from '$lib/server/db/schema';
import { isPlatformAdminRole } from '$lib/server/auth/tenancy';
import { INDUSTRY_SLUGS, JURISDICTIONS, normalizeIndustrySlug, normalizeJurisdiction } from '$lib/cohorts';

export const load: PageServerLoad = async ({ locals, platform, url }) => {
	if (!locals.user) {
		throw redirect(303, `/login?redirectTo=${encodeURIComponent(url.pathname)}`);
	}

	const isAdmin = isPlatformAdminRole(locals.user.role);
	const userOrgId = locals.user.organizationId ?? null;

	let engagementList: Array<any> = [];

	if (platform?.env?.DB) {
		const db = getDb(platform.env.DB);
		if (isAdmin) {
			engagementList = await db.query.engagements.findMany({
				with: {
					client: true,
					documents: true,
					policies: true,
					missingInfoRequests: true
				},
				orderBy: [desc(engagements.createdAt)],
				limit: 50
			});
		} else if (userOrgId) {
			engagementList = await db.query.engagements.findMany({
				where: eq(engagements.organizationId, userOrgId),
				with: {
					client: true,
					documents: true,
					policies: true,
					missingInfoRequests: true
				},
				orderBy: [desc(engagements.createdAt)],
				limit: 50
			});
		}
	}

	return {
		user: locals.user,
		engagements: engagementList,
		industryOptions: [...INDUSTRY_SLUGS],
		jurisdictionOptions: [...JURISDICTIONS],
		hasOpenAiKey: Boolean(platform?.env?.OPENAI_API_KEY)
	};
};

export const actions: Actions = {
	createEngagement: async ({ request, platform, locals }) => {
		if (!locals.user) {
			return fail(401, { error: 'Authentication required.' });
		}

		const formData = await request.formData();
		const clientName = formData.get('clientName')?.toString().trim() || '';
		const engagementTitle = formData.get('title')?.toString().trim() || '';
		const industrySlug = normalizeIndustrySlug(formData.get('industrySlug')?.toString());
		const jurisdiction = normalizeJurisdiction(formData.get('jurisdiction')?.toString());
		const primaryContactName = formData.get('primaryContactName')?.toString().trim() || null;
		const primaryContactEmail = formData.get('primaryContactEmail')?.toString().trim() || null;
		const summaryNotes = formData.get('summaryNotes')?.toString().trim() || null;

		if (!clientName) {
			return fail(400, { error: 'Client / business name is required.' });
		}

		if (!platform?.env?.DB) {
			return fail(503, { error: 'Database binding unavailable.' });
		}

		const db = getDb(platform.env.DB);
		const now = new Date().toISOString();
		const clientId = crypto.randomUUID();
		const engagementId = crypto.randomUUID();
		const orgId = locals.user.organizationId ?? null;
		const resolvedTitle = engagementTitle || `${clientName} — Captive Suitability & Program Review`;

		await db.insert(clients).values({
			id: clientId,
			organizationId: orgId,
			name: clientName,
			industrySlug,
			jurisdiction,
			primaryContactName,
			primaryContactEmail,
			createdAt: now,
			updatedAt: now
		});

		await db.insert(engagements).values({
			id: engagementId,
			organizationId: orgId,
			clientId,
			title: resolvedTitle,
			status: 'Intake',
			leadConsultantUserId: locals.user.id,
			summaryNotes,
			createdAt: now,
			updatedAt: now
		});

		await db.insert(auditLogs).values({
			id: crypto.randomUUID(),
			userId: locals.user.id,
			action: 'CLIENT_ENGAGEMENT_CREATED',
			targetEntity: `Engagement:${engagementId}`,
			details: JSON.stringify({ clientId, clientName, industrySlug, jurisdiction }),
			timestamp: now
		});

		throw redirect(303, `/workspace/${engagementId}`);
	}
};
