import { sqliteTable, text, integer, real } from 'drizzle-orm/sqlite-core';
import { relations } from 'drizzle-orm';
import { createSurveyToken } from '../survey/token';

// Role-Based Access Control (RBAC) Enums
export const USER_ROLES = [
	'Admin',
	'CaptiveStackAdministrator',
	'AssociationAdministrator',
	'AssociationMember',
	'AdviserReviewer'
] as const;
export type UserRole = (typeof USER_ROLES)[number];

// Project Stages
export const PROJECT_STAGES = [
	'Intake',
	'Outreach',
	'DataCollection',
	'Review',
	'Feasibility',
	'ActuarialReview',
	'CapitalFormation',
	'Domicile',
	'Bound'
] as const;
export type ProjectStage = (typeof PROJECT_STAGES)[number];

// Capital Reserve Types
export const RESERVE_TYPES = ['LOC_Replacement', 'Cash_Reserve'] as const;
export type ReserveType = (typeof RESERVE_TYPES)[number];

// Capital Reserve Status
export const RESERVE_STATUSES = ['Pending', 'Pledged', 'Funded', 'Released'] as const;
export type ReserveStatus = (typeof RESERVE_STATUSES)[number];

// Document Statuses
export const DOCUMENT_STATUSES = ['PendingUpload', 'Verified', 'Archived', 'Rejected'] as const;
export type DocumentStatus = (typeof DOCUMENT_STATUSES)[number];

// Organization Types (Multi-Tenant Isolation)
export const ORGANIZATION_TYPES = [
	'business',
	'association',
	'broker',
	'consultant',
	'platform'
] as const;
export type OrganizationType = (typeof ORGANIZATION_TYPES)[number];

// Phase 1: Engagement & Program Analysis Enums
export const ENGAGEMENT_STATUSES = [
	'Intake',
	'ProgramAnalysis',
	'ClaimsAnalysis',
	'SuitabilityReview',
	'FeasibilityStudy',
	'ProfessionalReview',
	'Closed'
] as const;
export type EngagementStatus = (typeof ENGAGEMENT_STATUSES)[number];

export const DOCUMENT_CATEGORIES = [
	'policy',
	'endorsement',
	'loss_run',
	'premium_history',
	'quotation',
	'financial_statement',
	'exposure_schedule',
	'risk_management',
	'captive_agreement',
	'other'
] as const;
export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number];

export const VERIFICATION_STATUSES = [
	'VERIFIED_PROVISION',
	'AI_INTERPRETATION',
	'NEEDS_BROKER_REVIEW'
] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export const PROVISION_TYPES = [
	'Exclusion',
	'Endorsement',
	'ClaimsReporting',
	'RiskFinancing',
	'Gap',
	'Overlap'
] as const;
export type ProvisionType = (typeof PROVISION_TYPES)[number];

// Phase 2: Suitability & Decision Gate Enums
export const SUITABILITY_CATEGORIES = [
	'SUITABLE',
	'PARTIAL',
	'TRADITIONAL',
	'INSUFFICIENT_INFO'
] as const;
export type SuitabilityCategory = (typeof SUITABILITY_CATEGORIES)[number];

export const DECISION_GATE_STATUSES = [
	'PENDING',
	'PROCEED_TO_FEASIBILITY',
	'REQUEST_MORE_INFO',
	'NOT_APPROPRIATE'
] as const;
export type DecisionGateStatus = (typeof DECISION_GATE_STATUSES)[number];

// Feasibility Statuses
export const FEASIBILITY_STATUSES = ['Draft', 'Submitted', 'UnderReview', 'Approved', 'Rejected'] as const;
export type FeasibilityStatus = (typeof FEASIBILITY_STATUSES)[number];

// ==========================================
// 0. Organizations Table (Tenant Boundary)
// ==========================================
export const organizations = sqliteTable('organizations', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	name: text('name').notNull(),
	organizationType: text('organization_type', { enum: ORGANIZATION_TYPES })
		.notNull()
		.default('business'),
	industrySlug: text('industry_slug'),
	jurisdiction: text('jurisdiction'),
	createdAt: text('created_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString())
});

// ==========================================
// 1. Users Table
// ==========================================
export const users = sqliteTable('users', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	organizationId: text('organization_id').references(() => organizations.id, { onDelete: 'set null' }),
	email: text('email').notNull().unique(),
	name: text('name').notNull(),
	role: text('role', { enum: USER_ROLES }).notNull().default('AssociationMember'),
	passwordHash: text('password_hash').notNull(),
	professionalCredentials: text('professional_credentials'), // e.g. 'FCAS', 'ACAS', 'FCIA', 'CPA'
	credentialVerified: integer('credential_verified', { mode: 'boolean' }).notNull().default(false),
	createdAt: text('created_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString())
});

// ==========================================
// 1b. Organization Memberships Table
// ==========================================
export const organizationMemberships = sqliteTable('organization_memberships', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	organizationId: text('organization_id')
		.notNull()
		.references(() => organizations.id, { onDelete: 'cascade' }),
	userId: text('user_id')
		.notNull()
		.references(() => users.id, { onDelete: 'cascade' }),
	membershipRole: text('membership_role').notNull().default('member'),
	createdAt: text('created_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString())
});

