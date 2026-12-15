import { error, fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { desc, eq } from 'drizzle-orm';
import { getDb } from '$lib/server/db';
import {
	agentConfigVersions,
	agentLabRuns,
	engagements,
	insuranceKnowledgeLibrary,
	researchQueryCache,
	studyRuns
} from '$lib/server/db/schema';
import { isPlatformAdminRole } from '$lib/server/auth/tenancy';
import { AGENT_CATALOG, AGENT_IDS, isValidAgentId, type AgentId } from '$lib/server/agents/registry';
import {
	createDraftConfigVersion,
	ensureBaseAgentConfigVersion,
	publishConfigVersion,
	rollbackConfigVersion
} from '$lib/server/agents/config-versions';
import { buildAgentGraphSnapshot } from '$lib/server/observability/event-bus';
import { reviewKnowledgeLibraryEntry } from '$lib/server/research/tools';

export const load: PageServerLoad = async ({ locals, platform, url }) => {
	if (!locals.user) {
		throw redirect(303, `/login?redirectTo=${encodeURIComponent(url.pathname)}`);
	}
	if (!isPlatformAdminRole(locals.user.role)) {
		throw error(403, 'Administrator access required for the Agent Control Centre.');
	}
	if (!platform?.env?.DB) {
		throw error(503, 'Database binding unavailable.');
	}

	const db = getDb(platform.env.DB);

	// Ensure base v1 config versions exist for all 12 registered agents
	for (const aid of AGENT_IDS) {
		await ensureBaseAgentConfigVersion(db, aid);
	}

	const [
		allEngagements,
		allStudyRuns,
		allConfigVersions,
		recentLabRuns,
		researchLogs,
		knowledgeEntries
	] = await Promise.all([
		db.query.engagements.findMany({
			with: { client: true },
			orderBy: [desc(engagements.updatedAt)],
			limit: 20
		}),
		db.query.studyRuns.findMany({
			orderBy: [desc(studyRuns.startedAt)],
			limit: 20
		}),
		db.query.agentConfigVersions.findMany({
			orderBy: [desc(agentConfigVersions.versionNumber)]
		}),
		db.query.agentLabRuns.findMany({
			orderBy: [desc(agentLabRuns.createdAt)],
			limit: 20
		}),
		db.query.researchQueryCache.findMany({
			orderBy: [desc(researchQueryCache.createdAt)],
			limit: 50
		}),
		db.query.insuranceKnowledgeLibrary.findMany({
			orderBy: [desc(insuranceKnowledgeLibrary.updatedAt)],
			limit: 50
		})
	]);

	const selectedEngagementId =
		url.searchParams.get('engagementId') || allEngagements[0]?.id || null;
	const selectedStudyRunId = url.searchParams.get('studyRunId') || null;

	const graphSnapshot = await buildAgentGraphSnapshot(db, {
		engagementId: selectedEngagementId,
		studyRunId: selectedStudyRunId
	});

	const researchMetrics = {
		totalSearches: researchLogs.filter((r) => r.toolName === 'search_web').length,
		totalWebsitesRetrieved: researchLogs.filter((r) => r.toolName === 'retrieve_web_page').length,
		totalPdfsRetrieved: researchLogs.filter((r) => r.toolName === 'retrieve_pdf').length,
		duplicateHits: researchLogs.filter((r) => r.duplicateHit).length,
		rejectedOrFailed: researchLogs.filter((r) => r.status !== 'Success').length,
		totalCostUsd: Number(researchLogs.reduce((s, r) => s + (r.costUsd || 0), 0).toFixed(4)),
		totalDurationMs: researchLogs.reduce((s, r) => s + (r.durationMs || 0), 0),
		evidenceApproved: knowledgeEntries.filter((k) => k.verificationStatus === 'Approved').length,
		evidencePending: knowledgeEntries.filter((k) => k.verificationStatus === 'Pending').length,
		evidenceArchived: knowledgeEntries.filter((k) => k.verificationStatus === 'Archived').length
	};

	return {
		user: locals.user,
		agentCatalog: AGENT_CATALOG,
		agentIds: [...AGENT_IDS],
		engagements: allEngagements,
		studyRuns: allStudyRuns,
		selectedEngagementId,
		selectedStudyRunId,
		graphSnapshot,
		configVersions: allConfigVersions,
		recentLabRuns,
		researchLogs,
		researchMetrics,
		knowledgeEntries,
		integrations: {
			hasOpenAi: Boolean(platform.env.OPENAI_API_KEY),
			hasGemini: Boolean(platform.env.GEMINI_API_KEY),
			hasSerpApi: Boolean((platform.env as any).SERPAPI_API_KEY || process.env.SERPAPI_API_KEY),
			hasFirecrawl: Boolean((platform.env as any).FIRECRAWL_API_KEY || process.env.FIRECRAWL_API_KEY)
		}
	};
};

export const actions: Actions = {
	createDraftVersion: async ({ request, locals, platform }) => {
		if (!locals.user || !isPlatformAdminRole(locals.user.role)) return fail(403, { error: 'Admin required.' });
		if (!platform?.env?.DB) return fail(503, { error: 'Database unavailable.' });
		const db = getDb(platform.env.DB);
		const fd = await request.formData();
		const agentId = fd.get('agentId')?.toString() || '';
		if (!isValidAgentId(agentId)) return fail(400, { error: 'Invalid agent ID.' });

		try {
			const created = await createDraftConfigVersion(db, {
				agentId: agentId as AgentId,
				description: fd.get('description')?.toString().trim() || AGENT_CATALOG[agentId].description,
				systemInstructions: fd.get('systemInstructions')?.toString().trim() || '',
				primaryProvider: (fd.get('primaryProvider')?.toString() as any) || 'openai',
				primaryModel: fd.get('primaryModel')?.toString().trim() || 'gpt-6.3-astra',
				reasoningEffort: (fd.get('reasoningEffort')?.toString() as any) || 'high',
				executionMode: (fd.get('executionMode')?.toString() as any) || 'cloud',
				authorizedResearchTools: (fd.get('authorizedResearchTools')?.toString() || '')
					.split(',')
					.map((s) => s.trim())
					.filter(Boolean),
				authorizedCalculationTools: (fd.get('authorizedCalculationTools')?.toString() || '')
					.split(',')
					.map((s) => s.trim())
					.filter(Boolean),
				knowledgeLibraryAccess: fd.get('knowledgeLibraryAccess')?.toString() !== 'false',
				maxIterations: Number(fd.get('maxIterations') || 8),
				maxDurationSec: Number(fd.get('maxDurationSec') || 300),
				maxTokens: Number(fd.get('maxTokens') || 16000),
				budgetUsd: Number(fd.get('budgetUsd') || 2.5),
				reviewRequirements: fd.get('reviewRequirements')?.toString().trim() || '',
				escalationRules: fd.get('escalationRules')?.toString().trim() || '',
				userId: locals.user.id
			});
			return { draftCreated: created?.versionLabel };
		} catch (err: any) {
			return fail(400, { error: err?.message || 'Unable to create draft version.' });
		}
	},

	publishVersion: async ({ request, locals, platform }) => {
		if (!locals.user || !isPlatformAdminRole(locals.user.role)) return fail(403, { error: 'Admin required.' });
		if (!platform?.env?.DB) return fail(503, { error: 'Database unavailable.' });
		const db = getDb(platform.env.DB);
		const fd = await request.formData();
		const versionId = fd.get('versionId')?.toString() || '';
		if (!versionId) return fail(400, { error: 'Missing versionId.' });
		const pub = await publishConfigVersion(db, versionId, locals.user.id);
		return { publishedVersion: pub?.versionLabel };
	},

	rollbackVersion: async ({ request, locals, platform }) => {
		if (!locals.user || !isPlatformAdminRole(locals.user.role)) return fail(403, { error: 'Admin required.' });
		if (!platform?.env?.DB) return fail(503, { error: 'Database unavailable.' });
		const db = getDb(platform.env.DB);
		const fd = await request.formData();
		const versionId = fd.get('versionId')?.toString() || '';
		if (!versionId) return fail(400, { error: 'Missing versionId.' });
		const rb = await rollbackConfigVersion(db, versionId, locals.user.id);
		return { rolledBackVersion: rb?.versionLabel };
	},

	reviewKnowledgeEntry: async ({ request, locals, platform }) => {
		if (!locals.user || !isPlatformAdminRole(locals.user.role)) return fail(403, { error: 'Admin required.' });
		if (!platform?.env?.DB) return fail(503, { error: 'Database unavailable.' });
		const db = getDb(platform.env.DB);
		const fd = await request.formData();
		const entryId = fd.get('entryId')?.toString() || '';
		const status = fd.get('status')?.toString() as 'Approved' | 'NeedsCorrection' | 'Archived' | 'Pending';
		if (!entryId || !status) return fail(400, { error: 'Missing entryId or status.' });
		await reviewKnowledgeLibraryEntry(db, entryId, status, locals.user.id);
		return { knowledgeUpdated: status };
	}
};
