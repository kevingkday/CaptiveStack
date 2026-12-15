/**
 * Security Verification Guards (Phase 2):
 * 1. Sliding-window rate limiter for sensitive API & orchestration endpoints.
 * 2. Confidential external research query sanitizer (prevents accidental leakage of
 *    client names, policy numbers, FEINs, emails, claim numbers, or addresses to search APIs).
 * 3. Credentialed Actuary approval verifier (distinguishes verified human actuary sign-off
 *    from AI methodology review or unverified users).
 */

export interface RateLimitResult {
	allowed: boolean;
	remaining: number;
	retryAfterSeconds: number;
}

const rateBuckets = new Map<string, number[]>();

export function checkRateLimit(
	key: string,
	maxRequests: number,
	windowMs: number,
	nowMs = Date.now()
): RateLimitResult {
	const cutoff = nowMs - windowMs;
	const existing = (rateBuckets.get(key) || []).filter((ts) => ts > cutoff);
	if (existing.length >= maxRequests) {
		const oldest = existing[0];
		const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000));
		rateBuckets.set(key, existing);
		return { allowed: false, remaining: 0, retryAfterSeconds };
	}
	existing.push(nowMs);
	rateBuckets.set(key, existing);
	return {
		allowed: true,
		remaining: Math.max(0, maxRequests - existing.length),
		retryAfterSeconds: 0
	};
}

export function resetRateLimitsForTests(): void {
	rateBuckets.clear();
}

export interface ConfidentialContext {
	clientNames?: string[];
	policyNumbers?: string[];
	claimNumbers?: string[];
	emails?: string[];
	taxIds?: string[];
}

export interface SanitizedQueryResult {
	sanitizedQuery: string;
	redactedItems: string[];
	hadConfidentialLeakAttempt: boolean;
}

/**
 * Strips any confidential client identifiers, emails, policy numbers, claim IDs,
 * FEIN/SIN/EIN numbers, or phone numbers before transmitting a query to an external
 * search provider (e.g. SERPAPI, Firecrawl, web search).
 */
export function sanitizeExternalResearchQuery(
	rawQuery: string,
	context: ConfidentialContext = {}
): SanitizedQueryResult {
	let q = rawQuery.trim();
	const redactedItems: string[] = [];

	// 1. Strip known client names, policy numbers, claim numbers, emails, tax IDs
	const explicitTokens = [
		...(context.clientNames || []),
		...(context.policyNumbers || []),
		...(context.claimNumbers || []),
		...(context.emails || []),
		...(context.taxIds || [])
	]
		.map((s) => s.trim())
		.filter((s) => s.length >= 3);

	for (const token of explicitTokens) {
		const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
		const re = new RegExp(escaped, 'gi');
		if (re.test(q)) {
			q = q.replace(re, '').trim();
			redactedItems.push(`explicit_identifier:${token.slice(0, 4)}***`);
		}
	}

	// 2. Strip generic PII / policy / FEIN patterns
	const patternRules: Array<{ name: string; regex: RegExp }> = [
		{ name: 'email', regex: /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi },
		{ name: 'fein_or_ssn', regex: /\b\d{2}-\d{7}\b|\b\d{3}-\d{2}-\d{4}\b/g },
		{ name: 'phone', regex: /\b(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}\b/g },
		{ name: 'policy_or_claim_code', regex: /\b(?:POL|CLM|CGL|AUTO|EQP|PRP|XSL|CYB|DNO)-[A-Z0-9-]{4,}\b/gi }
	];

	for (const rule of patternRules) {
		if (rule.regex.test(q)) {
			q = q.replace(rule.regex, '').trim();
			redactedItems.push(`pattern:${rule.name}`);
		}
	}

	// Collapse whitespace
	q = q.replace(/\s{2,}/g, ' ').trim();

	return {
		sanitizedQuery: q,
		redactedItems,
		hadConfidentialLeakAttempt: redactedItems.length > 0
	};
}

export const RECOGNIZED_ACTUARIAL_CREDENTIALS = new Set([
	'FCAS',
	'ACAS',
	'FCIA',
	'ACIA',
	'FIA',
	'FSA',
	'ASA',
	'MAAA'
]);

/**
 * Verifies whether a user is authorized to issue formal professional actuarial approval.
 * AI agents, unverified reviewers, and non-actuaries can NEVER satisfy this check.
 */
export function canIssueFormalActuarialApproval(user: {
	role?: string | null;
	professionalCredentials?: string | null;
	credentialVerified?: boolean | null;
}): { allowed: boolean; reason?: string } {
	if (!user.role || !['AdviserReviewer', 'Admin', 'CaptiveStackAdministrator'].includes(user.role)) {
		return { allowed: false, reason: 'User role is not authorized for professional actuarial approval.' };
	}
	if (!user.credentialVerified) {
		return {
			allowed: false,
			reason: 'Actuarial credentials have not been verified. Only a verified credentialed actuary may issue formal actuarial approval.'
		};
	}
	const creds = (user.professionalCredentials || '')
		.toUpperCase()
		.split(/[\s,;/]+/)
		.filter(Boolean);
	const hasActuarialDesignation = creds.some((c) => RECOGNIZED_ACTUARIAL_CREDENTIALS.has(c));
	if (!hasActuarialDesignation) {
		return {
			allowed: false,
			reason: `Recognized actuarial designation (${Array.from(RECOGNIZED_ACTUARIAL_CREDENTIALS).join(', ')}) is required for formal actuarial approval.`
		};
	}
	return { allowed: true };
}
