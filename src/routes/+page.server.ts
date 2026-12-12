import type { PageServerLoad } from './$types';
import { stripPublicSecrets } from '$lib/server/public-payload';

/**
 * Public homepage loader.
 * Never query or serialize private client, user, survey, or assessment records
 * to anonymous visitors.
 */
export const load: PageServerLoad = async ({ platform }) => {
	const isD1EdgeConnected = Boolean(platform?.env?.DB);

	return stripPublicSecrets({
		isD1EdgeConnected,
		source: isD1EdgeConnected
			? 'Cloudflare D1 (Live Edge Database)'
			: 'Local Development Mode'
	});
};
