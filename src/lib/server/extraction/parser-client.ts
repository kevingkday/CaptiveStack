/**
 * Shared client for the CaptiveStack Document Parsing Service (`services/doc-parser`).
 * Used by both Insurance Program Extraction and PDF Loss-Run Normalization so every
 * PDF gets deterministic page-indexed text and exact page counts.
 */

export interface ParsedContainerDocument {
	pageCount: number;
	pages: Array<{ pageNumber: number; text: string }>;
	pagesText: string;
}

export async function parseDocumentViaContainer(options: {
	bytes: Uint8Array;
	fileName: string;
	mimeType: string;
	parserUrl?: string;
	parserToken?: string;
	maxChars?: number;
}): Promise<ParsedContainerDocument | null> {
	if (!options.parserUrl) return null;
	try {
		const formData = new FormData();
		const blobBytes = new Uint8Array(options.bytes);
		formData.append('file', new Blob([blobBytes], { type: options.mimeType }), options.fileName);

		const headers: Record<string, string> = {};
		if (options.parserToken) {
			headers['Authorization'] = `Bearer ${options.parserToken}`;
		}

		const res = await fetch(`${options.parserUrl.replace(/\/+$/, '')}/parse`, {
			method: 'POST',
			headers,
			body: formData,
			signal: AbortSignal.timeout(45_000)
		});
		if (!res.ok) return null;

		const parsed: any = await res.json();
		const rawPages = Array.isArray(parsed?.pages) ? parsed.pages : [];
		const pages = rawPages.map((p: any, idx: number) => ({
			pageNumber: Number(p?.page_number || idx + 1),
			text: String(p?.text || '')
		}));
		const maxChars = options.maxChars ?? 60_000;
		const pagesText = pages
			.map((p: { pageNumber: number; text: string }) => `[Page ${p.pageNumber}]\n${p.text}`)
			.join('\n\n')
			.slice(0, maxChars);

		return {
			pageCount: Number(parsed?.page_count || pages.length || 1),
			pages,
			pagesText
		};
	} catch (err) {
		console.warn('[Container Doc Parser Error]', err);
		return null;
	}
}
