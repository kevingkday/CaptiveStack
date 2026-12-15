-- Phase 1-5 Migration: Package Policy Allocation, Separated Recommendations,
-- Human-Readable Activity Events, Retention Modelling Scenarios,
-- Persistent Feasibility Study State, and Review Invalidation Audit Trail.

ALTER TABLE `insurance_policies` ADD COLUMN `premium_allocation_type` text NOT NULL DEFAULT 'standalone';
ALTER TABLE `insurance_policies` ADD COLUMN `package_policy_number` text;

ALTER TABLE `suitability_decisions` ADD COLUMN `recommendation_structure_json` text;
ALTER TABLE `suitability_decisions` ADD COLUMN `study_version` text NOT NULL DEFAULT 'v1';

ALTER TABLE `missing_info_requests` ADD COLUMN `affected_area` text;
ALTER TABLE `missing_info_requests` ADD COLUMN `can_continue_without` integer NOT NULL DEFAULT 1;
ALTER TABLE `missing_info_requests` ADD COLUMN `supporting_document_id` text REFERENCES `engagement_documents`(`id`) ON DELETE SET NULL;
ALTER TABLE `missing_info_requests` ADD COLUMN `unavailable_reason` text;

ALTER TABLE `professional_reviews` ADD COLUMN `invalidated_at` text;
ALTER TABLE `professional_reviews` ADD COLUMN `invalidation_reason` text;

CREATE TABLE IF NOT EXISTS `engagement_activity_events` (
	`id` text PRIMARY KEY NOT NULL,
	`engagement_id` text NOT NULL REFERENCES `engagements`(`id`) ON DELETE CASCADE,
	`stage` text NOT NULL,
	`event_type` text NOT NULL,
	`headline` text NOT NULL,
	`detail` text,
	`severity` text NOT NULL DEFAULT 'info',
	`created_at` text NOT NULL
);

CREATE TABLE IF NOT EXISTS `retention_scenarios` (
	`id` text PRIMARY KEY NOT NULL,
	`engagement_id` text NOT NULL REFERENCES `engagements`(`id`) ON DELETE CASCADE,
	`scenario_name` text NOT NULL,
	`line_of_business` text NOT NULL,
	`retention_basis` text NOT NULL DEFAULT 'per_claim',
	`existing_deductible` real NOT NULL DEFAULT 0,
	`proposed_deductible` real NOT NULL DEFAULT 0,
	`attachment_point` real NOT NULL DEFAULT 0,
	`layer_limit` real,
	`aggregate_retention_limit` real,
	`coverage_restrictions_json` text,
	`result_json` text NOT NULL,
	`data_suitability_status` text NOT NULL DEFAULT 'SUITABLE_FOR_RETROSPECTIVE_ONLY',
	`requested_by` text NOT NULL DEFAULT 'consultant',
	`created_at` text NOT NULL
);

CREATE TABLE IF NOT EXISTS `feasibility_studies` (
	`id` text PRIMARY KEY NOT NULL,
	`engagement_id` text NOT NULL REFERENCES `engagements`(`id`) ON DELETE CASCADE,
	`study_version` text NOT NULL DEFAULT 'v1',
	`current_stage` text NOT NULL DEFAULT 'preliminary_suitability',
	`status` text NOT NULL DEFAULT 'Active',
	`lead_summary` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);

CREATE TABLE IF NOT EXISTS `study_assumptions` (
	`id` text PRIMARY KEY NOT NULL,
	`engagement_id` text NOT NULL REFERENCES `engagements`(`id`) ON DELETE CASCADE,
	`study_version` text NOT NULL DEFAULT 'v1',
	`category` text NOT NULL,
	`title` text NOT NULL,
	`value_text` text NOT NULL,
	`rationale` text NOT NULL,
	`is_material` integer NOT NULL DEFAULT 1,
	`source_type` text NOT NULL DEFAULT 'AI_HYPOTHESIS',
	`status` text NOT NULL DEFAULT 'Proposed',
	`created_by_user_id` text REFERENCES `users`(`id`) ON DELETE SET NULL,
	`updated_at` text NOT NULL
);

CREATE TABLE IF NOT EXISTS `study_task_nodes` (
	`id` text PRIMARY KEY NOT NULL,
	`engagement_id` text NOT NULL REFERENCES `engagements`(`id`) ON DELETE CASCADE,
	`study_id` text NOT NULL REFERENCES `feasibility_studies`(`id`) ON DELETE CASCADE,
	`specialist_role` text NOT NULL,
	`title` text NOT NULL,
	`status` text NOT NULL DEFAULT 'Pending',
	`depends_on_json` text,
	`input_snapshot_json` text,
	`output_finding_json` text,
	`revision_count` integer NOT NULL DEFAULT 0,
	`revision_feedback` text,
	`updated_at` text NOT NULL
);
