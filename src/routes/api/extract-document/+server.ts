import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { eq } from 'drizzle-orm';
import { getDb } from '$lib/server/db';
import {
	leads,
	documentExtractions,
	documentRecords,
	feasibilityAssessments,
	funnelEvents
} from '$lib/server/db/schema';
import {
	extractPolicyAndLossRun,
	computeCaptiveLeverageMetrics,
	mapAmountToPremiumBand,
	mapLossRatioToHistory
} from '$lib/server/extraction/audit';
import { notifyLeadToKevin } from '$lib/server/notifications/lead';
import { canAccessOrganization, isPlatformAdminRole } from '$lib/server/auth/tenancy';
import { isAllowedDocumentType, isSafeBlobKey } from '$lib/server/storage/signing';

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5MB

function decodeBase64ToBytes(base64: string): Uint8Array {
	const cleaned = base64.includes(',') ? base64.split(',')[1] : base64;
	const binary = atob(cleaned);
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) {
		bytes[i] = binary.charCodeAt(i);
	}
	return bytes;
}

export const POST: RequestHandler = async ({ request, platform, cookies, locals }) => {
	const contentType = request.headers.get('content-type') || '';

	let bytes: Uint8Array | null = null;
	let fileName = 'policy-document.pdf';
	let fileType = 'application/pdf';
	let r2Key: string | null = null;
	const cookieLeadId = cookies.get('cs_lead_id') || '';
	let requestedLeadId = '';
	let leadId = cookieLeadId;
	let email = '';
	let name = '';
	let phone = '';
	let companyName = '';
	let hintIndustrySlug = '';
	let hintJurisdiction = '';

	try {
		if (contentType.includes('multipart/form-data')) {
			const formData = await request.formData();
			const file = formData.get('file');
			r2Key = formData.get('r2Key')?.toString() || null;
			requestedLeadId = formData.get('leadId')?.toString() || '';
			email = formData.get('email')?.toString().trim() || '';
			name = formData.get('name')?.toString().trim() || '';
			phone = formData.get('phone')?.toString().trim() || '';
			companyName = formData.get('companyName')?.toString().trim() || '';
			hintIndustrySlug = formData.get('industrySlug')?.toString().trim() || '';
			hintJurisdiction = formData.get('jurisdiction')?.toString().trim() || '';

			if (file && file instanceof File) {
				if (file.size > MAX_UPLOAD_BYTES) {
					return json(
						{ error: 'File exceeds the 5MB direct upload limit. Please use R2 presigned upload.' },
						{ status: 413 }
					);
				}
				fileName = file.name || fileName;
				fileType = file.type || fileType;
				bytes = new Uint8Array(await file.arrayBuffer());
			}
		} else {
			const body: any = await request.json();
			r2Key = body.r2Key || null;
			fileName = body.fileName || fileName;
			fileType = body.fileType || fileType;
			requestedLeadId = body.leadId || '';
			email = (body.email || '').trim();
			name = (body.name || '').trim();
			phone = (body.phone || '').trim();
			companyName = (body.companyName || '').trim();
			hintIndustrySlug = (body.industrySlug || '').trim();
			hintJurisdiction = (body.jurisdiction || '').trim();

			if (body.fileBase64) {
				bytes = decodeBase64ToBytes(body.fileBase64);
				if (bytes.byteLength > MAX_UPLOAD_BYTES) {
					return json({ error: 'Decoded file exceeds 5MB limit.' }, { status: 413 });
				}
			}
		}
	} catch (err: any) {
		return json({ error: err?.message || 'Invalid upload payload' }, { status: 400 });
	}

	// Only platform admins may override leadId from request body; public callers are bound to HttpOnly cookie
	if (requestedLeadId && isPlatformAdminRole(locals.user?.role)) {
		leadId = requestedLeadId;
	}

	// Fetch from R2 if r2Key provided and bytes not already loaded:
	// Strictly require authenticated session + tenant authorization to prevent arbitrary R2 object reads.
	if (!bytes && r2Key) {
		if (!locals.user) {
			return json({ error: 'Authentication is required to extract documents from R2 storage.' }, { status: 401 });
		}
		if (!isSafeBlobKey(r2Key)) {
			return json({ error: 'Invalid storage key.' }, { status: 400 });
		}

		if (platform?.env?.DB) {
			const db = getDb(platform.env.DB);
			const docRecord = await db.query.documentRecords.findFirst({
				where: eq(documentRecords.blobKey, r2Key)
			});
			if (!docRecord) {
				return json({ error: 'Document record not found.' }, { status: 404 });
			}
			if (!canAccessOrganization(locals.user, docRecord.organizationId)) {
				return json({ error: 'Forbidden: you do not have access to this document.' }, { status: 403 });
			}
		} else if (!isPlatformAdminRole(locals.user.role)) {
			return json({ error: 'Forbidden: R2 extraction requires verified document ownership.' }, { status: 403 });
		}

		if (platform?.env?.DOCUMENTS_BUCKET) {
			try {
				const obj = await platform.env.DOCUMENTS_BUCKET.get(r2Key);
				if (!obj) {
					return json({ error: 'Document not found in R2 storage' }, { status: 404 });
				}
				bytes = new Uint8Array(await obj.arrayBuffer());
				fileType = obj.httpMetadata?.contentType || fileType;
				if (!fileName || fileName === 'policy-document.pdf') {
					fileName = r2Key.split('/').pop() || fileName;
				}
			} catch (err: any) {
				console.error('[R2 Fetch Error]', err);
				return json({ error: 'Failed to retrieve document from R2' }, { status: 500 });
			}
		} else {
			return json({ error: 'Document storage bucket (DOCUMENTS_BUCKET) is not configured.' }, { status: 503 });
		}
	}

	if (!bytes || bytes.byteLength === 0) {
		return json(
			{ error: 'Please provide a PDF, CSV, or Excel policy/loss-run document.' },
			{ status: 400 }
		);
	}

	if (!isAllowedDocumentType(fileName, fileType)) {
		return json(
			{ error: 'Unsupported document format. Allowed: PDF, CSV, XLS, XLSX, DOCX, TXT.' },
			{ status: 415 }
		);
	}

	if (!leadId) {
		leadId = crypto.randomUUID();
	}

	cookies.set('cs_lead_id', leadId, {
		path: '/',
		httpOnly: true,
		secure: true,
		sameSite: 'lax',
		maxAge: 60 * 60 * 24 * 30
	});

	const sessionId = cookies.get('cs_session_id') || crypto.randomUUID();
	cookies.set('cs_session_id', sessionId, {
		path: '/',
		httpOnly: true,
		secure: true,
		sameSite: 'lax',
		maxAge: 60 * 60 * 24 * 30
	});

	const openAiApiKey = platform?.env?.OPENAI_API_KEY;

	let extracted;
	let usedAi = false;
	try {
		const res = await extractPolicyAndLossRun({
			bytes,
			fileName,
			mimeType: fileType,
			openAiApiKey,
			hints: {
				industrySlug: hintIndustrySlug || undefined,
				jurisdiction: hintJurisdiction || undefined,
				companyName: companyName || undefined
			}
		});
		extracted = res.extracted;
		usedAi = res.usedAi;
	} catch (err: any) {
		console.error('[Document Extraction Error]', err);
		return json({ error: err?.message || 'Document extraction failed' }, { status: 502 });
	}

	const metrics = computeCaptiveLeverageMetrics(extracted);
	const extractionId = crypto.randomUUID();
	const timestamp = new Date().toISOString();
	const rawJsonStr = JSON.stringify(extracted);

	let cohortMemberCount = 1;
	const targetMembers = 12;

	if (platform?.env?.DB) {
		const db = getDb(platform.env.DB);
		try {
			const existingLead = await db.query.leads.findFirst({
				where: eq(leads.id, leadId)
			});

			const resolvedCompany = companyName || extracted.namedInsured || existingLead?.companyName || '';
			const resolvedName = name || existingLead?.name || resolvedCompany || 'Policy Audit Applicant';
			const resolvedEmail = email || existingLead?.email || '';
			const resolvedPremiumBand = mapAmountToPremiumBand(extracted.annualPremium);
			const resolvedLossHistory = mapLossRatioToHistory(metrics.calculatedLossRatio);

			const leadUpdateFields = {
				leadType: 'business',
				name: resolvedName,
				email: resolvedEmail,
				phone: phone || existingLead?.phone || null,
				companyName: resolvedCompany || null,
				lineOfCoverage: extracted.coverageLines.join(', '),
				annualPremiumSize: resolvedPremiumBand,
				industry: extracted.industrySlug,
				industrySlug: extracted.industrySlug,
				jurisdiction: extracted.jurisdiction,
				region: extracted.jurisdiction,
				lossHistory: resolvedLossHistory,
				renewalDate: extracted.policyExpirationDate,
				daysToRenewal: metrics.daysToRenewal,
				currentCarrier: extracted.currentCarrier,
				extractedAnnualPremium: extracted.annualPremium,
				fiveYearIncurredLosses: extracted.fiveYearTotalIncurred,
				fiveYearClaimCount: extracted.fiveYearClaimsCount,
				calculatedLossRatio: metrics.calculatedLossRatio,
				extractionConfidence: extracted.extractionConfidence,
				extractionRawJson: rawJsonStr,
				cohortKey: metrics.cohortKey,
				brokerageOpportunity: metrics.brokerageOpportunity,
				secondOpinionRequested:
					metrics.brokerageOpportunity || existingLead?.secondOpinionRequested || false,
				score: metrics.readinessScore.score,
				stage: metrics.brokerageOpportunity ? 'SecondOpinionRequested' : 'ScoreGenerated',
				updatedAt: timestamp
			};

			if (existingLead) {
				await db.update(leads).set(leadUpdateFields).where(eq(leads.id, leadId));
			} else {
				await db.insert(leads).values({
					id: leadId,
					...leadUpdateFields,
					associationName: 'None / Seeking Cohort',
					memberCount: 0,
					size: extracted.annualPremium >= 1000000 ? 65 : 35,
					notes: `AI Policy & Loss-Run Audit (${fileName}). ${extracted.extractionNotes}`,
					status: 'New',
					createdAt: timestamp
				});
			}

			await db.insert(documentExtractions).values({
				id: extractionId,
				leadId,
				r2Key,
				fileName,
				fileType,
				namedInsured: extracted.namedInsured,
				industrySlug: extracted.industrySlug,
				jurisdiction: extracted.jurisdiction,
				currentCarrier: extracted.currentCarrier,
				policyExpirationDate: extracted.policyExpirationDate,
				daysToRenewal: metrics.daysToRenewal,
				coverageLines: JSON.stringify(extracted.coverageLines),
				annualPremium: extracted.annualPremium,
				fiveYearClaimCount: extracted.fiveYearClaimsCount,
				fiveYearIncurredLosses: extracted.fiveYearTotalIncurred,
				largestSingleClaim: extracted.largestSingleClaim,
				calculatedLossRatio: metrics.calculatedLossRatio,
				extractionConfidence: extracted.extractionConfidence,
				extractionNotes: extracted.extractionNotes,
				extractionRawJson: rawJsonStr,
				cohortKey: metrics.cohortKey,
				brokerageOpportunity: metrics.brokerageOpportunity,
				createdAt: timestamp
			});

			if (resolvedEmail) {
				await db.insert(feasibilityAssessments).values({
					id: crypto.randomUUID(),
					email: resolvedEmail,
					organizationType: extracted.industrySlug,
					primaryConcern: metrics.brokerageOpportunity
						? 'Urgent Renewal & Captive Leverage Audit'
						: 'Group Captive Cohort Audit',
					annualPremium: extracted.annualPremium,
					fiveYearLosses: extracted.fiveYearTotalIncurred,
					lossRatio: metrics.calculatedLossRatio,
					fitScore: metrics.readinessScore.score,
					status: 'Submitted',
					createdAt: timestamp
				});
			}

			await db.insert(funnelEvents).values({
				id: crypto.randomUUID(),
				leadId,
				sessionId,
				eventName: 'document_extracted',
				stepNumber: 9,
				metadata: JSON.stringify({
					fileName,
					cohortKey: metrics.cohortKey,
					brokerageOpportunity: metrics.brokerageOpportunity,
					lossRatio: metrics.calculatedLossRatio,
					usedAi
				}),
				createdAt: timestamp
			});

			const cohortPeers = await db.query.leads.findMany({
				where: eq(leads.cohortKey, metrics.cohortKey),
				columns: { id: true }
			});
			cohortMemberCount = Math.max(1, cohortPeers.length);
		} catch (dbErr) {
			console.error('[D1 Extraction Persistence Error]', dbErr);
		}
	}

	try {
		await notifyLeadToKevin(
			{
				id: leadId,
				name: name || extracted.namedInsured,
				associationName: `${metrics.cohortLabel} Cohort`,
				memberCount: cohortMemberCount,
				lineOfCoverage: extracted.coverageLines.join(', '),
				annualPremiumSize: `$${Math.round(extracted.annualPremium).toLocaleString()}`,
				email: email || 'pending-audit@captivestack.com',
				phone: phone || undefined,
				notes: `[AI Document Audit: ${fileName}] Carrier: ${extracted.currentCarrier} | Exp: ${extracted.policyExpirationDate} (${metrics.daysToRenewal ?? '?'}d) | Loss Ratio: ${metrics.calculatedLossRatioPercent}% | Brokerage Opp: ${metrics.brokerageOpportunity ? 'YES (<=90d)' : 'No'}`
			},
			platform?.env
		);
	} catch (notifyErr) {
		console.error('[Extraction Notification Error]', notifyErr);
	}

	return json({
		success: true,
		leadId,
		extractionId,
		usedAi,
		extracted,
		metrics,
		cohortStatus: {
			cohortKey: metrics.cohortKey,
			cohortLabel: metrics.cohortLabel,
			memberCount: cohortMemberCount,
			targetMembers,
			message: `You are #${cohortMemberCount} of ${targetMembers} needed to launch the ${metrics.cohortLabel} Captive Cohort`
		}
	});
};
