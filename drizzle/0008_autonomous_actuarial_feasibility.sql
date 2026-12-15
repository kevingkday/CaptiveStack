-- Phase 1-9 Autonomous Actuarial Analysis & Prospective Feasibility Modelling Migration
-- Adds: engagement pathways (existing_program | new_program), professional credential fields,
-- durable study_runs & study_checkpoints, external research_artifacts, reproducible
-- actuarial_calculation_runs, and independent methodology_reviews.

ALTER TABLE `engagements` ADD COLUMN `engagement_type` text NOT NULL DEFAULT 'existing_program';
ALTER TABLE `engagements` ADD COLUMN `new_program_spec_json` text;

ALTER TABLE `users` ADD COLUMN `professional_credentials` text;
ALTER TABLE `users` ADD COLUMN `credential_verified` integer NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS `study_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`engagement_id` text NOT NULL REFERENCES `engagements`(`id`) ON DELETE CASCADE,
	`study_id` text REFERENCES `feasibility_studies`(`id`) ON DELETE SET NULL,
	`engagement_type` text NOT NULL DEFAULT 'existing_program',
	`status` text NOT NULL DEFAULT 'Queued',
	`checkpoint_seq` integer NOT NULL DEFAULT 0,
	`iteration_count` integer NOT NULL DEFAULT 0,
	`max_iterations` integer NOT NULL DEFAULT 12,
	`revision_count` integer NOT NULL DEFAULT 0,
	`max_revisions` integer NOT NULL DEFAULT 3,
	`spent_usd` real NOT NULL DEFAULT 0,
	`budget_usd` real NOT NULL DEFAULT 5.0,
	`max_duration_sec` integer NOT NULL DEFAULT 900,
	`current_step_label` text,
	`waiting_reason` text,
	`triggered_by_user_id` text REFERENCES `users`(`id`) ON DELETE SET NULL,
	`started_at` text NOT NULL,
	`last_heartbeat_at` text NOT NULL,
	`completed_at` text,
	`error_message` text
);

CREATE TABLE IF NOT EXISTS `study_checkpoints` (
	`id` text PRIMARY KEY NOT NULL,
	`study_run_id` text NOT NULL REFERENCES `study_runs`(`id`) ON DELETE CASCADE,
	`engagement_id` text NOT NULL REFERENCES `engagements`(`id`) ON DELETE CASCADE,
	`seq` integer NOT NULL,
	`step_key` text NOT NULL,
	`idempotency_key` text NOT NULL,
	`status` text NOT NULL DEFAULT 'Completed',
	`input_hash` text,
	`output_json` text,
	`duration_ms` integer NOT NULL DEFAULT 0,
	`cost_usd` real NOT NULL DEFAULT 0,
	`created_at` text NOT NULL
);

CREATE TABLE IF NOT EXISTS `research_artifacts` (
	`id` text PRIMARY KEY NOT NULL,
	`engagement_id` text NOT NULL REFERENCES `engagements`(`id`) ON DELETE CASCADE,
	`study_run_id` text REFERENCES `study_runs`(`id`) ON DELETE SET NULL,
	`query_sanitized` text NOT NULL,
	`source_title` text NOT NULL,
	`source_url` text NOT NULL,
	`publication_date` text,
	`retrieval_date` text NOT NULL,
	`supporting_excerpt` text NOT NULL,
	`population_basis` text,
	`geographic_applicability` text,
	`methodological_limitations` text,
	`credibility_rating` text NOT NULL DEFAULT 'Medium',
	`linked_assumption_id` text REFERENCES `study_assumptions`(`id`) ON DELETE SET NULL,
	`created_at` text NOT NULL
);

CREATE TABLE IF NOT EXISTS `actuarial_calculation_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`engagement_id` text NOT NULL REFERENCES `engagements`(`id`) ON DELETE CASCADE,
	`study_run_id` text REFERENCES `study_runs`(`id`) ON DELETE SET NULL,
	`tool_name` text NOT NULL,
	`engine_version` text NOT NULL,
	`dataset_version` text NOT NULL,
	`assumption_versions_json` text,
	`methodology` text NOT NULL,
	`parameters_json` text NOT NULL,
	`random_seed` integer,
	`output_json` text NOT NULL,
	`warnings_json` text,
	`limitations_json` text,
	`status` text NOT NULL DEFAULT 'Completed',
	`created_at` text NOT NULL
);

CREATE TABLE IF NOT EXISTS `methodology_reviews` (
	`id` text PRIMARY KEY NOT NULL,
	`engagement_id` text NOT NULL REFERENCES `engagements`(`id`) ON DELETE CASCADE,
	`study_run_id` text REFERENCES `study_runs`(`id`) ON DELETE SET NULL,
	`reviewer_provider` text NOT NULL,
	`reviewer_model` text NOT NULL,
	`verdict` text NOT NULL,
	`audit_dimensions_json` text NOT NULL,
	`specific_findings_json` text NOT NULL,
	`objections_json` text NOT NULL,
	`recommended_actions_json` text NOT NULL,
	`revision_requested` integer NOT NULL DEFAULT 0,
	`created_at` text NOT NULL
);
