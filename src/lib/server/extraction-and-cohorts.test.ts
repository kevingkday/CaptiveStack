import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
	EXTRACTION_JSON_SCHEMA,
	computeCaptiveLeverageMetrics,
	computeDaysToRenewal,
	computeLossRatio,
	deterministicFallbackExtract,
	normalizeExtractedPayload
} from './extraction/audit';
import {
	buildCohortRadars,
	buildCohortKey,
	formatCohortLabel,
	normalizeIndustrySlug,
	normalizeJurisdiction
} from '../cohorts';
import { documentExtractions, leads } from './db/schema';

describe('AI policy & loss-run extraction schema and mapping', () => {
	it('defines a strict OpenAI json_schema with all required fields', () => {
		assert.equal(EXTRACTION_JSON_SCHEMA.strict, true);
		assert.equal(EXTRACTION_JSON_SCHEMA.schema.additionalProperties, false);
		const required = EXTRACTION_JSON_SCHEMA.schema.required;
		for (const field of [
			'namedInsured',
			'industrySlug',
			'jurisdiction',
			'currentCarrier',
			'policyExpirationDate',
			'coverageLines',
			'annualPremium',
			'fiveYearClaimsCount',
			'fiveYearTotalIncurred',
			'largestSingleClaim',
			'extractionNotes'
		]) {
			assert.ok(required.includes(field as any), `Missing required schema field: ${field}`);
		}
	});

	it('normalizes raw AI JSON payloads into canonical industrySlug and jurisdiction', () => {
		const normalized = normalizeExtractedPayload({
			namedInsured: '  Apex Plumbing & Heating Ltd. ',
			industrySlug: 'Specialty Trade Contractors',
			jurisdiction: 'British Columbia',
			currentCarrier: 'Intact Insurance',
			policyExpirationDate: '2026-12-15',
			coverageLines: ['Commercial General Liability', 'Commercial Auto'],
			annualPremium: 450000,
			fiveYearClaimsCount: 4,
			fiveYearTotalIncurred: 360000,
			largestSingleClaim: 120000,
			policyYearsAvailable: 5,
			extractionConfidence: 0.94,
			extractionNotes: 'Clean loss run'
		});

		assert.equal(normalized.namedInsured, 'Apex Plumbing & Heating Ltd.');
		assert.equal(normalized.industrySlug, 'contractors');
		assert.equal(normalized.jurisdiction, 'BC');
		assert.equal(normalized.annualPremium, 450000);
		assert.equal(normalized.fiveYearClaimsCount, 4);
	});

	it('parses CSV loss runs deterministically when OPENAI_API_KEY is unset', () => {
		const csv = [
			'Year,Carrier,AnnualPremium,Claim,IncurredLoss',
			'2022,Travelers,500000,C1,50000',
			'2023,Travelers,500000,C2,125000',
			'2024,Travelers,500000,C3,75000',
			'2025,Travelers,500000,C4,100000',
			'2026,Travelers,500000,C5,50000'
		].join('\n');

		const extracted = deterministicFallbackExtract(
			csv,
			'calgary-freight-hauling-loss-run.csv'
		);

		assert.equal(extracted.industrySlug, 'transportation');
		assert.equal(extracted.jurisdiction, 'AB');
		assert.equal(extracted.currentCarrier, 'Travelers Commercial');
		assert.equal(extracted.annualPremium, 500000);
		assert.equal(extracted.fiveYearClaimsCount, 5);
		assert.equal(extracted.fiveYearTotalIncurred, 400000);
		assert.equal(extracted.largestSingleClaim, 125000);
	});
});

describe('loss ratio math & captive leverage audit', () => {
	it('computes 5-year and partial-year loss ratios accurately', () => {
		// 400,000 / (500,000 * 5) = 0.16 (16%)
		assert.equal(computeLossRatio(400000, 500000, 5), 0.16);
		// 300,000 / (250,000 * 3) = 0.40 (40%)
		assert.equal(computeLossRatio(300000, 250000, 3), 0.4);
		// Guard zero premium
		assert.equal(computeLossRatio(100000, 0, 5), 0);
	});

	it('flags brokerageOpportunity when daysToRenewal <= 90 and computes illustrative surplus', () => {
		const refDate = new Date('2026-11-16T00:00:00Z');
		const days = computeDaysToRenewal('2026-12-31', refDate);
		assert.equal(days, 45);

		const metrics = computeCaptiveLeverageMetrics(
			{
				namedInsured: 'Cascade Builders Inc.',
				industrySlug: 'contractors',
				jurisdiction: 'BC',
				currentCarrier: 'Aviva',
				policyExpirationDate: '2026-12-31',
				coverageLines: ['Commercial General Liability'],
				annualPremium: 600000,
				fiveYearClaimsCount: 3,
				fiveYearTotalIncurred: 900000, // 900k / (600k * 5) = 0.30 (30%)
				largestSingleClaim: 350000,
				policyYearsAvailable: 5,
				extractionConfidence: 0.91,
				extractionNotes: ''
			},
			refDate
		);

		assert.equal(metrics.daysToRenewal, 45);
		assert.equal(metrics.brokerageOpportunity, true);
		assert.equal(metrics.cohortKey, 'contractors:BC');
		assert.equal(metrics.cohortLabel, 'BC Contractors');
		assert.equal(metrics.calculatedLossRatio, 0.3);
		assert.equal(metrics.calculatedLossRatioPercent, 30);
		// Retained = 600k * 0.78 = 468k; Claims = 600k * 0.30 = 180k; OpEx = 600k * 0.16 = 96k
		// Net annual = 192k -> 5Yr = 960,000
		assert.equal(metrics.illustrative5YrRetainedSurplus, 960000);
		// Standby facility = 600k * 0.45 = 270k; 2.5% = 6,750/yr -> 5Yr = 33,750
		assert.equal(metrics.illustrativeAnnualLocSavings, 6750);
		assert.equal(metrics.illustrative5YrLocSavings, 33750);
		assert.match(metrics.disclaimerNotice, /Illustrative estimates only/i);
	});

	it('does not flag brokerageOpportunity when renewal is > 90 days out', () => {
		const refDate = new Date('2026-11-16T00:00:00Z');
		const metrics = computeCaptiveLeverageMetrics(
			{
				namedInsured: 'Northstar MSP',
				industrySlug: 'it-msp',
				jurisdiction: 'ON',
				currentCarrier: 'Chubb',
				policyExpirationDate: '2027-06-01',
				coverageLines: ['Cyber Risk'],
				annualPremium: 300000,
				fiveYearClaimsCount: 1,
				fiveYearTotalIncurred: 150000,
				largestSingleClaim: 150000,
				policyYearsAvailable: 5,
				extractionConfidence: 0.9,
				extractionNotes: ''
			},
			refDate
		);

		assert.ok((metrics.daysToRenewal ?? 0) > 90);
		assert.equal(metrics.brokerageOpportunity, false);
		assert.equal(metrics.cohortKey, 'it-msp:ON');
	});
});

