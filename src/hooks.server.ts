import type { Handle } from '@sveltejs/kit';
import { redirect } from '@sveltejs/kit';
import { getDb } from '$lib/server/db';
import { validateSession, SESSION_COOKIE_NAME, deleteSessionCookie, toSessionUser } from '$lib/server/auth';
import { isRouteAllowed } from '$lib/server/auth/rbac';
import { isDemoMode } from '$lib/server/auth/demo';
import { seedData } from '$lib/server/db/seed-data';

export const handle: Handle = async ({ event, resolve }) => {
	// Canonical host & trailing-slash normalization (prevents apex vs www duplicates)
	const { hostname, pathname: reqPath, search } = event.url;
	const normalizedPath = reqPath.length > 1 ? reqPath.replace(/\/+$/, '') : reqPath;
	if (hostname === 'captivestack.com') {
		throw redirect(301, `https://www.captivestack.com${normalizedPath}${search}`);
	}
	if (hostname === 'www.captivestack.com' && reqPath !== normalizedPath) {
		throw redirect(301, `https://www.captivestack.com${normalizedPath}${search}`);
	}

	const sessionId = event.cookies.get(SESSION_COOKIE_NAME);

	event.locals.user = null;
	event.locals.session = null;

	if (sessionId) {
		if (event.platform?.env?.DB) {
			try {
				const db = getDb(event.platform.env.DB);
				const auth = await validateSession(db, sessionId);
				if (auth) {
					event.locals.user = toSessionUser(auth.user);
					event.locals.session = auth.session;
				} else {
					deleteSessionCookie(event.cookies);
				}
			} catch (err) {
				console.error('[Auth Hook Error]', err);
			}
		} else if (isDemoMode(event.platform?.env)) {
			// Seeded persona cookies exist only for an explicit DEMO_MODE session.
			const matchedUser = seedData.users.find(
				(u) => sessionId === `demo_${u.id}` || sessionId === u.id
			);
			if (matchedUser) {
				event.locals.user = toSessionUser({
					...matchedUser,
					organizationId: null,
					professionalCredentials: null,
					credentialVerified: false,
					createdAt: matchedUser.createdAt
				});
				event.locals.session = {
					id: sessionId,
					userId: matchedUser.id,
					expiresAt: new Date(Date.now() + 1000 * 60 * 60 * 24),
					createdAt: new Date().toISOString()
				};
			}
		} else if (sessionId.startsWith('demo_')) {
			deleteSessionCookie(event.cookies);
		}
	}

	// RBAC Route Protection Guards
	const pathname = event.url.pathname;
	const protectedPrefixes = ['/portal', '/admin', '/association', '/review', '/workspace'];
	const isProtected = protectedPrefixes.some((p) => pathname.startsWith(p));

	if (isProtected) {
		// Allow token-bearer access to the association campaign dashboard
		if (pathname.startsWith('/association/dashboard') && event.url.searchParams.get('token')) {
			return resolve(event);
		}

		if (!event.locals.user) {
			throw redirect(303, `/login?redirectTo=${encodeURIComponent(pathname)}`);
		}

		if (!isRouteAllowed(event.locals.user.role, pathname)) {
			throw redirect(303, `/portal?error=unauthorized_role&required=${encodeURIComponent(pathname)}`);
		}
	}

	return resolve(event);
};
