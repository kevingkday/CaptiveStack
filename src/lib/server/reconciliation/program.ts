/**
 * Engagement-Level Program Reconciliation Engine.
 *
 * Separates raw document-level findings (`extracted_program_findings`) from
 * authoritative canonical records (`insurance_policies`, `policy_coverages`,
 * `policy_endorsements`, `reconciliation_conflicts`, `historical_premiums`,
 * `historical_exposures`, and deduplicated `missing_info_requests`).
 *
 * Reprocessing any document is 100% idempotent.
 */

import { and, eq } from 'drizzle-orm';
import type { Database } from '$lib/server/db';
import {
	engagementDocuments,
	extractedProgramFindings,
	historicalExposures,
	historicalPremiums,
	insurancePolicies,
	lossRuns,
	missingInfoRequests,
	policyCoverages,
	policyEndorsements,
	policyProvisions,
	reconciliationConflicts
} from '$lib/server/db/schema';
import type {
	ExtractedEndorsementItem,
	ExtractedHistoricalExposureItem,
	ExtractedHistoricalPremiumItem,
	ExtractedMissingInfoItem,
	ExtractedPolicyProgramItem,
	InsuranceProgramExtractionResult
} from '$lib/server/extraction/program';
import { normalizeLineOfBusiness } from '$lib/server/analytics/claims';

export interface ReconciliationSummary {
	canonicalPolicyCount: number;
	totalCurrentAnnualPremium: number;
	packageDoubleCountPrevented: number;
	endorsementsCount: number;
	endorsementsAppliedCount: number;
	conflictsCount: number;
	openHighSeverityConflicts: number;
	historicalPremiumsCount: number;
	missingHistoricalPremiumsCount: number;
	historicalExposuresCount: number;
	missingHistoricalExposuresCount: number;
	deduplicatedMissingInfoCount: number;
	suppressedRedundantMissingInfoCount: number;
}

