import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { eq } from 'drizzle-orm';
import { getDb } from '$lib/server/db';
import { auditLogs, users } from '$lib/server/db/schema';
import { createSession, setSessionCookie } from '$lib/server/auth';
import {
	exchangeGoogleCodeForUser,
	OAUTH_REDIRECT_COOKIE,
	OAUTH_STATE_COOKIE,
	OAUTH_VERIFIER_COOKIE,
	resolveGoogleUserRole,
	sanitizeRedirectTo
} from '$lib/server/auth/google';

export const GET: RequestHandler = async ({ url, cookies, platform }) => {
	const clientId = platform?.env?.GOOGLE_CLIENT_ID;
	const clientSecret = platform?.env?.GOOGLE_CLIENT_SECRET;

	const storedState = cookies.get(OAUTH_STATE_COOKIE);
	const codeVerifier = cookies.get(OAUTH_VERIFIER_COOKIE);
	const storedRedirect = cookies.get(OAUTH_REDIRECT_COOKIE);

	// Always clear single-use OAuth cookies
	cookies.delete(OAUTH_STATE_COOKIE, { path: '/' });
	cookies.delete(OAUTH_VERIFIER_COOKIE, { path: '/' });
	cookies.delete(OAUTH_REDIRECT_COOKIE, { path: '/' });

	const oauthErr = url.searchParams.get('error');
	if (oauthErr) {
		throw redirect(303, `/login?oauthError=${encodeURIComponent(`Google sign-in cancelled (${oauthErr}).`)}`);
	}

	const code = url.searchParams.get('code');
	const state = url.searchParams.get('state');

	if (!clientId || !clientSecret || !platform?.env?.DB) {
		throw redirect(303, '/login?oauthError=Google+OAuth+or+database+not+configured.');
	}

	if (!code || !state || !storedState || state !== storedState || !codeVerifier) {
		throw redirect(303, '/login?oauthError=Invalid+or+expired+OAuth+state.+Please+try+again.');
	}

	let profile;
	try {
		profile = await exchangeGoogleCodeForUser({
			code,
			codeVerifier,
			clientId,
			clientSecret,
			redirectUri: `${url.origin}/auth/google/callback`
		});
	} catch (err: any) {
		console.error('[Google OAuth Callback Error]', err);
		throw redirect(
			303,
			`/login?oauthError=${encodeURIComponent(err?.message || 'Google sign-in failed.')}`
		);
	}

	const db = getDb(platform.env.DB);
	const now = new Date().toISOString();
	const existing = await db.select().from(users).where(eq(users.email, profile.email)).get();

	const resolvedRole = resolveGoogleUserRole(
		profile.email,
		platform.env.ADMIN_EMAILS,
		existing?.role ?? null
	);

	let userId: string;
	if (existing) {
		userId = existing.id;
		if (existing.role !== resolvedRole || (!existing.name && profile.name)) {
			await db
				.update(users)
				.set({
					role: resolvedRole,
					name: existing.name || profile.name || profile.email
				})
				.where(eq(users.id, existing.id));
		}
	} else {
		userId = crypto.randomUUID();
		await db.insert(users).values({
			id: userId,
			email: profile.email,
			name: profile.name || profile.email.split('@')[0],
			role: resolvedRole,
			// Non-PBKDF2 marker so password login can never match an OAuth-only account
			passwordHash: `oauth:google:${crypto.randomUUID()}`,
			createdAt: now
		});
	}

	const session = await createSession(db, userId);
	setSessionCookie(cookies, session.id, session.expiresAt, url.protocol === 'https:');

	await db.insert(auditLogs).values({
		id: crypto.randomUUID(),
		userId,
		action: 'GOOGLE_OAUTH_LOGIN',
		targetEntity: `User:${userId}`,
		details: JSON.stringify({ email: profile.email, role: resolvedRole }),
		timestamp: now
	});

	const defaultTarget = resolvedRole === 'Admin' || resolvedRole === 'CaptiveStackAdministrator'
		? '/workspace'
		: '/portal';
	const redirectTo = sanitizeRedirectTo(storedRedirect, defaultTarget);

	throw redirect(303, redirectTo);
};
