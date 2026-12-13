import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
	buildGoogleAuthorizeUrl,
	computeCodeChallenge,
	generateCodeVerifier,
	generateOAuthState,
	resolveGoogleUserRole,
	sanitizeRedirectTo
} from './google';

describe('Google OAuth 2.0 + PKCE helpers', () => {
	it('generates URL-safe state, PKCE verifier, and S256 challenge', async () => {
		const state = generateOAuthState();
		const verifier = generateCodeVerifier();
		const challenge = await computeCodeChallenge(verifier);

		assert.ok(state.length >= 20);
		assert.ok(verifier.length >= 40);
		assert.ok(challenge.length >= 40);
		assert.notEqual(challenge, verifier);
		assert.equal(/^[A-Za-z0-9_-]+$/.test(challenge), true);
	});

	it('builds Google authorization URL with PKCE S256 and minimal identity scopes', async () => {
		const url = buildGoogleAuthorizeUrl({
			clientId: 'client-123.apps.googleusercontent.com',
			redirectUri: 'https://www.captivestack.com/auth/google/callback',
			state: 'state-abc',
			codeChallenge: 'challenge-xyz'
		});
		const parsed = new URL(url);
		assert.equal(parsed.origin, 'https://accounts.google.com');
		assert.equal(parsed.searchParams.get('client_id'), 'client-123.apps.googleusercontent.com');
		assert.equal(parsed.searchParams.get('scope'), 'openid email profile');
		assert.equal(parsed.searchParams.get('code_challenge_method'), 'S256');
	});

	it('blocks open redirects in sanitizeRedirectTo', () => {
		assert.equal(sanitizeRedirectTo('/workspace'), '/workspace');
		assert.equal(sanitizeRedirectTo('/admin/agents'), '/admin/agents');
		assert.equal(sanitizeRedirectTo('https://evil.example/phish'), '/workspace');
		assert.equal(sanitizeRedirectTo('//evil.example/phish'), '/workspace');
		assert.equal(sanitizeRedirectTo(null), '/workspace');
	});

	it('grants Admin role to kevin@oceanfallsinsurance.com and least-privilege default otherwise', () => {
		assert.equal(resolveGoogleUserRole('kevin@oceanfallsinsurance.com'), 'Admin');
		assert.equal(resolveGoogleUserRole('KEVIN@OCEANFALLSINSURANCE.COM'), 'Admin');
		assert.equal(resolveGoogleUserRole('other@company.com'), 'AssociationMember');
		assert.equal(resolveGoogleUserRole('other@company.com', 'other@company.com'), 'Admin');
		assert.equal(resolveGoogleUserRole('reviewer@actuary.com', null, 'AdviserReviewer'), 'AdviserReviewer');
	});
});
