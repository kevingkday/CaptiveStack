-- Phase 1-10 Migration: Agent Control Centre, Persistent Execution Events,
-- Immutable Agent Config Versioning, Isolated Agent Testing Laboratory,
-- Research Cache/Telemetry, and Reusable Insurance Knowledge Library.

CREATE TABLE IF NOT EXISTS `agent_execution_events` (
	`id` text PRIMARY KEY NOT NULL,
	`seq` integer NOT NULL DEFAULT 0,
	`organization_id` text REFERENCES `organizations`(`id`) ON DELETE SET NULL,
	`engagement_id` text NOT NULL REFERENCES `engagements`(`id`) ON DELETE CASCADE,
	`study_run_id` text REFERENCES `study_runs`(`id`) ON DELETE CASCADE,
	`task_id` text,
	`correlation_id` text NOT NULL,
	`idempotency_key` text NOT NULL,
	`event_type` text NOT NULL,
	`from_agent` text NOT NULL,
	`to_agent` text,
	`config_version` text NOT NULL DEFAULT 'v1',
	`agent_status` text NOT NULL DEFAULT 'working',
	`summary` text NOT NULL,
	`payload_json` text,
	`artifact_refs_json` text,
	`duration_ms` integer NOT NULL DEFAULT 0,
	`tokens_used` integer NOT NULL DEFAULT 0,
	`cost_usd` real NOT NULL DEFAULT 0,
	`created_at` text NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS `idx_agent_exec_events_idem` ON `agent_execution_events` (`engagement_id`, `idempotency_key`);
CREATE INDEX IF NOT EXISTS `idx_agent_exec_events_study_seq` ON `agent_execution_events` (`study_run_id`, `seq`);

CREATE TABLE IF NOT EXISTS `agent_config_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`agent_id` text NOT NULL,
	`version_number` integer NOT NULL,
	`version_label` text NOT NULL,
	`status` text NOT NULL DEFAULT 'Draft',
	`description` text NOT NULL,
	`system_instructions` text NOT NULL,
	`primary_provider` text NOT NULL DEFAULT 'openai',
	`primary_model` text NOT NULL,
	`fallback_models_json` text NOT NULL DEFAULT '[]',
	`reasoning_effort` text DEFAULT 'high',
	`execution_mode` text NOT NULL DEFAULT 'cloud',
	`authorized_research_tools_json` text NOT NULL DEFAULT '[]',
	`authorized_calculation_tools_json` text NOT NULL DEFAULT '[]',
	`knowledge_library_access` integer NOT NULL DEFAULT 1,
	`max_iterations` integer NOT NULL DEFAULT 8,
	`max_duration_sec` integer NOT NULL DEFAULT 300,
	`max_tokens` integer NOT NULL DEFAULT 16000,
	`budget_usd` real NOT NULL DEFAULT 2.5,
	`review_requirements` text,
	`escalation_rules` text,
	`output_contract_notes` text,
	`created_by_user_id` text REFERENCES `users`(`id`) ON DELETE SET NULL,
	`published_by_user_id` text REFERENCES `users`(`id`) ON DELETE SET NULL,
	`published_at` text,
	`created_at` text NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS `idx_agent_cfg_ver_unique` ON `agent_config_versions` (`agent_id`, `version_number`);

CREATE TABLE IF NOT EXISTS `study_pinned_agent_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`study_run_id` text NOT NULL REFERENCES `study_runs`(`id`) ON DELETE CASCADE,
	`agent_id` text NOT NULL,
	`config_version_id` text NOT NULL REFERENCES `agent_config_versions`(`id`) ON DELETE RESTRICT,
	`version_label` text NOT NULL,
	`pinned_at` text NOT NULL
);

CREATE TABLE IF NOT EXISTS `agent_lab_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`agent_id` text NOT NULL,
	`config_version_id` text REFERENCES `agent_config_versions`(`id`) ON DELETE SET NULL,
	`dataset_label` text NOT NULL,
	`provider` text NOT NULL,
	`model` text NOT NULL,
	`reasoning_effort` text,
	`draft_instructions` text NOT NULL,
	`input_snapshot_json` text NOT NULL,
	`output_json` text,
	`tool_calls_json` text,
	`evaluation_json` text,
	`status` text NOT NULL DEFAULT 'Completed',
	`error_message` text,
	`input_tokens` integer NOT NULL DEFAULT 0,
	`output_tokens` integer NOT NULL DEFAULT 0,
	`cost_usd` real NOT NULL DEFAULT 0,
	`duration_ms` integer NOT NULL DEFAULT 0,
	`triggered_by_user_id` text REFERENCES `users`(`id`) ON DELETE SET NULL,
	`created_at` text NOT NULL
);

CREATE TABLE IF NOT EXISTS `research_query_cache` (
	`id` text PRIMARY KEY NOT NULL,
	`cache_key` text NOT NULL UNIQUE,
	`tool_name` text NOT NULL,
	`agent_id` text NOT NULL,
	`engagement_id` text REFERENCES `engagements`(`id`) ON DELETE SET NULL,
	`study_run_id` text REFERENCES `study_runs`(`id`) ON DELETE SET NULL,
	`sanitized_query_or_url` text NOT NULL,
	`provider` text NOT NULL,
	`status` text NOT NULL DEFAULT 'Success',
	`duplicate_hit` integer NOT NULL DEFAULT 0,
	`rejection_reason` text,
	`result_json` text NOT NULL,
	`cost_usd` real NOT NULL DEFAULT 0,
	`duration_ms` integer NOT NULL DEFAULT 0,
	`created_at` text NOT NULL
);

CREATE TABLE IF NOT EXISTS `insurance_knowledge_library` (
	`id` text PRIMARY KEY NOT NULL,
	`source_title` text NOT NULL,
	`source_url` text NOT NULL,
	`publisher` text,
	`publication_date` text,
	`retrieval_date` text NOT NULL,
	`excerpts_json` text NOT NULL DEFAULT '[]',
	`insurance_category` text NOT NULL,
	`risk_category` text NOT NULL,
	`jurisdiction` text NOT NULL DEFAULT 'North America',
	`population_basis` text,
	`methodological_limitations` text,
	`credibility_rating` text NOT NULL DEFAULT 'Medium',
	`data_use_permissions` text NOT NULL DEFAULT 'Public / Permitted Reference',
	`related_assumptions_json` text NOT NULL DEFAULT '[]',
	`originating_task_id` text,
	`verification_status` text NOT NULL DEFAULT 'Pending',
	`version_number` integer NOT NULL DEFAULT 1,
	`freshness_review_due` text,
	`reviewed_by_user_id` text REFERENCES `users`(`id`) ON DELETE SET NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
