import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { desc, eq } from 'drizzle-orm';
import { getDb } from '$lib/server/db';
import { agentConfigs, agentTasks, auditLogs } from '$lib/server/db/schema';
import { isPlatformAdminRole } from '$lib/server/auth/tenancy';
import {
	isValidAgentId,
	listAllResolvedAgentConfigs
} from '$lib/server/agents/registry';
import type { ModelProvider } from '$lib/server/ai/router';

const VALID_PROVIDERS = new Set<ModelProvider>(['openai', 'gemini', 'anthropic', 'ollama']);
const VALID_EFFORTS = new Set(['low', 'medium', 'high', '']);

export const load: PageServerLoad = async ({ locals, platform, url }) => {
	if (!locals.user) {
		throw redirect(303, `/login?redirectTo=${encodeURIComponent(url.pathname)}`);
	}
	if (!isPlatformAdminRole(locals.user.role)) {
		throw redirect(303, '/portal?error=unauthorized_admin');
	}

	const db = platform?.env?.DB ? getDb(platform.env.DB) : null;
	const agents = await listAllResolvedAgentConfigs(db, platform?.env);
	const recentTasks = db
		? await db.query.agentTasks.findMany({
				orderBy: [desc(agentTasks.createdAt)],
				limit: 25
			})
		: [];

	return {
		user: locals.user,
		agents,
		recentTasks,
		configuredProviders: {
			openai: Boolean(platform?.env?.OPENAI_API_KEY),
			gemini: Boolean(platform?.env?.GEMINI_API_KEY),
			anthropic: Boolean(platform?.env?.ANTHROPIC_API_KEY),
			ollama: Boolean(platform?.env?.OLLAMA_BASE_URL)
		}
	};
};

export const actions: Actions = {
	saveConfig: async ({ request, platform, locals }) => {
		if (!locals.user || !isPlatformAdminRole(locals.user.role)) {
			return fail(403, { error: 'Admin access required.' });
		}
		if (!platform?.env?.DB) {
			return fail(503, { error: 'Database binding unavailable.' });
		}

		const formData = await request.formData();
		const agentId = formData.get('agentId')?.toString().trim() || '';
		const provider = (formData.get('provider')?.toString().trim() || 'openai') as ModelProvider;
		const model = formData.get('model')?.toString().trim() || '';
		const reasoningEffort = formData.get('reasoningEffort')?.toString().trim() || '';
		const promptVersion = formData.get('promptVersion')?.toString().trim() || 'v1';
		const systemPromptOverride = formData.get('systemPromptOverride')?.toString().trim() || null;
		const notes = formData.get('notes')?.toString().trim() || null;
		const enabled = formData.get('enabled') === 'on' || formData.get('enabled') === 'true';

		if (!isValidAgentId(agentId)) {
			return fail(400, { error: 'Unknown agentId.' });
		}
		if (!VALID_PROVIDERS.has(provider)) {
			return fail(400, { error: 'Invalid provider.' });
		}
		if (!model) {
			return fail(400, { error: 'Model string is required (e.g. gpt-6.3-astra).' });
		}
		if (!VALID_EFFORTS.has(reasoningEffort)) {
			return fail(400, { error: 'Invalid reasoning effort.' });
		}

		const db = getDb(platform.env.DB);
		const now = new Date().toISOString();

		const existing = await db.query.agentConfigs.findFirst({
			where: eq(agentConfigs.agentId, agentId)
		});

		const values = {
			enabled,
			provider,
			model,
			reasoningEffort: reasoningEffort || null,
			systemPromptOverride,
			promptVersion,
			notes,
			updatedByUserId: locals.user.id,
			updatedAt: now
		};

		if (existing) {
			await db.update(agentConfigs).set(values).where(eq(agentConfigs.agentId, agentId));
		} else {
			await db.insert(agentConfigs).values({
				agentId,
				...values
			});
		}

		await db.insert(auditLogs).values({
			id: crypto.randomUUID(),
			userId: locals.user.id,
			action: 'AGENT_CONFIG_UPDATED',
			targetEntity: `AgentConfig:${agentId}`,
			details: JSON.stringify({ provider, model, reasoningEffort, promptVersion, enabled }),
			timestamp: now
		});

		return { savedAgentId: agentId };
	},

	resetConfig: async ({ request, platform, locals }) => {
		if (!locals.user || !isPlatformAdminRole(locals.user.role)) {
			return fail(403, { error: 'Admin access required.' });
		}
		if (!platform?.env?.DB) {
			return fail(503, { error: 'Database binding unavailable.' });
		}

		const formData = await request.formData();
		const agentId = formData.get('agentId')?.toString().trim() || '';
		if (!isValidAgentId(agentId)) {
			return fail(400, { error: 'Unknown agentId.' });
		}

		const db = getDb(platform.env.DB);
		await db.delete(agentConfigs).where(eq(agentConfigs.agentId, agentId));

		return { resetAgentId: agentId };
	}
};
