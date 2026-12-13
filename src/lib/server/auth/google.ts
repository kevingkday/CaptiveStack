import type { UserRole } from '$lib/server/db/schema';

export const OAUTH_STATE_COOKIE = 'cs_google_oauth_state';
export const OAUTH_VERIFIER_COOKIE = 'cs_google_oauth_verifier';
export const OAUTH_REDIRECT_COOKIE = 'cs_google_oauth_redirect';

const DEFAULT_ADMIN_EMAILS = ['kevin@oceanfallsinsurance.com'];

function toBase64Url(bytes: Uint8Array): string {
	let binary = '';
	for (let i = 0; i < bytes.length; i++) {
		binary += String.fromCharCode(bytes[i]);
	}
	return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function generateOAuthState(): string {
	const bytes = new Uint8Array(24);
	crypto.getRandomValues(bytes);
	return toBase64Url(bytes);
}

export function generateCodeVerifier(): string {
	const bytes = new Uint8Array(32);
	crypto.getRandomValues(bytes);
	return toBase64Url(bytes);
}

export async function computeCodeChallenge(verifier: string): Promise<string> {
	const data = new TextEncoder().encode(verifier);
	const digest = await crypto.subtle.digest('SHA-256', data);
	return toBase64Url(new Uint8Array(digest));
}

export function sanitizeRedirectTo(raw?: string | null, fallback = '/workspace'): string {
	if (!raw) return fallback;
	const trimmed = raw.trim();
	if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) {
		return fallback;
	}
	return trimmed;
}

export function buildGoogleAuthorizeUrl(options: {
	clientId: string;
	redirectUri: string;
	state: string;
	codeChallenge: string;
}): string {
	const params = new URLSearchParams({
		client_id: options.clientId,
		redirect_uri: options.redirectUri,
		response_type: 'code',
		scope: 'openid email profile',
		state: options.state,
		code_challenge: options.codeChallenge,
		code_challenge_method: 'S256',
		prompt: 'select_account'
	});
	return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export function resolveGoogleUserRole(
	email: string,
	adminEmailsEnv?: string | null,
	existingRole?: UserRole | null
): UserRole {
	const normalized = email.trim().toLowerCase();
	const configuredAdmins = (adminEmailsEnv || '')
		.split(',')
		.map((e) => e.trim().toLowerCase())
		.filter(Boolean);

	const adminSet = new Set([...DEFAULT_ADMIN_EMAILS, ...configuredAdmins]);
	if (adminSet.has(normalized)) {
		return 'Admin';
	}
	if (existingRole) {
		return existingRole;
	}
	return 'AssociationMember';
}

export interface GoogleUserInfo {
	sub: string;
	email: string;
	email_verified: boolean;
	name?: string;
}

export async function exchangeGoogleCodeForUser(options: {
	code: string;
	codeVerifier: string;
	clientId: string;
	clientSecret: string;
	redirectUri: string;
}): Promise<GoogleUserInfo> {
	const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
		method: 'POST',
		headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
		body: new URLSearchParams({
			code: options.code,
			client_id: options.clientId,
			client_secret: options.clientSecret,
			redirect_uri: options.redirectUri,
			grant_type: 'authorization_code',
			code_verifier: options.codeVerifier
		})
	});

	if (!tokenRes.ok) {
		const errText = await tokenRes.text().catch(() => '');
		throw new Error(`Google token exchange failed (${tokenRes.status}): ${errText.slice(0, 200)}`);
	}

	const tokenData: any = await tokenRes.json();
	const accessToken = tokenData?.access_token;
	if (!accessToken) {
		throw new Error('Google did not return an access_token.');
	}

	const userRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
		headers: { Authorization: `Bearer ${accessToken}` }
	});

	if (!userRes.ok) {
		const errText = await userRes.text().catch(() => '');
		throw new Error(`Google userinfo fetch failed (${userRes.status}): ${errText.slice(0, 200)}`);
	}

	const profile: any = await userRes.json();
	if (!profile?.email || !profile?.email_verified) {
		throw new Error('Google account must have a verified email address.');
	}

	return {
		sub: String(profile.sub || ''),
		email: String(profile.email).trim().toLowerCase(),
		email_verified: Boolean(profile.email_verified),
		name: profile.name ? String(profile.name).trim() : undefined
	};
}