// ==========================================
// 2. Sessions Table
// ==========================================
export const sessions = sqliteTable('sessions', {
	id: text('id').primaryKey(),
	userId: text('user_id')
		.notNull()
		.references(() => users.id, { onDelete: 'cascade' }),
	expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
	createdAt: text('created_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString())
});

// ==========================================
// 3. Associations Table
// ==========================================
export const associations = sqliteTable('associations', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	organizationId: text('organization_id').references(() => organizations.id, { onDelete: 'set null' }),
	name: text('name').notNull(),
	legalEntityType: text('legal_entity_type').notNull(),
	industrySlug: text('industry_slug').notNull().unique(),
	contactEmail: text('contact_email').notNull(),
	createdAt: text('created_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString())
});

// ==========================================
// 4. Projects Table
// ==========================================
export const projects = sqliteTable('projects', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	organizationId: text('organization_id').references(() => organizations.id, { onDelete: 'set null' }),
	associationId: text('association_id')
		.notNull()
		.references(() => associations.id, { onDelete: 'cascade' }),
	name: text('name').notNull(),
	stage: text('stage', { enum: PROJECT_STAGES }).notNull().default('Intake'),
	combinedRatioTarget: real('combined_ratio_target').notNull().default(0.85),
	createdAt: text('created_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString())
});

// ==========================================
// 5. Feasibility Assessments Table
// ==========================================
export const feasibilityAssessments = sqliteTable('feasibility_assessments', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	email: text('email').notNull(),
	organizationType: text('organization_type').notNull(),
	primaryConcern: text('primary_concern').notNull(),
	annualPremium: real('annual_premium').notNull(),
	fiveYearLosses: real('5yr_losses').notNull(),
	lossRatio: real('loss_ratio').notNull(),
	fitScore: integer('fit_score').notNull(),
	status: text('status', { enum: FEASIBILITY_STATUSES }).notNull().default('Submitted'),
	createdAt: text('created_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString())
});

// ==========================================
// 5b. Leads Table (Lead Generation Funnel)
// ==========================================
export const leads = sqliteTable('leads', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	leadType: text('lead_type').notNull().default('association'), // 'association' | 'business'
	name: text('name').notNull().default(''),
	email: text('email').notNull().default(''),
	phone: text('phone'),
	companyName: text('company_name'),
	associationName: text('association_name').notNull().default(''),
	memberCount: integer('member_count').notNull().default(0),
	size: integer('size').default(0),
	lineOfCoverage: text('line_of_coverage').notNull().default(''),
	annualPremiumSize: text('annual_premium_size').notNull().default(''),
	industry: text('industry'),
	lossHistory: text('loss_history'), // 'Good' | 'Average' | 'High'
	renewalDate: text('renewal_date'), // YYYY-MM or YYYY-MM-DD
	daysToRenewal: integer('days_to_renewal'),
	region: text('region'),
	industrySlug: text('industry_slug'), // 'contractors' | 'transportation' | 'healthcare' | 'it-msp' | 'hospitality' | 'real-estate' | 'other'
	jurisdiction: text('jurisdiction'), // 'BC' | 'AB' | 'ON' | 'VT' | 'UT' | 'DE' | 'OTHER'
	extractedAnnualPremium: real('extracted_annual_premium'),
	fiveYearIncurredLosses: real('five_year_incurred_losses'),
	fiveYearClaimCount: integer('five_year_claim_count'),
	calculatedLossRatio: real('calculated_loss_ratio'),
	extractionConfidence: real('extraction_confidence'),
	extractionRawJson: text('extraction_raw_json'),
	cohortKey: text('cohort_key'), // `${industrySlug}:${jurisdiction}`
	brokerageOpportunity: integer('brokerage_opportunity', { mode: 'boolean' }).notNull().default(false),
	sourceUtm: text('source_utm'), // JSON: { utm_source, utm_medium, utm_campaign, utm_term, utm_content, referrer }
	score: integer('score').default(0), // 0-100
	stage: text('stage').notNull().default('QuizStarted'), // 'QuizStarted' | 'Partial' | 'ScoreGenerated' | 'ReportGated' | 'ReviewBooked' | 'SecondOpinionRequested'
	secondOpinionRequested: integer('second_opinion_requested', { mode: 'boolean' }).notNull().default(false),
	currentCarrier: text('current_carrier'),
	notes: text('notes'),
	status: text('status').notNull().default('New'),
	createdAt: text('created_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString()),
	updatedAt: text('updated_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString())
});

// ==========================================
// 5c. Member Prospects Table (Association Invites)
// ==========================================
export const memberProspects = sqliteTable('member_prospects', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	associationLeadId: text('association_lead_id'),
	surveyToken: text('survey_token').unique(),
	companyName: text('company_name').notNull(),
	contactName: text('contact_name'),
	contactEmail: text('contact_email').notNull(),
	annualPremium: real('annual_premium'),
	lines: text('lines'),
	lossRatio: real('loss_ratio'),
	status: text('status').notNull().default('Invited'), // 'Invited' | 'InProgress' | 'Completed' | 'Certified'
	createdAt: text('created_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString())
});

// ==========================================
// 5d. Funnel Analytics Events Table
// ==========================================
export const funnelEvents = sqliteTable('funnel_events', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	leadId: text('lead_id'),
	sessionId: text('session_id').notNull(),
	eventName: text('event_name').notNull(), // 'funnel_start' | 'step_completed' | 'score_calculated' | 'report_unlocked' | 'review_booked' | 'second_opinion_requested'
	stepNumber: integer('step_number'),
	metadata: text('metadata'), // JSON
	createdAt: text('created_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString())
});

// ==========================================
// 6. Member Surveys Table (Steps 1-11)
// ==========================================
export const memberSurveys = sqliteTable('member_surveys', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	projectId: text('project_id')
		.notNull()
		.references(() => projects.id, { onDelete: 'cascade' }),
	memberId: text('member_id').references(() => users.id, { onDelete: 'set null' }),
	token: text('token')
		.notNull()
		.unique()
		.$defaultFn(() => createSurveyToken()),
	stepCompleted: integer('step_completed').notNull().default(1),
	payload: text('payload', { mode: 'json' }).notNull(),
	isCertified: integer('is_certified', { mode: 'boolean' }).notNull().default(false),
	createdAt: text('created_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString())
});

// ==========================================
// 7. Capital Reserves Table (LOC Replacement)
// ==========================================
export const capitalReserves = sqliteTable('capital_reserves', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	projectId: text('project_id')
		.notNull()
		.references(() => projects.id, { onDelete: 'cascade' }),
	reserveType: text('reserve_type', { enum: RESERVE_TYPES }).notNull(),
	requiredAmount: real('required_amount').notNull(),
	allocatedAmount: real('allocated_amount').notNull().default(0.0),
	interestRate: real('interest_rate').notNull().default(0.0),
	status: text('status', { enum: RESERVE_STATUSES }).notNull().default('Pending'),
	createdAt: text('created_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString())
});

// ==========================================
// 8. Document Records Table (Presigned URLs)
// ==========================================
export const documentRecords = sqliteTable('document_records', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	organizationId: text('organization_id').references(() => organizations.id, { onDelete: 'set null' }),
	parentEntityType: text('parent_entity_type', {
		enum: ['Project', 'MemberSurvey', 'Association', 'FeasibilityAssessment']
	}).notNull(),
	parentId: text('parent_id').notNull(),
	fileName: text('file_name').notNull(),
	blobKey: text('blob_key').notNull(),
	fileType: text('file_type').notNull(),
	status: text('status', { enum: DOCUMENT_STATUSES }).notNull().default('PendingUpload'),
	createdAt: text('created_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString())
});

// ==========================================
// ==========================================
// 8b. Document Extractions Table (AI Policy & Loss-Run Audit)
// ==========================================
export const documentExtractions = sqliteTable('document_extractions', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	leadId: text('lead_id').references(() => leads.id, { onDelete: 'set null' }),
	r2Key: text('r2_key'),
	fileName: text('file_name').notNull(),
	fileType: text('file_type').notNull(),
	namedInsured: text('named_insured'),
	industrySlug: text('industry_slug').notNull().default('other'),
	jurisdiction: text('jurisdiction').notNull().default('OTHER'),
	currentCarrier: text('current_carrier'),
	policyExpirationDate: text('policy_expiration_date'),
	daysToRenewal: integer('days_to_renewal'),
	coverageLines: text('coverage_lines'), // JSON string array
	annualPremium: real('annual_premium'),
	fiveYearClaimCount: integer('five_year_claim_count'),
	fiveYearIncurredLosses: real('five_year_incurred_losses'),
	largestSingleClaim: real('largest_single_claim'),
	calculatedLossRatio: real('calculated_loss_ratio'),
	extractionConfidence: real('extraction_confidence'),
	extractionNotes: text('extraction_notes'),
	extractionRawJson: text('extraction_raw_json'),
	cohortKey: text('cohort_key').notNull(),
	brokerageOpportunity: integer('brokerage_opportunity', { mode: 'boolean' }).notNull().default(false),
	createdAt: text('created_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString())
});

// ==========================================
// 9. Audit Logs Table
// ==========================================
export const auditLogs = sqliteTable('audit_logs', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	userId: text('user_id').references(() => users.id, { onDelete: 'set null' }),
	action: text('action').notNull(),
	targetEntity: text('target_entity').notNull(),
	details: text('details', { mode: 'json' }),
	timestamp: text('timestamp')
		.notNull()
		.$defaultFn(() => new Date().toISOString())
});

// ==========================================
// 10. Phase 1: Clients, Engagements & Insurance Program Analysis
// ==========================================
export const clients = sqliteTable('clients', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	organizationId: text('organization_id').references(() => organizations.id, { onDelete: 'set null' }),
	name: text('name').notNull(),
	industrySlug: text('industry_slug').notNull().default('other'),
	jurisdiction: text('jurisdiction').notNull().default('OTHER'),
	primaryContactName: text('primary_contact_name'),
	primaryContactEmail: text('primary_contact_email'),
	createdAt: text('created_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString()),
	updatedAt: text('updated_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString())
});

export const engagements = sqliteTable('engagements', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	organizationId: text('organization_id').references(() => organizations.id, { onDelete: 'set null' }),
	clientId: text('client_id')
		.notNull()
		.references(() => clients.id, { onDelete: 'cascade' }),
	title: text('title').notNull(),
	engagementType: text('engagement_type').notNull().default('existing_program'), // 'existing_program' | 'new_program'
	newProgramSpecJson: text('new_program_spec_json'),
	status: text('status', { enum: ENGAGEMENT_STATUSES }).notNull().default('Intake'),
	leadConsultantUserId: text('lead_consultant_user_id').references(() => users.id, { onDelete: 'set null' }),
	summaryNotes: text('summary_notes'),
	createdAt: text('created_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString()),
	updatedAt: text('updated_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString())
});

export const engagementDocuments = sqliteTable('engagement_documents', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	organizationId: text('organization_id').references(() => organizations.id, { onDelete: 'set null' }),
	engagementId: text('engagement_id')
		.notNull()
		.references(() => engagements.id, { onDelete: 'cascade' }),
	documentRecordId: text('document_record_id').references(() => documentRecords.id, { onDelete: 'set null' }),
	documentCategory: text('document_category', { enum: DOCUMENT_CATEGORIES }).notNull().default('policy'),
	fileName: text('file_name').notNull(),
	fileType: text('file_type').notNull(),
	blobKey: text('blob_key').notNull(),
	pageCount: integer('page_count'),
	parseStatus: text('parse_status').notNull().default('Pending'), // 'Pending' | 'Parsed' | 'Failed'
	extractedSummary: text('extracted_summary'),
	createdAt: text('created_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString())
});

export const insurancePolicies = sqliteTable('insurance_policies', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	engagementId: text('engagement_id')
		.notNull()
		.references(() => engagements.id, { onDelete: 'cascade' }),
	sourceDocumentId: text('source_document_id').references(() => engagementDocuments.id, { onDelete: 'set null' }),
	sourcePageRef: text('source_page_ref'),
	carrierName: text('carrier_name').notNull(),
	policyNumber: text('policy_number'),
	lineOfBusiness: text('line_of_business').notNull(),
	policyPeriodStart: text('policy_period_start'),
	policyPeriodEnd: text('policy_period_end'),
	annualPremium: real('annual_premium'),
	currency: text('currency').notNull().default('USD'),
	coverageTrigger: text('coverage_trigger').notNull().default('Unknown'), // 'Occurrence' | 'ClaimsMade' | 'Unknown'
	namedInsuredsJson: text('named_insureds_json'),
	exposuresJson: text('exposures_json'),
	canonicalKey: text('canonical_key'),
	provenanceJson: text('provenance_json'),
	premiumAllocationType: text('premium_allocation_type').notNull().default('standalone'), // 'standalone' | 'package_total' | 'coverage_allocated' | 'unallocated'
	packagePolicyNumber: text('package_policy_number'),
	verificationStatus: text('verification_status', { enum: VERIFICATION_STATUSES })
		.notNull()
		.default('AI_INTERPRETATION'),
	confidence: real('confidence').notNull().default(0.8),
	createdAt: text('created_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString())
});

export const policyCoverages = sqliteTable('policy_coverages', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	policyId: text('policy_id')
		.notNull()
		.references(() => insurancePolicies.id, { onDelete: 'cascade' }),
	engagementId: text('engagement_id')
		.notNull()
		.references(() => engagements.id, { onDelete: 'cascade' }),
	sourceDocumentId: text('source_document_id').references(() => engagementDocuments.id, { onDelete: 'set null' }),
	sourcePageRef: text('source_page_ref'),
	coverageName: text('coverage_name').notNull(),
	limitAmount: real('limit_amount'),
	sublimitAmount: real('sublimit_amount'),
	deductibleAmount: real('deductible_amount'),
	sirAmount: real('sir_amount'),
	aggregateLimit: real('aggregate_limit'),
	retentionNotes: text('retention_notes'),
	verificationStatus: text('verification_status', { enum: VERIFICATION_STATUSES })
		.notNull()
		.default('AI_INTERPRETATION'),
	sourceExcerpt: text('source_excerpt')
});

export const policyProvisions = sqliteTable('policy_provisions', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	policyId: text('policy_id').references(() => insurancePolicies.id, { onDelete: 'cascade' }),
	engagementId: text('engagement_id')
		.notNull()
		.references(() => engagements.id, { onDelete: 'cascade' }),
	sourceDocumentId: text('source_document_id').references(() => engagementDocuments.id, { onDelete: 'set null' }),
	sourcePageRef: text('source_page_ref'),
	provisionType: text('provision_type', { enum: PROVISION_TYPES }).notNull(),
	title: text('title').notNull(),
	summary: text('summary').notNull(),
	impactSeverity: text('impact_severity').notNull().default('Medium'), // 'High' | 'Medium' | 'Low'
	requiresBrokerReview: integer('requires_broker_review', { mode: 'boolean' }).notNull().default(false),
	verificationStatus: text('verification_status', { enum: VERIFICATION_STATUSES })
		.notNull()
		.default('AI_INTERPRETATION'),
	sourceExcerpt: text('source_excerpt')
});

export const missingInfoRequests = sqliteTable('missing_info_requests', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	engagementId: text('engagement_id')
		.notNull()
		.references(() => engagements.id, { onDelete: 'cascade' }),
	category: text('category').notNull(),
	question: text('question').notNull(),
	rationale: text('rationale').notNull(),
	priority: text('priority').notNull().default('Required'), // 'Required' | 'Recommended' | 'Optional'
	status: text('status').notNull().default('Open'), // 'Open' | 'Answered' | 'Unavailable' | 'Dismissed'
	clientResponse: text('client_response'),
	affectedArea: text('affected_area'),
	canContinueWithout: integer('can_continue_without', { mode: 'boolean' }).notNull().default(true),
	supportingDocumentId: text('supporting_document_id').references(() => engagementDocuments.id, {
		onDelete: 'set null'
	}),
	unavailableReason: text('unavailable_reason'),
	createdAt: text('created_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString()),
	resolvedAt: text('resolved_at')
});

export const modelUsageLogs = sqliteTable('model_usage_logs', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	engagementId: text('engagement_id').references(() => engagements.id, { onDelete: 'set null' }),
	provider: text('provider').notNull(),
	model: text('model').notNull(),
	taskType: text('task_type').notNull(),
	inputTokens: integer('input_tokens').notNull().default(0),
	outputTokens: integer('output_tokens').notNull().default(0),
	latencyMs: integer('latency_ms').notNull().default(0),
	status: text('status').notNull().default('Success'),
	createdAt: text('created_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString())
});

// ==========================================
// 11. Phase 2: Independent Agent Configs, Runs, Claims & Suitability
// ==========================================
export const agentConfigs = sqliteTable('agent_configs', {
	agentId: text('agent_id').primaryKey(),
	enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
	provider: text('provider').notNull().default('openai'),
	model: text('model').notNull(),
	reasoningEffort: text('reasoning_effort'), // 'low' | 'medium' | 'high' | null
	systemPromptOverride: text('system_prompt_override'),
	promptVersion: text('prompt_version').notNull().default('v1'),
	notes: text('notes'),
	updatedByUserId: text('updated_by_user_id').references(() => users.id, { onDelete: 'set null' }),
	updatedAt: text('updated_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString())
});

export const agentRuns = sqliteTable('agent_runs', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	engagementId: text('engagement_id')
		.notNull()
		.references(() => engagements.id, { onDelete: 'cascade' }),
	workflowType: text('workflow_type').notNull(), // 'program_extraction' | 'claims_normalization' | 'preliminary_suitability' | 'full_feasibility'
	status: text('status').notNull().default('Running'), // 'Running' | 'Completed' | 'Failed' | 'Paused'
	triggeredByUserId: text('triggered_by_user_id').references(() => users.id, { onDelete: 'set null' }),
	summary: text('summary'),
	startedAt: text('started_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString()),
	completedAt: text('completed_at')
});

export const agentTasks = sqliteTable('agent_tasks', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	runId: text('run_id')
		.notNull()
		.references(() => agentRuns.id, { onDelete: 'cascade' }),
	engagementId: text('engagement_id')
		.notNull()
		.references(() => engagements.id, { onDelete: 'cascade' }),
	agentId: text('agent_id').notNull(),
	provider: text('provider').notNull(),
	model: text('model').notNull(),
	promptVersion: text('prompt_version').notNull().default('v1'),
	status: text('status').notNull().default('Running'), // 'Running' | 'Completed' | 'Failed'
	inputTokens: integer('input_tokens').notNull().default(0),
	outputTokens: integer('output_tokens').notNull().default(0),
	latencyMs: integer('latency_ms').notNull().default(0),
	outputJson: text('output_json'),
	errorMessage: text('error_message'),
	createdAt: text('created_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString())
});

export const lossRuns = sqliteTable('loss_runs', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	engagementId: text('engagement_id')
		.notNull()
		.references(() => engagements.id, { onDelete: 'cascade' }),
	sourceDocumentId: text('source_document_id').references(() => engagementDocuments.id, { onDelete: 'set null' }),
	carrierName: text('carrier_name'),
	valuationDate: text('valuation_date'),
	policyPeriodStart: text('policy_period_start'),
	policyPeriodEnd: text('policy_period_end'),
	lineOfBusiness: text('line_of_business'),
	claimCount: integer('claim_count').notNull().default(0),
	totalIncurred: real('total_incurred').notNull().default(0),
	dataQualityNotes: text('data_quality_notes'),
	createdAt: text('created_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString())
});

export const claims = sqliteTable('claims', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	lossRunId: text('loss_run_id')
		.notNull()
		.references(() => lossRuns.id, { onDelete: 'cascade' }),
	engagementId: text('engagement_id')
		.notNull()
		.references(() => engagements.id, { onDelete: 'cascade' }),
	sourceDocumentId: text('source_document_id').references(() => engagementDocuments.id, { onDelete: 'set null' }),
	sourcePageRef: text('source_page_ref'),
	claimNumber: text('claim_number'),
	policyYear: integer('policy_year'),
	lossDate: text('loss_date'),
	reportDate: text('report_date'),
	lineOfBusiness: text('line_of_business').notNull().default('Unknown'),
	originalLineOfBusiness: text('original_line_of_business'),
	duplicateStatus: text('duplicate_status').notNull().default('unique'),
	claimStatus: text('claim_status').notNull().default('Unknown'), // 'Open' | 'Closed' | 'Reopened' | 'Unknown'
	paidLoss: real('paid_loss').notNull().default(0),
	outstandingReserve: real('outstanding_reserve').notNull().default(0),
	lae: real('lae').notNull().default(0),
	incurredLoss: real('incurred_loss').notNull().default(0),
	recoveries: real('recoveries').notNull().default(0),
	deductibleAmount: real('deductible_amount'),
	exposureBasis: text('exposure_basis'),
	description: text('description'),
	sourceExcerpt: text('source_excerpt'),
	verificationStatus: text('verification_status', { enum: VERIFICATION_STATUSES })
		.notNull()
		.default('VERIFIED_PROVISION')
});

export const claimsAnalysisSnapshots = sqliteTable('claims_analysis_snapshots', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	engagementId: text('engagement_id')
		.notNull()
		.references(() => engagements.id, { onDelete: 'cascade' }),
	engineVersion: text('engine_version').notNull().default('deterministic-claims-v1'),
	totalClaims: integer('total_claims').notNull().default(0),
	openClaims: integer('open_claims').notNull().default(0),
	totalPaid: real('total_paid').notNull().default(0),
	totalReserve: real('total_reserve').notNull().default(0),
	totalLae: real('total_lae').notNull().default(0),
	totalIncurred: real('total_incurred').notNull().default(0),
	averageSeverity: real('average_severity').notNull().default(0),
	medianSeverity: real('median_severity').notNull().default(0),
	largestClaim: real('largest_claim').notNull().default(0),
	largeLossCount: integer('large_loss_count').notNull().default(0),
	largeLossThreshold: real('large_loss_threshold').notNull().default(100000),
	top3ConcentrationPct: real('top3_concentration_pct').notNull().default(0),
	historicalLossRatio: real('historical_loss_ratio'),
	yearsAnalyzed: integer('years_analyzed').notNull().default(0),
	credibilityLevel: text('credibility_level').notNull().default('Low'), // 'Low' | 'Moderate' | 'High'
	metricsJson: text('metrics_json').notNull(),
	createdAt: text('created_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString())
});

export const riskLayerAssessments = sqliteTable('risk_layer_assessments', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	engagementId: text('engagement_id')
		.notNull()
		.references(() => engagements.id, { onDelete: 'cascade' }),
	runId: text('run_id').references(() => agentRuns.id, { onDelete: 'set null' }),
	lineOfBusiness: text('line_of_business').notNull(),
	proposedLayerDescription: text('proposed_layer_description').notNull(), // e.g., "$25k - $250k per occurrence"
	attachmentPoint: real('attachment_point'),
	layerLimit: real('layer_limit'),
	aggregateCapNote: text('aggregate_cap_note'),
	suitabilityCategory: text('suitability_category', { enum: SUITABILITY_CATEGORIES }).notNull(),
	recommendedStructureHint: text('recommended_structure_hint'), // e.g., "Group Captive", "Higher Deductible", "Traditional"
	rationale: text('rationale').notNull(),
	keyRisks: text('key_risks'),
	missingDataFlags: text('missing_data_flags'),
	confidence: real('confidence').notNull().default(0.75),
	createdAt: text('created_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString())
});

export const suitabilityDecisions = sqliteTable('suitability_decisions', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	engagementId: text('engagement_id')
		.notNull()
		.references(() => engagements.id, { onDelete: 'cascade' }),
	runId: text('run_id').references(() => agentRuns.id, { onDelete: 'set null' }),
	overallRecommendation: text('overall_recommendation', { enum: SUITABILITY_CATEGORIES }).notNull(),
	executiveSummary: text('executive_summary').notNull(),
	structureComparisonNotes: text('structure_comparison_notes'),
	keyAssumptionsJson: text('key_assumptions_json'),
	unresolvedIssuesJson: text('unresolved_issues_json'),
	recommendationStructureJson: text('recommendation_structure_json'),
	studyVersion: text('study_version').notNull().default('v1'),
	decisionStatus: text('decision_status', { enum: DECISION_GATE_STATUSES })
		.notNull()
		.default('PENDING'),
	decisionRationale: text('decision_rationale'),
	decidedByUserId: text('decided_by_user_id').references(() => users.id, { onDelete: 'set null' }),
	decidedAt: text('decided_at'),
	createdAt: text('created_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString())
});

// ==========================================
// 12. Remediation: Document Findings Separation, Reconciliation & History
// ==========================================
export const extractedProgramFindings = sqliteTable('extracted_program_findings', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	engagementId: text('engagement_id')
		.notNull()
		.references(() => engagements.id, { onDelete: 'cascade' }),
	sourceDocumentId: text('source_document_id')
		.notNull()
		.references(() => engagementDocuments.id, { onDelete: 'cascade' }),
	documentCategory: text('document_category').notNull(),
	provider: text('provider').notNull(),
	model: text('model').notNull(),
	pageCount: integer('page_count'),
	findingsJson: text('findings_json').notNull(),
	createdAt: text('created_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString()),
	updatedAt: text('updated_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString())
});

export const policyEndorsements = sqliteTable('policy_endorsements', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	engagementId: text('engagement_id')
		.notNull()
		.references(() => engagements.id, { onDelete: 'cascade' }),
	policyId: text('policy_id').references(() => insurancePolicies.id, { onDelete: 'set null' }),
	sourceDocumentId: text('source_document_id').references(() => engagementDocuments.id, {
		onDelete: 'set null'
	}),
	sourcePageRef: text('source_page_ref'),
	endorsementNumber: text('endorsement_number').notNull(),
	policyNumber: text('policy_number'),
	lineOfBusiness: text('line_of_business').notNull(),
	effectiveDate: text('effective_date'),
	title: text('title').notNull(),
	effectSummary: text('effect_summary').notNull(),
	modifiesField: text('modifies_field'),
	priorValue: real('prior_value'),
	newValue: real('new_value'),
	sourceExcerpt: text('source_excerpt'),
	appliedToCanonical: integer('applied_to_canonical', { mode: 'boolean' }).notNull().default(false),
	createdAt: text('created_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString())
});

export const reconciliationConflicts = sqliteTable('reconciliation_conflicts', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	engagementId: text('engagement_id')
		.notNull()
		.references(() => engagements.id, { onDelete: 'cascade' }),
	conflictType: text('conflict_type').notNull(),
	lineOfBusiness: text('line_of_business'),
	policyNumber: text('policy_number'),
	fieldName: text('field_name').notNull(),
	authoritativeValue: text('authoritative_value'),
	authoritativeSourceDocId: text('authoritative_source_doc_id').references(
		() => engagementDocuments.id,
		{ onDelete: 'set null' }
	),
	conflictingValue: text('conflicting_value'),
	conflictingSourceDocId: text('conflicting_source_doc_id').references(
		() => engagementDocuments.id,
		{ onDelete: 'set null' }
	),
	severity: text('severity').notNull().default('High'),
	status: text('status').notNull().default('Open'),
	description: text('description').notNull(),
	resolutionNotes: text('resolution_notes'),
	createdAt: text('created_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString())
});

export const historicalPremiums = sqliteTable('historical_premiums', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	engagementId: text('engagement_id')
		.notNull()
		.references(() => engagements.id, { onDelete: 'cascade' }),
	sourceDocumentId: text('source_document_id').references(() => engagementDocuments.id, {
		onDelete: 'set null'
	}),
	sourcePageRef: text('source_page_ref'),
	policyYear: integer('policy_year').notNull(),
	lineOfBusiness: text('line_of_business').notNull(),
	originalLineOfBusiness: text('original_line_of_business'),
	premiumBasis: text('premium_basis').notNull().default('written'),
	amount: real('amount'),
	deductibleAmount: real('deductible_amount'),
	currency: text('currency').notNull().default('CAD'),
	reportingPeriod: text('reporting_period'),
	isMissing: integer('is_missing', { mode: 'boolean' }).notNull().default(false),
	createdAt: text('created_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString())
});

export const historicalExposures = sqliteTable('historical_exposures', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	engagementId: text('engagement_id')
		.notNull()
		.references(() => engagements.id, { onDelete: 'cascade' }),
	sourceDocumentId: text('source_document_id').references(() => engagementDocuments.id, {
		onDelete: 'set null'
	}),
	sourcePageRef: text('source_page_ref'),
	policyYear: integer('policy_year').notNull(),
	exposureType: text('exposure_type').notNull(),
	value: real('value'),
	unit: text('unit'),
	reportingPeriod: text('reporting_period'),
	isMissing: integer('is_missing', { mode: 'boolean' }).notNull().default(false),
	createdAt: text('created_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString())
});

export const PROFESSIONAL_REVIEW_STATUSES = [
	'NotStarted',
	'InProgress',
	'RevisionsRequested',
	'ApprovedWithQualifications',
	'Approved',
	'Invalidated',
	'Rejected'
] as const;
export type ProfessionalReviewStatus = (typeof PROFESSIONAL_REVIEW_STATUSES)[number];

export const PROFESSIONAL_ROLES = [
	'CasualtyActuary',
	'CommercialInsuranceBroker',
	'CaptiveManager',
	'LegalCounsel',
	'TaxCPA',
	'RegulatorySpecialist'
] as const;
export type ProfessionalRole = (typeof PROFESSIONAL_ROLES)[number];

export const professionalReviews = sqliteTable('professional_reviews', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	engagementId: text('engagement_id')
		.notNull()
		.references(() => engagements.id, { onDelete: 'cascade' }),
	reviewStatus: text('review_status', { enum: PROFESSIONAL_REVIEW_STATUSES })
		.notNull()
		.default('NotStarted'),
	reviewerUserId: text('reviewer_user_id').references(() => users.id, { onDelete: 'set null' }),
	reviewerName: text('reviewer_name').notNull(),
	professionalRole: text('professional_role', { enum: PROFESSIONAL_ROLES }).notNull(),
	reviewDate: text('review_date'),
	scopeOfReview: text('scope_of_review').notNull(),
	reviewedStudyVersion: text('reviewed_study_version').notNull(),
	reviewerComments: text('reviewer_comments'),
	supportingOpinionRef: text('supporting_opinion_ref'),
	invalidatedAt: text('invalidated_at'),
	invalidationReason: text('invalidation_reason'),
	createdAt: text('created_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString()),
	updatedAt: text('updated_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString())
});

// ==========================================
// 13. Workspace Activity, Risk Retention Modelling & Feasibility Architecture
// ==========================================
export const engagementActivityEvents = sqliteTable('engagement_activity_events', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	engagementId: text('engagement_id')
		.notNull()
		.references(() => engagements.id, { onDelete: 'cascade' }),
	stage: text('stage').notNull(),
	eventType: text('event_type').notNull(),
	headline: text('headline').notNull(),
	detail: text('detail'),
	severity: text('severity').notNull().default('info'), // 'info' | 'success' | 'warning' | 'action_required'
	createdAt: text('created_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString())
});

export const retentionScenarios = sqliteTable('retention_scenarios', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	engagementId: text('engagement_id')
		.notNull()
		.references(() => engagements.id, { onDelete: 'cascade' }),
	scenarioName: text('scenario_name').notNull(),
	lineOfBusiness: text('line_of_business').notNull(),
	retentionBasis: text('retention_basis').notNull().default('per_claim'), // 'per_claim' | 'per_occurrence'
	existingDeductible: real('existing_deductible').notNull().default(0),
	proposedDeductible: real('proposed_deductible').notNull().default(0),
	attachmentPoint: real('attachment_point').notNull().default(0),
	layerLimit: real('layer_limit'),
	aggregateRetentionLimit: real('aggregate_retention_limit'),
	coverageRestrictionsJson: text('coverage_restrictions_json'),
	resultJson: text('result_json').notNull(),
	dataSuitabilityStatus: text('data_suitability_status').notNull().default('SUITABLE_FOR_RETROSPECTIVE_ONLY'),
	requestedBy: text('requested_by').notNull().default('consultant'),
	createdAt: text('created_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString())
});

export const feasibilityStudies = sqliteTable('feasibility_studies', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	engagementId: text('engagement_id')
		.notNull()
		.references(() => engagements.id, { onDelete: 'cascade' }),
	studyVersion: text('study_version').notNull().default('v1'),
	currentStage: text('current_stage').notNull().default('preliminary_suitability'),
	status: text('status').notNull().default('Active'), // 'Active' | 'Paused' | 'AwaitingInput' | 'Completed'
	leadSummary: text('lead_summary'),
	createdAt: text('created_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString()),
	updatedAt: text('updated_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString())
});

export const studyAssumptions = sqliteTable('study_assumptions', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	engagementId: text('engagement_id')
		.notNull()
		.references(() => engagements.id, { onDelete: 'cascade' }),
	studyVersion: text('study_version').notNull().default('v1'),
	category: text('category').notNull(),
	title: text('title').notNull(),
	valueText: text('value_text').notNull(),
	rationale: text('rationale').notNull(),
	isMaterial: integer('is_material', { mode: 'boolean' }).notNull().default(true),
	sourceType: text('source_type').notNull().default('AI_HYPOTHESIS'),
	status: text('status').notNull().default('Proposed'), // 'Proposed' | 'ConsultantVerified' | 'ReviewerChallenged' | 'Superseded'
	createdByUserId: text('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
	updatedAt: text('updated_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString())
});

export const studyTaskNodes = sqliteTable('study_task_nodes', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	engagementId: text('engagement_id')
		.notNull()
		.references(() => engagements.id, { onDelete: 'cascade' }),
	studyId: text('study_id')
		.notNull()
		.references(() => feasibilityStudies.id, { onDelete: 'cascade' }),
	specialistRole: text('specialist_role').notNull(),
	title: text('title').notNull(),
	status: text('status').notNull().default('Pending'), // 'Pending' | 'Ready' | 'InProgress' | 'Completed' | 'NeedsRevision' | 'Blocked'
	dependsOnJson: text('depends_on_json'),
	inputSnapshotJson: text('input_snapshot_json'),
	outputFindingJson: text('output_finding_json'),
	revisionCount: integer('revision_count').notNull().default(0),
	revisionFeedback: text('revision_feedback'),
	updatedAt: text('updated_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString())
});

// ==========================================
// 14. Autonomous Actuarial Analysis & Durable Feasibility Runs
// ==========================================
export const STUDY_RUN_STATUSES = [
	'Queued',
	'Running',
	'WaitingForClient',
	'Paused',
	'Completed',
	'Failed',
	'Cancelled'
] as const;
export type StudyRunStatus = (typeof STUDY_RUN_STATUSES)[number];

export const studyRuns = sqliteTable('study_runs', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	engagementId: text('engagement_id')
		.notNull()
		.references(() => engagements.id, { onDelete: 'cascade' }),
	studyId: text('study_id').references(() => feasibilityStudies.id, { onDelete: 'set null' }),
	engagementType: text('engagement_type').notNull().default('existing_program'),
	status: text('status', { enum: STUDY_RUN_STATUSES }).notNull().default('Queued'),
	checkpointSeq: integer('checkpoint_seq').notNull().default(0),
	iterationCount: integer('iteration_count').notNull().default(0),
	maxIterations: integer('max_iterations').notNull().default(12),
	revisionCount: integer('revision_count').notNull().default(0),
	maxRevisions: integer('max_revisions').notNull().default(3),
	spentUsd: real('spent_usd').notNull().default(0),
	budgetUsd: real('budget_usd').notNull().default(5.0),
	maxDurationSec: integer('max_duration_sec').notNull().default(900),
	currentStepLabel: text('current_step_label'),
	waitingReason: text('waiting_reason'),
	triggeredByUserId: text('triggered_by_user_id').references(() => users.id, { onDelete: 'set null' }),
	startedAt: text('started_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString()),
	lastHeartbeatAt: text('last_heartbeat_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString()),
	completedAt: text('completed_at'),
	errorMessage: text('error_message')
});

export const studyCheckpoints = sqliteTable('study_checkpoints', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	studyRunId: text('study_run_id')
		.notNull()
		.references(() => studyRuns.id, { onDelete: 'cascade' }),
	engagementId: text('engagement_id')
		.notNull()
		.references(() => engagements.id, { onDelete: 'cascade' }),
	seq: integer('seq').notNull(),
	stepKey: text('step_key').notNull(),
	idempotencyKey: text('idempotency_key').notNull(),
	status: text('status').notNull().default('Completed'),
	inputHash: text('input_hash'),
	outputJson: text('output_json'),
	durationMs: integer('duration_ms').notNull().default(0),
	costUsd: real('cost_usd').notNull().default(0),
	createdAt: text('created_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString())
});

export const researchArtifacts = sqliteTable('research_artifacts', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	engagementId: text('engagement_id')
		.notNull()
		.references(() => engagements.id, { onDelete: 'cascade' }),
	studyRunId: text('study_run_id').references(() => studyRuns.id, { onDelete: 'set null' }),
	querySanitized: text('query_sanitized').notNull(),
	sourceTitle: text('source_title').notNull(),
	sourceUrl: text('source_url').notNull(),
	publicationDate: text('publication_date'),
	retrievalDate: text('retrieval_date').notNull(),
	supportingExcerpt: text('supporting_excerpt').notNull(),
	populationBasis: text('population_basis'),
	geographicApplicability: text('geographic_applicability'),
	methodologicalLimitations: text('methodological_limitations'),
	credibilityRating: text('credibility_rating').notNull().default('Medium'),
	linkedAssumptionId: text('linked_assumption_id').references(() => studyAssumptions.id, {
		onDelete: 'set null'
	}),
	createdAt: text('created_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString())
});

export const actuarialCalculationRuns = sqliteTable('actuarial_calculation_runs', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	engagementId: text('engagement_id')
		.notNull()
		.references(() => engagements.id, { onDelete: 'cascade' }),
	studyRunId: text('study_run_id').references(() => studyRuns.id, { onDelete: 'set null' }),
	toolName: text('tool_name').notNull(),
	engineVersion: text('engine_version').notNull(),
	datasetVersion: text('dataset_version').notNull(),
	assumptionVersionsJson: text('assumption_versions_json'),
	methodology: text('methodology').notNull(),
	parametersJson: text('parameters_json').notNull(),
	randomSeed: integer('random_seed'),
	outputJson: text('output_json').notNull(),
	warningsJson: text('warnings_json'),
	limitationsJson: text('limitations_json'),
	status: text('status').notNull().default('Completed'),
	createdAt: text('created_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString())
});

export const methodologyReviews = sqliteTable('methodology_reviews', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	engagementId: text('engagement_id')
		.notNull()
		.references(() => engagements.id, { onDelete: 'cascade' }),
	studyRunId: text('study_run_id').references(() => studyRuns.id, { onDelete: 'set null' }),
	reviewerProvider: text('reviewer_provider').notNull(),
	reviewerModel: text('reviewer_model').notNull(),
	verdict: text('verdict').notNull(),
	auditDimensionsJson: text('audit_dimensions_json').notNull(),
	specificFindingsJson: text('specific_findings_json').notNull(),
	objectionsJson: text('objections_json').notNull(),
	recommendedActionsJson: text('recommended_actions_json').notNull(),
	revisionRequested: integer('revision_requested', { mode: 'boolean' }).notNull().default(false),
	createdAt: text('created_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString())
});

// ==========================================
// 15. Agent Control Centre, Versioned Configs, Testing Lab & Research Library
// ==========================================
export const AGENT_EVENT_TYPES = [
	'study_started',
	'agent_invoked',
	'task_delegated',
	'task_accepted',
	'agent_communication',
	'research_query_submitted',
	'website_retrieved',
	'evidence_registered',
	'calculation_requested',
	'calculation_completed',
	'assumption_proposed',
	'assumption_challenged',
	'finding_submitted',
	'review_objection_raised',
	'revision_requested',
	'task_retried',
	'task_completed',
	'budget_exceeded',
	'study_paused_or_resumed'
] as const;
export type AgentEventType = (typeof AGENT_EVENT_TYPES)[number];

export const AGENT_VISUAL_STATUSES = [
	'idle',
	'working',
	'researching',
	'calculating',
	'awaiting_information',
	'awaiting_review',
	'revising',
	'completed',
	'blocked',
	'failed'
] as const;
export type AgentVisualStatus = (typeof AGENT_VISUAL_STATUSES)[number];

export const agentExecutionEvents = sqliteTable('agent_execution_events', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	seq: integer('seq').notNull().default(0),
	organizationId: text('organization_id').references(() => organizations.id, { onDelete: 'set null' }),
	engagementId: text('engagement_id')
		.notNull()
		.references(() => engagements.id, { onDelete: 'cascade' }),
	studyRunId: text('study_run_id').references(() => studyRuns.id, { onDelete: 'cascade' }),
	taskId: text('task_id'),
	correlationId: text('correlation_id').notNull(),
	idempotencyKey: text('idempotency_key').notNull(),
	eventType: text('event_type', { enum: AGENT_EVENT_TYPES }).notNull(),
	fromAgent: text('from_agent').notNull(),
	toAgent: text('to_agent'),
	configVersion: text('config_version').notNull().default('v1'),
	agentStatus: text('agent_status', { enum: AGENT_VISUAL_STATUSES }).notNull().default('working'),
	summary: text('summary').notNull(),
	payloadJson: text('payload_json'),
	artifactRefsJson: text('artifact_refs_json'),
	durationMs: integer('duration_ms').notNull().default(0),
	tokensUsed: integer('tokens_used').notNull().default(0),
	costUsd: real('cost_usd').notNull().default(0),
	createdAt: text('created_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString())
});

export const agentConfigVersions = sqliteTable('agent_config_versions', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	agentId: text('agent_id').notNull(),
	versionNumber: integer('version_number').notNull(),
	versionLabel: text('version_label').notNull(),
	status: text('status').notNull().default('Draft'), // 'Draft' | 'Published' | 'Archived'
	description: text('description').notNull(),
	systemInstructions: text('system_instructions').notNull(),
	primaryProvider: text('primary_provider').notNull().default('openai'),
	primaryModel: text('primary_model').notNull(),
	fallbackModelsJson: text('fallback_models_json').notNull().default('[]'),
	reasoningEffort: text('reasoning_effort').default('high'),
	executionMode: text('execution_mode').notNull().default('cloud'), // 'local' | 'cloud' | 'hybrid'
	authorizedResearchToolsJson: text('authorized_research_tools_json').notNull().default('[]'),
	authorizedCalculationToolsJson: text('authorized_calculation_tools_json').notNull().default('[]'),
	knowledgeLibraryAccess: integer('knowledge_library_access', { mode: 'boolean' })
		.notNull()
		.default(true),
	maxIterations: integer('max_iterations').notNull().default(8),
	maxDurationSec: integer('max_duration_sec').notNull().default(300),
	maxTokens: integer('max_tokens').notNull().default(16000),
	budgetUsd: real('budget_usd').notNull().default(2.5),
	reviewRequirements: text('review_requirements'),
	escalationRules: text('escalation_rules'),
	outputContractNotes: text('output_contract_notes'),
	createdByUserId: text('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
	publishedByUserId: text('published_by_user_id').references(() => users.id, { onDelete: 'set null' }),
	publishedAt: text('published_at'),
	createdAt: text('created_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString())
});

export const studyPinnedAgentVersions = sqliteTable('study_pinned_agent_versions', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	studyRunId: text('study_run_id')
		.notNull()
		.references(() => studyRuns.id, { onDelete: 'cascade' }),
	agentId: text('agent_id').notNull(),
	configVersionId: text('config_version_id')
		.notNull()
		.references(() => agentConfigVersions.id, { onDelete: 'restrict' }),
	versionLabel: text('version_label').notNull(),
	pinnedAt: text('pinned_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString())
});

export const agentLabRuns = sqliteTable('agent_lab_runs', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	agentId: text('agent_id').notNull(),
	configVersionId: text('config_version_id').references(() => agentConfigVersions.id, {
		onDelete: 'set null'
	}),
	datasetLabel: text('dataset_label').notNull(),
	provider: text('provider').notNull(),
	model: text('model').notNull(),
	reasoningEffort: text('reasoning_effort'),
	draftInstructions: text('draft_instructions').notNull(),
	inputSnapshotJson: text('input_snapshot_json').notNull(),
	outputJson: text('output_json'),
	toolCallsJson: text('tool_calls_json'),
	evaluationJson: text('evaluation_json'),
	status: text('status').notNull().default('Completed'),
	errorMessage: text('error_message'),
	inputTokens: integer('input_tokens').notNull().default(0),
	outputTokens: integer('output_tokens').notNull().default(0),
	costUsd: real('cost_usd').notNull().default(0),
	durationMs: integer('duration_ms').notNull().default(0),
	triggeredByUserId: text('triggered_by_user_id').references(() => users.id, { onDelete: 'set null' }),
	createdAt: text('created_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString())
});

export const researchQueryCache = sqliteTable('research_query_cache', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	cacheKey: text('cache_key').notNull().unique(),
	toolName: text('tool_name').notNull(),
	agentId: text('agent_id').notNull(),
	engagementId: text('engagement_id').references(() => engagements.id, { onDelete: 'set null' }),
	studyRunId: text('study_run_id').references(() => studyRuns.id, { onDelete: 'set null' }),
	sanitizedQueryOrUrl: text('sanitized_query_or_url').notNull(),
	provider: text('provider').notNull(),
	status: text('status').notNull().default('Success'), // 'Success' | 'Rejected' | 'Failed'
	duplicateHit: integer('duplicate_hit', { mode: 'boolean' }).notNull().default(false),
	rejectionReason: text('rejection_reason'),
	resultJson: text('result_json').notNull(),
	costUsd: real('cost_usd').notNull().default(0),
	durationMs: integer('duration_ms').notNull().default(0),
	createdAt: text('created_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString())
});

export const insuranceKnowledgeLibrary = sqliteTable('insurance_knowledge_library', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	sourceTitle: text('source_title').notNull(),
	sourceUrl: text('source_url').notNull(),
	publisher: text('publisher'),
	publicationDate: text('publication_date'),
	retrievalDate: text('retrieval_date').notNull(),
	excerptsJson: text('excerpts_json').notNull().default('[]'),
	insuranceCategory: text('insurance_category').notNull(),
	riskCategory: text('risk_category').notNull(),
	jurisdiction: text('jurisdiction').notNull().default('North America'),
	populationBasis: text('population_basis'),
	methodologicalLimitations: text('methodological_limitations'),
	credibilityRating: text('credibility_rating').notNull().default('Medium'),
	dataUsePermissions: text('data_use_permissions').notNull().default('Public / Permitted Reference'),
	relatedAssumptionsJson: text('related_assumptions_json').notNull().default('[]'),
	originatingTaskId: text('originating_task_id'),
	verificationStatus: text('verification_status').notNull().default('Pending'), // 'Pending' | 'Approved' | 'NeedsCorrection' | 'Archived'
	versionNumber: integer('version_number').notNull().default(1),
	freshnessReviewDue: text('freshness_review_due'),
	reviewedByUserId: text('reviewed_by_user_id').references(() => users.id, { onDelete: 'set null' }),
	createdAt: text('created_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString()),
	updatedAt: text('updated_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString())
});

// ==========================================
// Relations Definitions
// ==========================================
export const usersRelations = relations(users, ({ many }) => ({
	sessions: many(sessions),
	memberSurveys: many(memberSurveys),
	auditLogs: many(auditLogs)
}));

export const sessionsRelations = relations(sessions, ({ one }) => ({
	user: one(users, {
		fields: [sessions.userId],
		references: [users.id]
	})
}));

export const associationsRelations = relations(associations, ({ many }) => ({
	projects: many(projects)
}));

export const projectsRelations = relations(projects, ({ one, many }) => ({
	association: one(associations, {
		fields: [projects.associationId],
		references: [associations.id]
	}),
	memberSurveys: many(memberSurveys),
	capitalReserves: many(capitalReserves)
}));

export const memberSurveysRelations = relations(memberSurveys, ({ one }) => ({
	project: one(projects, {
		fields: [memberSurveys.projectId],
		references: [projects.id]
	}),
	member: one(users, {
		fields: [memberSurveys.memberId],
		references: [users.id]
	})
}));

export const capitalReservesRelations = relations(capitalReserves, ({ one }) => ({
	project: one(projects, {
		fields: [capitalReserves.projectId],
		references: [projects.id]
	})
}));

export const auditLogsRelations = relations(auditLogs, ({ one }) => ({
	user: one(users, {
		fields: [auditLogs.userId],
		references: [users.id]
	})
}));

// Inferred TypeScript Types
export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;

export type Session = typeof sessions.$inferSelect;
export type NewSession = typeof sessions.$inferInsert;

export type Association = typeof associations.$inferSelect;
export type NewAssociation = typeof associations.$inferInsert;

export type Project = typeof projects.$inferSelect;
export type NewProject = typeof projects.$inferInsert;

export type FeasibilityAssessment = typeof feasibilityAssessments.$inferSelect;
export type NewFeasibilityAssessment = typeof feasibilityAssessments.$inferInsert;

export type MemberSurvey = typeof memberSurveys.$inferSelect;
export type NewMemberSurvey = typeof memberSurveys.$inferInsert;

export type CapitalReserve = typeof capitalReserves.$inferSelect;
export type NewCapitalReserve = typeof capitalReserves.$inferInsert;

export type DocumentRecord = typeof documentRecords.$inferSelect;
export type NewDocumentRecord = typeof documentRecords.$inferInsert;

export type AuditLog = typeof auditLogs.$inferSelect;
export type NewAuditLog = typeof auditLogs.$inferInsert;

export type Lead = typeof leads.$inferSelect;
export type NewLead = typeof leads.$inferInsert;

export type MemberProspect = typeof memberProspects.$inferSelect;
export type NewMemberProspect = typeof memberProspects.$inferInsert;

export type FunnelEvent = typeof funnelEvents.$inferSelect;
export type NewFunnelEvent = typeof funnelEvents.$inferInsert;

export type DocumentExtraction = typeof documentExtractions.$inferSelect;
export type NewDocumentExtraction = typeof documentExtractions.$inferInsert;

export type Organization = typeof organizations.$inferSelect;
export type NewOrganization = typeof organizations.$inferInsert;

export const clientsRelations = relations(clients, ({ many }) => ({
	engagements: many(engagements)
}));

export const engagementsRelations = relations(engagements, ({ one, many }) => ({
	client: one(clients, {
		fields: [engagements.clientId],
		references: [clients.id]
	}),
	documents: many(engagementDocuments),
	policies: many(insurancePolicies),
	coverages: many(policyCoverages),
	provisions: many(policyProvisions),
	missingInfoRequests: many(missingInfoRequests),
	lossRuns: many(lossRuns),
	claims: many(claims),
	claimsSnapshots: many(claimsAnalysisSnapshots),
	riskLayerAssessments: many(riskLayerAssessments),
	suitabilityDecisions: many(suitabilityDecisions),
	agentRuns: many(agentRuns),
	extractedFindings: many(extractedProgramFindings),
	endorsements: many(policyEndorsements),
	reconciliationConflicts: many(reconciliationConflicts),
	historicalPremiums: many(historicalPremiums),
	historicalExposures: many(historicalExposures),
	professionalReviews: many(professionalReviews),
	activityEvents: many(engagementActivityEvents),
	retentionScenarios: many(retentionScenarios),
	feasibilityStudies: many(feasibilityStudies),
	studyAssumptions: many(studyAssumptions),
	studyTaskNodes: many(studyTaskNodes),
	studyRuns: many(studyRuns),
	studyCheckpoints: many(studyCheckpoints),
	researchArtifacts: many(researchArtifacts),
	actuarialCalculationRuns: many(actuarialCalculationRuns),
	methodologyReviews: many(methodologyReviews),
	executionEvents: many(agentExecutionEvents)
}));

export const insurancePoliciesRelations = relations(insurancePolicies, ({ one, many }) => ({
	engagement: one(engagements, {
		fields: [insurancePolicies.engagementId],
		references: [engagements.id]
	}),
	coverages: many(policyCoverages),
	provisions: many(policyProvisions)
}));

export const policyCoveragesRelations = relations(policyCoverages, ({ one }) => ({
	policy: one(insurancePolicies, {
		fields: [policyCoverages.policyId],
		references: [insurancePolicies.id]
	}),
	engagement: one(engagements, {
		fields: [policyCoverages.engagementId],
		references: [engagements.id]
	})
}));

export const policyProvisionsRelations = relations(policyProvisions, ({ one }) => ({
	policy: one(insurancePolicies, {
		fields: [policyProvisions.policyId],
		references: [insurancePolicies.id]
	}),
	engagement: one(engagements, {
		fields: [policyProvisions.engagementId],
		references: [engagements.id]
	})
}));

export const engagementDocumentsRelations = relations(engagementDocuments, ({ one }) => ({
	engagement: one(engagements, {
		fields: [engagementDocuments.engagementId],
		references: [engagements.id]
	})
}));

export const missingInfoRequestsRelations = relations(missingInfoRequests, ({ one }) => ({
	engagement: one(engagements, {
		fields: [missingInfoRequests.engagementId],
		references: [engagements.id]
	})
}));

export const lossRunsRelations = relations(lossRuns, ({ one }) => ({
	engagement: one(engagements, {
		fields: [lossRuns.engagementId],
		references: [engagements.id]
	})
}));

export const claimsRelations = relations(claims, ({ one }) => ({
	engagement: one(engagements, {
		fields: [claims.engagementId],
		references: [engagements.id]
	})
}));

export const claimsAnalysisSnapshotsRelations = relations(claimsAnalysisSnapshots, ({ one }) => ({
	engagement: one(engagements, {
		fields: [claimsAnalysisSnapshots.engagementId],
		references: [engagements.id]
	})
}));

export const riskLayerAssessmentsRelations = relations(riskLayerAssessments, ({ one }) => ({
	engagement: one(engagements, {
		fields: [riskLayerAssessments.engagementId],
		references: [engagements.id]
	})
}));

export const suitabilityDecisionsRelations = relations(suitabilityDecisions, ({ one }) => ({
	engagement: one(engagements, {
		fields: [suitabilityDecisions.engagementId],
		references: [engagements.id]
	})
}));

export const agentRunsRelations = relations(agentRuns, ({ one }) => ({
	engagement: one(engagements, {
		fields: [agentRuns.engagementId],
		references: [engagements.id]
	})
}));

export const extractedProgramFindingsRelations = relations(extractedProgramFindings, ({ one }) => ({
	engagement: one(engagements, {
		fields: [extractedProgramFindings.engagementId],
		references: [engagements.id]
	})
}));

export const policyEndorsementsRelations = relations(policyEndorsements, ({ one }) => ({
	engagement: one(engagements, {
		fields: [policyEndorsements.engagementId],
		references: [engagements.id]
	})
}));

export const reconciliationConflictsRelations = relations(reconciliationConflicts, ({ one }) => ({
	engagement: one(engagements, {
		fields: [reconciliationConflicts.engagementId],
		references: [engagements.id]
	})
}));

export const historicalPremiumsRelations = relations(historicalPremiums, ({ one }) => ({
	engagement: one(engagements, {
		fields: [historicalPremiums.engagementId],
		references: [engagements.id]
	})
}));

export const historicalExposuresRelations = relations(historicalExposures, ({ one }) => ({
	engagement: one(engagements, {
		fields: [historicalExposures.engagementId],
		references: [engagements.id]
	})
}));

export const professionalReviewsRelations = relations(professionalReviews, ({ one }) => ({
	engagement: one(engagements, {
		fields: [professionalReviews.engagementId],
		references: [engagements.id]
	})
}));

export const engagementActivityEventsRelations = relations(engagementActivityEvents, ({ one }) => ({
	engagement: one(engagements, {
		fields: [engagementActivityEvents.engagementId],
		references: [engagements.id]
	})
}));

export const retentionScenariosRelations = relations(retentionScenarios, ({ one }) => ({
	engagement: one(engagements, {
		fields: [retentionScenarios.engagementId],
		references: [engagements.id]
	})
}));

export const feasibilityStudiesRelations = relations(feasibilityStudies, ({ one }) => ({
	engagement: one(engagements, {
		fields: [feasibilityStudies.engagementId],
		references: [engagements.id]
	})
}));

export const studyAssumptionsRelations = relations(studyAssumptions, ({ one }) => ({
	engagement: one(engagements, {
		fields: [studyAssumptions.engagementId],
		references: [engagements.id]
	})
}));

export const studyTaskNodesRelations = relations(studyTaskNodes, ({ one }) => ({
	engagement: one(engagements, {
		fields: [studyTaskNodes.engagementId],
		references: [engagements.id]
	})
}));

export const studyRunsRelations = relations(studyRuns, ({ one, many }) => ({
	engagement: one(engagements, {
		fields: [studyRuns.engagementId],
		references: [engagements.id]
	}),
	checkpoints: many(studyCheckpoints)
}));

export const studyCheckpointsRelations = relations(studyCheckpoints, ({ one }) => ({
	studyRun: one(studyRuns, {
		fields: [studyCheckpoints.studyRunId],
		references: [studyRuns.id]
	}),
	engagement: one(engagements, {
		fields: [studyCheckpoints.engagementId],
		references: [engagements.id]
	})
}));

export const researchArtifactsRelations = relations(researchArtifacts, ({ one }) => ({
	engagement: one(engagements, {
		fields: [researchArtifacts.engagementId],
		references: [engagements.id]
	})
}));

export const actuarialCalculationRunsRelations = relations(actuarialCalculationRuns, ({ one }) => ({
	engagement: one(engagements, {
		fields: [actuarialCalculationRuns.engagementId],
		references: [engagements.id]
	})
}));

export const methodologyReviewsRelations = relations(methodologyReviews, ({ one }) => ({
	engagement: one(engagements, {
		fields: [methodologyReviews.engagementId],
		references: [engagements.id]
	})
}));

export const agentExecutionEventsRelations = relations(agentExecutionEvents, ({ one }) => ({
	engagement: one(engagements, {
		fields: [agentExecutionEvents.engagementId],
		references: [engagements.id]
	})
}));

export type OrganizationMembership = typeof organizationMemberships.$inferSelect;
export type NewOrganizationMembership = typeof organizationMemberships.$inferInsert;

export type Client = typeof clients.$inferSelect;
export type NewClient = typeof clients.$inferInsert;

export type Engagement = typeof engagements.$inferSelect;
export type NewEngagement = typeof engagements.$inferInsert;

export type EngagementDocument = typeof engagementDocuments.$inferSelect;
export type NewEngagementDocument = typeof engagementDocuments.$inferInsert;

export type InsurancePolicy = typeof insurancePolicies.$inferSelect;
export type NewInsurancePolicy = typeof insurancePolicies.$inferInsert;

export type PolicyCoverage = typeof policyCoverages.$inferSelect;
export type NewPolicyCoverage = typeof policyCoverages.$inferInsert;

export type PolicyProvision = typeof policyProvisions.$inferSelect;
export type NewPolicyProvision = typeof policyProvisions.$inferInsert;

export type MissingInfoRequest = typeof missingInfoRequests.$inferSelect;
export type NewMissingInfoRequest = typeof missingInfoRequests.$inferInsert;

export type ModelUsageLog = typeof modelUsageLogs.$inferSelect;
export type NewModelUsageLog = typeof modelUsageLogs.$inferInsert;

export type AgentConfigRow = typeof agentConfigs.$inferSelect;
export type AgentRun = typeof agentRuns.$inferSelect;
export type AgentTask = typeof agentTasks.$inferSelect;
export type LossRun = typeof lossRuns.$inferSelect;
export type ClaimRecord = typeof claims.$inferSelect;
export type ClaimsAnalysisSnapshot = typeof claimsAnalysisSnapshots.$inferSelect;
export type RiskLayerAssessment = typeof riskLayerAssessments.$inferSelect;
export type SuitabilityDecision = typeof suitabilityDecisions.$inferSelect;
