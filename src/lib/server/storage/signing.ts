const ALLOWED_EXTENSIONS = new Set(['.pdf', '.csv', '.xlsx', '.xls', '.txt', '.docx']);

const ALLOWED_MIME_PREFIXES = [
	'application/pdf',
	'text/csv',
	'text/plain',
	'application/vnd.ms-excel',
	'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
	'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
	'application/octet-stream'
];

export const MAX_DOCUMENT_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB
export const UPLOAD_URL_TTL_SECONDS = 15 * 60; // 15 minutes

export function isAllowedDocumentType(fileName: string, mimeType?: string | null): boolean {
	const lowerName = fileName.trim().toLowerCase();
	const dotIndex = lowerName.lastIndexOf('.');
	if (dotIndex === -1) return false;
	const ext = lowerName.slice(dotIndex);
	if (!ALLOWED_EXTENSIONS.has(ext)) return false;

	if (!mimeType) return true;
	const normalizedMime = mimeType.toLowerCase().split(';')[0].trim();
	return ALLOWED_MIME_PREFIXES.some((allowed) => normalizedMime === allowed);
}

export function isSafeBlobKey(blobKey: string): boolean {
	if (!blobKey || blobKey.length > 512) return false;
	if (blobKey.startsWith('/') || blobKey.includes('..') || blobKey.includes('\\')) return false;
	return /^[a-zA-Z0-9/_\-.]+$/.test(blobKey);
}

function toHex(buffer: ArrayBuffer): string {
	return Array.from(new Uint8Array(buffer))
		.map((b) => b.toString(16).padStart(2, '0'))
		.join('');
}

function constantTimeEqual(a: string, b: string): boolean {
	if (a.length !== b.length) return false;
	let diff = 0;
	for (let i = 0; i < a.length; i++) {
		diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
	}
	return diff === 0;
}

async function computeHmacHex(payload: string, secret: string): Promise<string> {
	const enc = new TextEncoder();
	const key = await crypto.subtle.importKey(
		'raw',
		enc.encode(secret),
		{ name: 'HMAC', hash: 'SHA-256' },
		false,
		['sign']
	);
	const sig = await crypto.subtle.sign('HMAC', key, enc.encode(payload));
	return toHex(sig);
}

export interface SignedUploadPayload {
	key: string;
	docId: string;
	contentType: string;
	exp: number;
}

function serializeUploadPayload(p: SignedUploadPayload): string {
	return `${p.key}|${p.docId}|${p.contentType}|${p.exp}`;
}

export async function signUploadPayload(
	payload: SignedUploadPayload,
	secret: string
): Promise<string> {
	return computeHmacHex(serializeUploadPayload(payload), secret);
}

export async function verifyUploadPayload(
	payload: SignedUploadPayload,
	signature: string,
	secret: string,
	nowMs: number = Date.now()
): Promise<boolean> {
	if (!signature || !secret) return false;
	if (!Number.isFinite(payload.exp) || payload.exp * 1000 < nowMs) return false;
	if (!isSafeBlobKey(payload.key)) return false;
	const expected = await signUploadPayload(payload, secret);
	return constantTimeEqual(expected, signature);
}
