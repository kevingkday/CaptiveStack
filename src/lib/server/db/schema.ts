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
	status: text('status').notNull().default('Open'), // 'Open' | 'Answered' | 'Dismissed'
	clientResponse: text('client_response'),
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
	claimStatus: text('claim_status').notNull().default('Unknown'), // 'Open' | 'Closed' | 'Reopened' | 'Unknown'
	paidLoss: real('paid_loss').notNull().default(0),
	outstandingReserve: real('outstanding_reserve').notNull().default(0),
	lae: real('lae').notNull().default(0),
	incurredLoss: real('incurred_loss').notNull().default(0),
	recoveries: real('recoveries').notNull().default(0),
	deductibleAmount: real('deductible_amount'),
	exposureBasis: text('exposure_basis'),
	description: text('description'),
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
	agentRuns: many(agentRuns)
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
	})
}));

export const policyProvisionsRelations = relations(policyProvisions, ({ one }) => ({
	policy: one(insurancePolicies, {
		fields: [policyProvisions.policyId],
		references: [insurancePolicies.id]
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