describe('cohort readiness & auto-association grouping', () => {
	it('normalizes industry slugs, jurisdictions, and cohort labels', () => {
		assert.equal(normalizeIndustrySlug('it-services'), 'it-msp');
		assert.equal(normalizeIndustrySlug('property-managers'), 'real-estate');
		assert.equal(normalizeJurisdiction('British Columbia, Canada'), 'BC');
		assert.equal(normalizeJurisdiction('Alberta'), 'AB');
		assert.equal(buildCohortKey('contractors', 'British Columbia'), 'contractors:BC');
		assert.equal(formatCohortLabel('contractors', 'BC'), 'BC Contractors');
	});

	it('groups unassociated business leads by cohortKey with weighted loss ratio and urgent renewals', () => {
		const sampleLeads = [
			{
				id: 'l1',
				leadType: 'business',
				industrySlug: 'contractors',
				jurisdiction: 'BC',
				extractedAnnualPremium: 1000000,
				calculatedLossRatio: 0.3,
				daysUntilRenewal: 40,
				brokerageOpportunity: true,
				status: 'New'
			},
			{
				id: 'l2',
				leadType: 'business',
				industry: 'contractors',
				region: 'British Columbia, Canada',
				extractedAnnualPremium: 500000,
				calculatedLossRatio: 0.6,
				daysUntilRenewal: 130,
				brokerageOpportunity: false,
				status: 'New'
			},
			{
				id: 'l3',
				leadType: 'association', // excluded from business cohort grouping
				industry: 'contractors',
				region: 'British Columbia, Canada',
				annualPremiumSize: '$10M - $25M',
				status: 'New'
			},
			{
				id: 'l4',
				leadType: 'business',
				industrySlug: 'contractors',
				jurisdiction: 'BC',
				extractedAnnualPremium: 400000,
				calculatedLossRatio: 0.25,
				status: 'CohortLaunched' // already launched, excluded
			},
			{
				id: 'l5',
				leadType: 'business',
				industrySlug: 'it-msp',
				jurisdiction: 'AB',
				extractedAnnualPremium: 300000,
				calculatedLossRatio: 0.2,
				daysUntilRenewal: 20,
				brokerageOpportunity: true,
				status: 'New'
			}
		];

		const radars = buildCohortRadars(sampleLeads, new Set(['it-msp-ab']));
		assert.equal(radars.length, 2);

		const bcContractors = radars.find((c) => c.cohortKey === 'contractors:BC');
		assert.ok(bcContractors);
		assert.equal(bcContractors.memberCount, 2);
		assert.equal(bcContractors.aggregateAnnualPremium, 1500000);
		// Weighted LR = (1M * 0.30 + 500k * 0.60) / 1.5M = 600k / 1.5M = 0.40
		assert.equal(bcContractors.blendedLossRatio, 0.4);
		assert.equal(bcContractors.urgentRenewalCount, 1);
		assert.equal(bcContractors.isLaunched, false);

		const abMsp = radars.find((c) => c.cohortKey === 'it-msp:AB');
		assert.ok(abMsp);
		assert.equal(abMsp.isLaunched, true);
	});

	it('defines extraction and cohort columns in Drizzle schema', () => {
		const leadCols = Object.keys(leads);
		for (const col of [
			'industrySlug',
			'jurisdiction',
			'daysToRenewal',
			'extractedAnnualPremium',
			'fiveYearIncurredLosses',
			'fiveYearClaimCount',
			'calculatedLossRatio',
			'extractionConfidence',
			'extractionRawJson',
			'cohortKey',
			'brokerageOpportunity'
		]) {
			assert.ok(leadCols.includes(col), `Missing column ${col} on leads`);
		}

		const extCols = Object.keys(documentExtractions);
		for (const col of [
			'leadId',
			'r2Key',
			'fileName',
			'cohortKey',
			'calculatedLossRatio',
			'brokerageOpportunity'
		]) {
			assert.ok(extCols.includes(col), `Missing column ${col} on documentExtractions`);
		}
	});
});
