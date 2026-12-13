import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	buildGoogleAuthorizeUrl,
	computeCodeChallenge,
	generateCodeVerifier,
	generateOAuthState,
	OAUTH_REDIRECT_COOKIE,
	OAUTH_STATE_COOKIE,
	OAUTH_VERIFIER_COOKIE,
	sanitizeRedirectTo
} from '$lib/server/auth/google';

export const GET: RequestHandler = async ({ url, cookies, platform }) => {
	const clientId = platform?.env?.GOOGLE_CLIENT_ID;
	const clientSecret = platform?.env?.GOOGLE_CLIENT_SECRET;

	if (!clientId || !clientSecret) {
		throw redirect(303, '/login?oauthError=Google+sign-in+is+not+configured+yet.');
	}

	const state = generateOAuthState();
	const codeVerifier = generateCodeVerifier();
	const codeChallenge = await computeCodeChallenge(codeVerifier);
	const redirectTo = sanitizeRedirectTo(url.searchParams.get('redirectTo'), '/workspace');
	const isSecure = url.protocol === 'https:';

	const cookieOpts = {
		path: '/',
		httpOnly: true,
		secure: isSecure,
		sameSite: 'lax' as const,
		maxAge: 60 * 10 // 10 minutes
	};

	cookies.set(OAUTH_STATE_COOKIE, state, cookieOpts);
	cookies.set(OAUTH_VERIFIER_COOKIE, codeVerifier, cookieOpts);
	cookies.set(OAUTH_REDIRECT_COOKIE, redirectTo, cookieOpts);

	const redirectUri = `${url.origin}/auth/google/callback`;
	const authUrl = buildGoogleAuthorizeUrl({
		clientId,
		redirectUri,
		state,
		codeChallenge
	});

	throw redirect(302, authUrl);
};