function normKey(s?: string | null): string {
	return (s || '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, ' ')
		.trim();
}

function canonicalLobName(raw?: string | null): string {
	const norm = normalizeLineOfBusiness(raw);
	return norm.recognized ? norm.canonical : (raw || 'Commercial Lines').trim();
}

/**
 * Builds a deterministic policy identity key that distinguishes renewal periods
 * (never merging distinct policy periods even if policy numbers match).
 */
export function buildCanonicalPolicyKey(pol: {
	lineOfBusiness: string;
	policyNumber?: string | null;
	carrierName?: string | null;
	policyPeriodStart?: string | null;
	policyPeriodEnd?: string | null;
}): string {
	const lob = normKey(canonicalLobName(pol.lineOfBusiness));
	const periodStart = (pol.policyPeriodStart || '').trim().slice(0, 10) || 'current';
	const periodEnd = (pol.policyPeriodEnd || '').trim().slice(0, 10) || 'current';
	const polNum = normKey(pol.policyNumber);
	const carrier = normKey(pol.carrierName);
	// Package policies (e.g. Equipment + Property) share policyNumber, so lob is ALWAYS part of identity
	const identifier = polNum || carrier || 'unspecified';
	return `${lob}|${periodStart}|${periodEnd}|${identifier}`;
}

/**
 * Stores raw document-level findings idempotently (replaces any prior findings for the same document).
 */
export async function persistDocumentFindingsIdempotently(options: {
	db: Database;
	engagementId: string;
	sourceDocumentId: string;
	documentCategory: string;
	provider: string;
	model: string;
	pageCount: number | null;
	analysis: InsuranceProgramExtractionResult;
}): Promise<void> {
	const now = new Date().toISOString();
	await options.db
		.delete(extractedProgramFindings)
		.where(
			and(
				eq(extractedProgramFindings.engagementId, options.engagementId),
				eq(extractedProgramFindings.sourceDocumentId, options.sourceDocumentId)
			)
		);

	await options.db.insert(extractedProgramFindings).values({
		id: crypto.randomUUID(),
		engagementId: options.engagementId,
		sourceDocumentId: options.sourceDocumentId,
		documentCategory: options.documentCategory,
		provider: options.provider,
		model: options.model,
		pageCount: options.pageCount,
		findingsJson: JSON.stringify(options.analysis),
		createdAt: now,
		updatedAt: now
	});
}

function isRedundantGenericMissingInfo(
	item: ExtractedMissingInfoItem,
	uploadedCategories: Set<string>,
	hasNormalizedLossRuns: boolean
): boolean {
	const q = `${item.category} ${item.question}`.toLowerCase();
	// Never suppress specific year/field/page/retroactive-date gap questions
	const isSpecificGap =
		/\b(2019|2020|2021|2022|2023|2024|2025)\b/.test(q) ||
		/\b(page\s*\d|retroactive|missing|blank|omit|conflict|discrepanc|vehicle|payroll|sublimit|surety|collateral|loc)\b/.test(
			q
		);
	if (isSpecificGap) return false;

	if (uploadedCategories.has('policy') && /\b(current insurance polic|specific insurance polic)\b/.test(q)) {
		return true;
	}
	if (
		(uploadedCategories.has('loss_run') || hasNormalizedLossRuns) &&
		/\b(loss run|5[- ]year loss|claims history)\b/.test(q)
	) {
		return true;
	}
	if (uploadedCategories.has('exposure_schedule') && /\b(exposure schedule)\b/.test(q)) {
		return true;
	}
	if (uploadedCategories.has('financial_statement') && /\b(financial statement)\b/.test(q)) {
		return true;
	}
	return false;
}

/**
 * Rebuilds all authoritative canonical program records, endorsements, conflicts,
 * historical premiums, historical exposures, and deduplicated missing-info items
 * from the engagement's stored `extracted_program_findings`.
 */
export async function reconcileEngagementProgram(
	db: Database,
	engagementId: string
): Promise<ReconciliationSummary> {
	const now = new Date().toISOString();

	const [findingsRows, docsRows, lossRunRows, existingMissingRows] = await Promise.all([
		db.query.extractedProgramFindings.findMany({
			where: eq(extractedProgramFindings.engagementId, engagementId)
		}),
		db.query.engagementDocuments.findMany({
			where: eq(engagementDocuments.engagementId, engagementId)
		}),
		db.query.lossRuns.findMany({
			where: eq(lossRuns.engagementId, engagementId)
		}),
		db.query.missingInfoRequests.findMany({
			where: eq(missingInfoRequests.engagementId, engagementId)
		})
	]);

	const docById = new Map(docsRows.map((d) => [d.id, d]));
	const uploadedCategories = new Set(docsRows.map((d) => d.documentCategory));

	// Preserve any human-answered / dismissed missing-info items
	const resolvedMissingMap = new Map<string, (typeof existingMissingRows)[number]>();
	for (const m of existingMissingRows) {
		if (m.status !== 'Open') {
			resolvedMissingMap.set(normKey(m.question), m);
		}
	}

	// Clear derived canonical tables for this engagement before deterministic rebuild
	await db.delete(policyCoverages).where(eq(policyCoverages.engagementId, engagementId));
	await db.delete(policyProvisions).where(eq(policyProvisions.engagementId, engagementId));
	await db.delete(policyEndorsements).where(eq(policyEndorsements.engagementId, engagementId));
	await db.delete(insurancePolicies).where(eq(insurancePolicies.engagementId, engagementId));
	await db.delete(reconciliationConflicts).where(eq(reconciliationConflicts.engagementId, engagementId));
	await db.delete(historicalPremiums).where(eq(historicalPremiums.engagementId, engagementId));
	await db.delete(historicalExposures).where(eq(historicalExposures.engagementId, engagementId));
	await db.delete(missingInfoRequests).where(
		and(eq(missingInfoRequests.engagementId, engagementId), eq(missingInfoRequests.status, 'Open'))
	);

	// Partition parsed findings by document category authority
	interface TaggedFinding {
		sourceDocumentId: string;
		fileName: string;
		documentCategory: string;
		analysis: InsuranceProgramExtractionResult;
	}
	const tagged: TaggedFinding[] = findingsRows.map((row) => ({
		sourceDocumentId: row.sourceDocumentId,
		fileName: docById.get(row.sourceDocumentId)?.fileName || row.sourceDocumentId,
		documentCategory: row.documentCategory,
		analysis: JSON.parse(row.findingsJson) as InsuranceProgramExtractionResult
	}));

	// Authority order: authoritative `policy` declarations first, then `endorsement`, then `quotation` / secondary docs
	const authoritativePolicyDocs = tagged.filter((t) => t.documentCategory === 'policy');
	const endorsementDocs = tagged.filter((t) => t.documentCategory === 'endorsement');
	const quotationDocs = tagged.filter(
		(t) => t.documentCategory === 'quotation' || t.documentCategory === 'other'
	);

	interface CanonicalPolicyEntry {
		id: string;
		canonicalKey: string;
		canonicalLob: string;
		sourceDocumentId: string;
		sourceFileName: string;
		sourceCategory: string;
		policy: ExtractedPolicyProgramItem;
		provenance: Record<string, { sourceDocumentId: string; fileName: string; pageRef?: string }>;
	}

	const canonicalPolicies = new Map<string, CanonicalPolicyEntry>();
	const canonicalByLob = new Map<string, CanonicalPolicyEntry>();
	const canonicalByPolicyNum = new Map<string, CanonicalPolicyEntry[]>();
	const conflictsToInsert: Array<typeof reconciliationConflicts.$inferInsert> = [];
	let packageDoubleCountPrevented = 0;

	function registerByPolicyNum(entry: CanonicalPolicyEntry) {
		const pn = normKey(entry.policy.policyNumber || entry.policy.packagePolicyNumber);
		if (!pn) return;
		const list = canonicalByPolicyNum.get(pn) || [];
		list.push(entry);
		canonicalByPolicyNum.set(pn, list);
	}

	// 1. Register authoritative policy declarations (deduplicated by canonicalKey)
	for (const doc of authoritativePolicyDocs) {
		for (const pol of doc.analysis.policies || []) {
			const canonicalLob = canonicalLobName(pol.lineOfBusiness);
			const key = buildCanonicalPolicyKey({ ...pol, lineOfBusiness: canonicalLob });
			const existing = canonicalPolicies.get(key);
			if (!existing) {
				const allocType =
					pol.premiumAllocationType ||
					(/package|combined|multi[- ]line|&/i.test(pol.lineOfBusiness) ? 'package_total' : 'standalone');
				const entry: CanonicalPolicyEntry = {
					id: crypto.randomUUID(),
					canonicalKey: key,
					canonicalLob,
					sourceDocumentId: doc.sourceDocumentId,
					sourceFileName: doc.fileName,
					sourceCategory: doc.documentCategory,
					policy: {
						...pol,
						lineOfBusiness: canonicalLob,
						premiumAllocationType: allocType,
						packagePolicyNumber:
							pol.packagePolicyNumber || (allocType === 'package_total' ? pol.policyNumber : null),
						coverages: (pol.coverages || []).map((c) => ({ ...c })),
						provisions: (pol.provisions || []).map((p) => ({ ...p }))
					},
					provenance: {
						policy: {
							sourceDocumentId: doc.sourceDocumentId,
							fileName: doc.fileName,
							pageRef: pol.sourcePageRef
						}
					}
				};
				canonicalPolicies.set(key, entry);
				canonicalByLob.set(canonicalLob, entry);
				registerByPolicyNum(entry);
			} else {
				// Same canonical policy seen in two policy docs — check for material conflict
				if (
					pol.annualPremium !== null &&
					existing.policy.annualPremium !== null &&
					Math.abs(pol.annualPremium - existing.policy.annualPremium) > 100
				) {
					conflictsToInsert.push({
						id: crypto.randomUUID(),
						engagementId,
						conflictType: 'premium_mismatch',
						lineOfBusiness: canonicalLob,
						policyNumber: existing.policy.policyNumber || pol.policyNumber || null,
						fieldName: 'annualPremium',
						authoritativeValue: String(existing.policy.annualPremium),
						authoritativeSourceDocId: existing.sourceDocumentId,
						conflictingValue: String(pol.annualPremium),
						conflictingSourceDocId: doc.sourceDocumentId,
						severity: 'High',
						status: 'Open',
						description: `Conflicting annual premium for ${canonicalLob}: ${existing.sourceFileName} states $${existing.policy.annualPremium.toLocaleString()} vs ${doc.fileName} stating $${pol.annualPremium.toLocaleString()}.`,
						createdAt: now
					});
				}
			}
		}
	}

	// 1b. Deterministic Package Policy Premium Reconciliation across authoritative policies
	// If multiple authoritative entries share the same policyNumber, mark them as package siblings
	// and ensure any 'package_total' row is reconciled against 'coverage_allocated' siblings without double-counting.
	for (const [pn, entries] of canonicalByPolicyNum.entries()) {
		if (entries.length <= 1) continue;
		const packageTotalRows = entries.filter((e) => e.policy.premiumAllocationType === 'package_total');
		const allocatedRows = entries.filter((e) => e.policy.premiumAllocationType !== 'package_total');

		if (packageTotalRows.length > 0 && allocatedRows.length > 0) {
			const pkgTotal = packageTotalRows.reduce((s, e) => s + (e.policy.annualPremium || 0), 0);
			const allocSum = allocatedRows.reduce((s, e) => s + (e.policy.annualPremium || 0), 0);
			if (Math.abs(pkgTotal - allocSum) > 100) {
				conflictsToInsert.push({
					id: crypto.randomUUID(),
					engagementId,
					conflictType: 'package_premium_mismatch',
					lineOfBusiness: allocatedRows.map((a) => a.canonicalLob).join(' / '),
					policyNumber: entries[0].policy.policyNumber || pn,
					fieldName: 'annualPremium',
					authoritativeValue: String(pkgTotal),
					authoritativeSourceDocId: packageTotalRows[0].sourceDocumentId,
					conflictingValue: String(allocSum),
					conflictingSourceDocId: allocatedRows[0].sourceDocumentId,
					severity: 'High',
					status: 'Open',
					description: `Package policy ${entries[0].policy.policyNumber || pn} total premium ($${pkgTotal.toLocaleString()}) does not match sum of allocated coverage premiums ($${allocSum.toLocaleString()}).`,
					createdAt: now
				});
			}
			// Prevent double-counting: mark package_total rows as unallocated in total summation since allocated siblings carry line premiums
			for (const pRow of packageTotalRows) {
				pRow.policy.annualPremium = null;
				pRow.policy.premiumAllocationType = 'unallocated';
				packageDoubleCountPrevented += 1;
			}
		} else {
			for (const e of entries) {
				if (e.policy.premiumAllocationType === 'standalone') {
					e.policy.premiumAllocationType = 'coverage_allocated';
				}
				e.policy.packagePolicyNumber = e.policy.policyNumber || pn;
			}
		}
	}

	// 2. Collect and apply endorsements against authoritative canonical policies
	const allEndorsements: Array<{
		item: ExtractedEndorsementItem;
		sourceDocumentId: string;
		fileName: string;
	}> = [];
	for (const doc of [...endorsementDocs, ...authoritativePolicyDocs]) {
		for (const end of doc.analysis.endorsements || []) {
			allEndorsements.push({
				item: end,
				sourceDocumentId: doc.sourceDocumentId,
				fileName: doc.fileName
			});
		}
		// Fallback: if an endorsement document put endorsements inside policies[].provisions
		if (doc.documentCategory === 'endorsement' && (doc.analysis.endorsements || []).length === 0) {
			for (const pol of doc.analysis.policies || []) {
				for (const prov of pol.provisions || []) {
					allEndorsements.push({
						item: {
							endorsementNumber: prov.title.slice(0, 32),
							policyNumber: pol.policyNumber || '',
							lineOfBusiness: pol.lineOfBusiness,
							effectiveDate: pol.policyPeriodStart || '',
							title: prov.title,
							effectSummary: prov.summary,
							modifiesField: /deductible/i.test(`${prov.title} ${prov.summary}`)
								? 'deductible_amount'
								: /sublimit/i.test(`${prov.title} ${prov.summary}`)
									? 'sublimit_amount'
									: 'provision',
							priorValue: null,
							newValue: pol.coverages?.[0]?.deductibleAmount ?? pol.coverages?.[0]?.sublimitAmount ?? null,
							sourcePageRef: prov.sourcePageRef || pol.sourcePageRef || 'Page 1',
							sourceExcerpt: prov.sourceExcerpt || prov.summary
						},
						sourceDocumentId: doc.sourceDocumentId,
						fileName: doc.fileName
					});
				}
			}
		}
	}

	let endorsementsAppliedCount = 0;
	const insertedEndorsements: Array<typeof policyEndorsements.$inferInsert> = [];

	for (const { item, sourceDocumentId, fileName } of allEndorsements) {
		const canonicalLob = canonicalLobName(item.lineOfBusiness);
		let target: CanonicalPolicyEntry | undefined;
		// Match by policyNumber + canonicalLob first, then canonicalLob
		for (const entry of canonicalPolicies.values()) {
			if (
				item.policyNumber &&
				normKey(entry.policy.policyNumber) === normKey(item.policyNumber) &&
				entry.canonicalLob === canonicalLob
			) {
				target = entry;
				break;
			}
		}
		if (!target) {
			target = canonicalByLob.get(canonicalLob);
		}

		let applied = false;
		if (target && item.newValue !== null && Number.isFinite(item.newValue)) {
			const fieldLower = (item.modifiesField || '').toLowerCase();
			const primaryCov = target.policy.coverages[0];
			if (primaryCov) {
				if (fieldLower.includes('deductible')) {
					primaryCov.deductibleAmount = item.newValue;
					target.provenance.effectiveDeductible = {
						sourceDocumentId,
						fileName,
						pageRef: item.sourcePageRef
					};
					applied = true;
				} else if (fieldLower.includes('sublimit')) {
					primaryCov.sublimitAmount = item.newValue;
					target.provenance.effectiveSublimit = {
						sourceDocumentId,
						fileName,
						pageRef: item.sourcePageRef
					};
					applied = true;
				} else if (fieldLower.includes('limit')) {
					primaryCov.limitAmount = item.newValue;
					target.provenance.effectiveLimit = {
						sourceDocumentId,
						fileName,
						pageRef: item.sourcePageRef
					};
					applied = true;
				}
			}
		}
		if (applied) endorsementsAppliedCount += 1;

		insertedEndorsements.push({
			id: crypto.randomUUID(),
			engagementId,
			policyId: target?.id ?? null,
			sourceDocumentId,
			sourcePageRef: item.sourcePageRef || null,
			endorsementNumber: item.endorsementNumber || 'END',
			policyNumber: item.policyNumber || target?.policy.policyNumber || null,
			lineOfBusiness: canonicalLob,
			effectiveDate: item.effectiveDate || null,
			title: item.title,
			effectSummary: item.effectSummary,
			modifiesField: item.modifiesField || null,
			priorValue: item.priorValue,
			newValue: item.newValue,
			sourceExcerpt: item.sourceExcerpt || null,
			appliedToCanonical: applied,
			createdAt: now
		});
	}

	// 3. Cross-check quotations / broker submissions against canonical policies (flag conflicts, NEVER duplicate!)
	for (const doc of quotationDocs) {
		const quotePols = doc.analysis.policies || [];
		for (const qPol of quotePols) {
			const canonicalLob = canonicalLobName(qPol.lineOfBusiness);
			const target = canonicalByLob.get(canonicalLob);
			if (!target) {
				// Deterministic Package Double-Count Prevention:
				// Check if an authoritative policy already covers this package (same policyNumber OR same carrier+period
				// where the authoritative policy's premium equals the sum of its own quote line + this missing quote line,
				// e.g. $230,000 package extracted under Contractors Equipment while Property $92,000 appears in broker submission).
				const qPn = normKey(qPol.policyNumber);
				const samePkgEntries = qPn ? canonicalByPolicyNum.get(qPn) || [] : [];
				const sameCarrierEntries = Array.from(canonicalPolicies.values()).filter(
					(e) =>
						e.sourceCategory === 'policy' &&
						normKey(e.policy.carrierName) === normKey(qPol.carrierName) &&
						e.policy.annualPremium !== null &&
						qPol.annualPremium !== null &&
						e.policy.annualPremium > qPol.annualPremium
				);
				const candidatePackageHosts = samePkgEntries.length > 0 ? samePkgEntries : sameCarrierEntries;
				let matchedPackageHost: CanonicalPolicyEntry | null = null;

				for (const host of candidatePackageHosts) {
					const hostQuoteSibling = quotePols.find(
						(qp) => canonicalLobName(qp.lineOfBusiness) === host.canonicalLob
					);
					const combinedQuoteSum =
						(hostQuoteSibling?.annualPremium || 0) + (qPol.annualPremium || 0);
					const isExactPackageSum =
						host.policy.annualPremium !== null &&
						hostQuoteSibling?.annualPremium != null &&
						qPol.annualPremium != null &&
						Math.abs(host.policy.annualPremium - combinedQuoteSum) <= 100;
					const isExplicitPackageHost =
						host.policy.premiumAllocationType === 'package_total' ||
						(qPn.length > 0 && normKey(host.policy.policyNumber) === qPn);

					if (isExactPackageSum || isExplicitPackageHost) {
						matchedPackageHost = host;
						break;
					}
				}

				if (matchedPackageHost) {
					// Record canonical line without double-counting the package total!
					// If we have an exact quote split matching the authoritative package total, flag a High conflict
					// so the consultant confirms the allocation, and keep totalCurrentAnnualPremium exact (no double-count).
					const key = buildCanonicalPolicyKey({
						...qPol,
						policyNumber: matchedPackageHost.policy.policyNumber || qPol.policyNumber,
						lineOfBusiness: canonicalLob
					});
					const hostTotal = matchedPackageHost.policy.annualPremium;
					matchedPackageHost.policy.premiumAllocationType = 'package_total';
					matchedPackageHost.policy.packagePolicyNumber =
						matchedPackageHost.policy.policyNumber || qPol.policyNumber || null;
					packageDoubleCountPrevented += 1;

					conflictsToInsert.push({
						id: crypto.randomUUID(),
						engagementId,
						conflictType: 'package_premium_mismatch',
						lineOfBusiness: `${matchedPackageHost.canonicalLob} / ${canonicalLob}`,
						policyNumber: matchedPackageHost.policy.policyNumber || qPol.policyNumber || null,
						fieldName: 'annualPremium',
						authoritativeValue: String(hostTotal),
						authoritativeSourceDocId: matchedPackageHost.sourceDocumentId,
						conflictingValue: String(qPol.annualPremium),
						conflictingSourceDocId: doc.sourceDocumentId,
						severity: 'High',
						status: 'Open',
						description: `Package policy premium allocation requires confirmation: ${matchedPackageHost.sourceFileName} recorded a combined package total of $${(hostTotal || 0).toLocaleString()} under ${matchedPackageHost.canonicalLob}, while ${doc.fileName} lists ${canonicalLob} at $${(qPol.annualPremium || 0).toLocaleString()}. Prevented double-counting by holding ${canonicalLob} premium as unallocated until package breakdown is confirmed.`,
						createdAt: now
					});

					const entry: CanonicalPolicyEntry = {
						id: crypto.randomUUID(),
						canonicalKey: key,
						canonicalLob,
						sourceDocumentId: doc.sourceDocumentId,
						sourceFileName: doc.fileName,
						sourceCategory: doc.documentCategory,
						policy: {
							...qPol,
							policyNumber: matchedPackageHost.policy.policyNumber || qPol.policyNumber,
							lineOfBusiness: canonicalLob,
							annualPremium: null,
							premiumAllocationType: 'unallocated',
							packagePolicyNumber: matchedPackageHost.policy.policyNumber || qPol.policyNumber || null,
							verificationStatus: 'NEEDS_BROKER_REVIEW'
						},
						provenance: {
							policy: {
								sourceDocumentId: doc.sourceDocumentId,
								fileName: doc.fileName,
								pageRef: qPol.sourcePageRef
							}
						}
					};
					canonicalPolicies.set(key, entry);
					canonicalByLob.set(canonicalLob, entry);
					registerByPolicyNum(entry);
					continue;
				}

				// Only adopt as tentative policy if NO authoritative policy declaration or package host exists for this LOB
				const key = buildCanonicalPolicyKey({ ...qPol, lineOfBusiness: canonicalLob });
				const entry: CanonicalPolicyEntry = {
					id: crypto.randomUUID(),
					canonicalKey: key,
					canonicalLob,
					sourceDocumentId: doc.sourceDocumentId,
					sourceFileName: doc.fileName,
					sourceCategory: doc.documentCategory,
					policy: {
						...qPol,
						lineOfBusiness: canonicalLob,
						premiumAllocationType: qPol.premiumAllocationType || 'standalone',
						verificationStatus: 'NEEDS_BROKER_REVIEW'
					},
					provenance: {
						policy: {
							sourceDocumentId: doc.sourceDocumentId,
							fileName: doc.fileName,
							pageRef: qPol.sourcePageRef
						}
					}
				};
				canonicalPolicies.set(key, entry);
				canonicalByLob.set(canonicalLob, entry);
				registerByPolicyNum(entry);
				continue;
			}

			// Compare premium
			if (
				qPol.annualPremium !== null &&
				target.policy.annualPremium !== null &&
				Math.abs(qPol.annualPremium - target.policy.annualPremium) > 100
			) {
				conflictsToInsert.push({
					id: crypto.randomUUID(),
					engagementId,
					conflictType: 'premium_mismatch',
					lineOfBusiness: canonicalLob,
					policyNumber: target.policy.policyNumber || null,
					fieldName: 'annualPremium',
					authoritativeValue: String(target.policy.annualPremium),
					authoritativeSourceDocId: target.sourceDocumentId,
					conflictingValue: String(qPol.annualPremium),
					conflictingSourceDocId: doc.sourceDocumentId,
					severity: 'High',
					status: 'Open',
					description: `Material premium conflict for ${canonicalLob}: Policy declaration (${target.sourceFileName}) states $${target.policy.annualPremium.toLocaleString()} vs Broker submission/quote (${doc.fileName}) stating $${qPol.annualPremium.toLocaleString()}.`,
					createdAt: now
				});
			}

			// Compare primary deductible
			const authDed = target.policy.coverages?.[0]?.deductibleAmount;
			const quoteDed = qPol.coverages?.[0]?.deductibleAmount;
			if (
				authDed !== null &&
				authDed !== undefined &&
				quoteDed !== null &&
				quoteDed !== undefined &&
				Math.abs(authDed - quoteDed) > 1
			) {
				conflictsToInsert.push({
					id: crypto.randomUUID(),
					engagementId,
					conflictType: 'deductible_mismatch',
					lineOfBusiness: canonicalLob,
					policyNumber: target.policy.policyNumber || null,
					fieldName: 'deductibleAmount',
					authoritativeValue: String(authDed),
					authoritativeSourceDocId:
						target.provenance.effectiveDeductible?.sourceDocumentId || target.sourceDocumentId,
					conflictingValue: String(quoteDed),
					conflictingSourceDocId: doc.sourceDocumentId,
					severity: 'High',
					status: 'Open',
					description: `Material deductible conflict for ${canonicalLob}: Effective policy/endorsement deductible is $${authDed.toLocaleString()} vs ${doc.fileName} stating $${quoteDed.toLocaleString()}.`,
					createdAt: now
				});
			}

			// Compare primary limit
			const authLim = target.policy.coverages?.[0]?.limitAmount;
			const quoteLim = qPol.coverages?.[0]?.limitAmount;
			if (
				authLim !== null &&
				authLim !== undefined &&
				quoteLim !== null &&
				quoteLim !== undefined &&
				Math.abs(authLim - quoteLim) > 100
			) {
				conflictsToInsert.push({
					id: crypto.randomUUID(),
					engagementId,
					conflictType: 'limit_mismatch',
					lineOfBusiness: canonicalLob,
					policyNumber: target.policy.policyNumber || null,
					fieldName: 'limitAmount',
					authoritativeValue: String(authLim),
					authoritativeSourceDocId: target.sourceDocumentId,
					conflictingValue: String(quoteLim),
					conflictingSourceDocId: doc.sourceDocumentId,
					severity: 'High',
					status: 'Open',
					description: `Material limit conflict for ${canonicalLob}: Policy declaration states $${authLim.toLocaleString()} vs ${doc.fileName} stating $${quoteLim.toLocaleString()}.`,
					createdAt: now
				});
			}
		}
	}

	// 4. Cross-check loss run valuation date conflicts
	const distinctValDates = Array.from(
		new Set(lossRunRows.map((lr) => (lr.valuationDate || '').trim()).filter(Boolean))
	);
	if (distinctValDates.length > 1) {
		conflictsToInsert.push({
			id: crypto.randomUUID(),
			engagementId,
			conflictType: 'valuation_date_mismatch',
			lineOfBusiness: null,
			policyNumber: null,
			fieldName: 'valuationDate',
			authoritativeValue: distinctValDates.sort().slice(-1)[0],
			authoritativeSourceDocId: lossRunRows[0]?.sourceDocumentId ?? null,
			conflictingValue: distinctValDates.sort()[0],
			conflictingSourceDocId: lossRunRows[1]?.sourceDocumentId ?? null,
			severity: 'Medium',
			status: 'Open',
			description: `Multiple loss runs have differing valuation dates (${distinctValDates.join(' vs ')}). Reconcile open reserves to a single valuation date.`,
			createdAt: now
		});
	}

	// 5. Persist canonical policies, coverages, provisions, endorsements, conflicts
	let totalCurrentAnnualPremium = 0;
	for (const entry of canonicalPolicies.values()) {
		const pol = entry.policy;
		if (pol.annualPremium && Number.isFinite(pol.annualPremium)) {
			totalCurrentAnnualPremium += pol.annualPremium;
		}
		await db.insert(insurancePolicies).values({
			id: entry.id,
			engagementId,
			sourceDocumentId: entry.sourceDocumentId,
			sourcePageRef: pol.sourcePageRef || null,
			carrierName: pol.carrierName || 'Unknown Carrier',
			policyNumber: pol.policyNumber || null,
			lineOfBusiness: entry.canonicalLob,
			policyPeriodStart: pol.policyPeriodStart || null,
			policyPeriodEnd: pol.policyPeriodEnd || null,
			annualPremium: pol.annualPremium,
			currency: pol.currency || 'CAD',
			coverageTrigger: pol.coverageTrigger || 'Unknown',
			namedInsuredsJson: JSON.stringify(pol.namedInsureds || []),
			exposuresJson: JSON.stringify(pol.exposures || []),
			canonicalKey: entry.canonicalKey,
			provenanceJson: JSON.stringify(entry.provenance),
			premiumAllocationType: pol.premiumAllocationType || 'standalone',
			packagePolicyNumber: pol.packagePolicyNumber || null,
			verificationStatus: pol.verificationStatus,
			confidence: pol.confidence,
			createdAt: now
		});

		for (const cov of pol.coverages || []) {
			await db.insert(policyCoverages).values({
				id: crypto.randomUUID(),
				policyId: entry.id,
				engagementId,
				sourceDocumentId: entry.sourceDocumentId,
				sourcePageRef: cov.sourcePageRef || null,
				coverageName: cov.coverageName,
				limitAmount: cov.limitAmount,
				sublimitAmount: cov.sublimitAmount,
				deductibleAmount: cov.deductibleAmount,
				sirAmount: cov.sirAmount,
				aggregateLimit: cov.aggregateLimit,
				retentionNotes: cov.retentionNotes || null,
				verificationStatus: cov.verificationStatus,
				sourceExcerpt: cov.sourceExcerpt || null
			});
		}

		for (const prov of pol.provisions || []) {
			await db.insert(policyProvisions).values({
				id: crypto.randomUUID(),
				policyId: entry.id,
				engagementId,
				sourceDocumentId: entry.sourceDocumentId,
				sourcePageRef: prov.sourcePageRef || null,
				provisionType: prov.provisionType,
				title: prov.title,
				summary: prov.summary,
				impactSeverity: prov.impactSeverity,
				requiresBrokerReview: prov.requiresBrokerReview,
				verificationStatus: prov.verificationStatus,
				sourceExcerpt: prov.sourceExcerpt || null
			});
		}
	}

	for (const doc of tagged) {
		for (const finding of doc.analysis.programWideFindings || []) {
			await db.insert(policyProvisions).values({
				id: crypto.randomUUID(),
				policyId: null,
				engagementId,
				sourceDocumentId: doc.sourceDocumentId,
				sourcePageRef: finding.sourcePageRef || null,
				provisionType: finding.provisionType,
				title: finding.title,
				summary: finding.summary,
				impactSeverity: finding.impactSeverity,
				requiresBrokerReview: finding.requiresBrokerReview,
				verificationStatus: finding.verificationStatus,
				sourceExcerpt: finding.sourceExcerpt || null
			});
		}
	}

	for (const endRow of insertedEndorsements) {
		await db.insert(policyEndorsements).values(endRow);
	}
	for (const conflictRow of conflictsToInsert) {
		await db.insert(reconciliationConflicts).values(conflictRow);
	}

	// 6. Persist deduplicated Historical Premiums & Historical Exposures
	const histPremMap = new Map<
		string,
		{ item: ExtractedHistoricalPremiumItem; canonicalLob: string; sourceDocumentId: string }
	>();
	for (const doc of tagged) {
		for (const hp of doc.analysis.historicalPremiums || []) {
			if (!Number.isFinite(hp.policyYear) || hp.policyYear < 1990 || hp.policyYear > 2035) continue;
			const canonicalLob = canonicalLobName(hp.lineOfBusiness);
			const key = `${hp.policyYear}|${canonicalLob}`;
			const existing = histPremMap.get(key);
			// Prefer non-null value over null; prefer premium_history doc over others
			if (
				!existing ||
				(existing.item.amount === null && hp.amount !== null) ||
				doc.documentCategory === 'premium_history'
			) {
				histPremMap.set(key, {
					item: hp,
					canonicalLob,
					sourceDocumentId: doc.sourceDocumentId
				});
			}
		}
	}

	let missingHistoricalPremiumsCount = 0;
	for (const { item, canonicalLob, sourceDocumentId } of histPremMap.values()) {
		const isMissing = item.amount === null || !Number.isFinite(item.amount) || item.amount <= 0;
		if (isMissing) missingHistoricalPremiumsCount += 1;
		await db.insert(historicalPremiums).values({
			id: crypto.randomUUID(),
			engagementId,
			sourceDocumentId,
			sourcePageRef: item.sourcePageRef || null,
			policyYear: item.policyYear,
			lineOfBusiness: canonicalLob,
			originalLineOfBusiness: item.lineOfBusiness,
			premiumBasis: item.premiumBasis || 'written',
			amount: isMissing ? null : item.amount,
			deductibleAmount: item.deductibleAmount,
			currency: item.currency || 'CAD',
			reportingPeriod: item.reportingPeriod || `PY ${item.policyYear}`,
			isMissing,
			createdAt: now
		});
	}

	const histExpMap = new Map<
		string,
		{ item: ExtractedHistoricalExposureItem; sourceDocumentId: string }
	>();
	for (const doc of tagged) {
		for (const he of doc.analysis.historicalExposures || []) {
			if (!Number.isFinite(he.policyYear) || he.policyYear < 1990 || he.policyYear > 2035) continue;
			const key = `${he.policyYear}|${he.exposureType}`;
			const existing = histExpMap.get(key);
			if (!existing || (existing.item.value === null && he.value !== null)) {
				histExpMap.set(key, { item: he, sourceDocumentId: doc.sourceDocumentId });
			}
		}
	}

	let missingHistoricalExposuresCount = 0;
	for (const { item, sourceDocumentId } of histExpMap.values()) {
		const isMissing = item.value === null || !Number.isFinite(item.value);
		if (isMissing) missingHistoricalExposuresCount += 1;
		await db.insert(historicalExposures).values({
			id: crypto.randomUUID(),
			engagementId,
			sourceDocumentId,
			sourcePageRef: item.sourcePageRef || null,
			policyYear: item.policyYear,
			exposureType: item.exposureType,
			value: isMissing ? null : item.value,
			unit: item.unit || null,
			reportingPeriod: item.reportingPeriod || `PY ${item.policyYear}`,
			isMissing,
			createdAt: now
		});
	}

	// 7. Deduplicate Missing Information & suppress redundant requests for already-uploaded docs
	const seenMissingKeys = new Set<string>();
	let suppressedCount = 0;
	let insertedMissingCount = 0;

	for (const doc of tagged) {
		for (const m of doc.analysis.missingInformation || []) {
			const key = normKey(m.question);
			if (!key || seenMissingKeys.has(key) || resolvedMissingMap.has(key)) {
				suppressedCount += 1;
				continue;
			}
			if (isRedundantGenericMissingInfo(m, uploadedCategories, lossRunRows.length > 0)) {
				suppressedCount += 1;
				continue;
			}
			seenMissingKeys.add(key);
			insertedMissingCount += 1;
			await db.insert(missingInfoRequests).values({
				id: crypto.randomUUID(),
				engagementId,
				category: m.category,
				question: m.question,
				rationale: m.rationale,
				priority: m.priority,
				status: 'Open',
				createdAt: now
			});
		}
	}

	return {
		canonicalPolicyCount: canonicalPolicies.size,
		totalCurrentAnnualPremium: Number(totalCurrentAnnualPremium.toFixed(2)),
		packageDoubleCountPrevented,
		endorsementsCount: insertedEndorsements.length,
		endorsementsAppliedCount,
		conflictsCount: conflictsToInsert.length,
		openHighSeverityConflicts: conflictsToInsert.filter((c) => c.severity === 'High').length,
		historicalPremiumsCount: histPremMap.size,
		missingHistoricalPremiumsCount,
		historicalExposuresCount: histExpMap.size,
		missingHistoricalExposuresCount,
		deduplicatedMissingInfoCount: insertedMissingCount,
		suppressedRedundantMissingInfoCount: suppressedCount
	};
}
