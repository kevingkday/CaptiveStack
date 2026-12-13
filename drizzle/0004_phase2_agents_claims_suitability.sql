CREATE TABLE `agent_configs` (
	`agent_id` text PRIMARY KEY NOT NULL,
	`enabled` integer DEFAULT 1 NOT NULL,
	`provider` text DEFAULT 'openai' NOT NULL,
	`model` text NOT NULL,
	`reasoning_effort` text,
	`system_prompt_override` text,
	`prompt_version` text DEFAULT 'v1' NOT NULL,
	`notes` text,
	`updated_by_user_id` text,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`updated_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `agent_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`engagement_id` text NOT NULL,
	`workflow_type` text NOT NULL,
	`status` text DEFAULT 'Running' NOT NULL,
	`triggered_by_user_id` text,
	`summary` text,
	`started_at` text NOT NULL,
	`completed_at` text,
	FOREIGN KEY (`engagement_id`) REFERENCES `engagements`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`triggered_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `agent_tasks` (
	`id` text PRIMARY KEY NOT NULL,
	`run_id` text NOT NULL,
	`engagement_id` text NOT NULL,
	`agent_id` text NOT NULL,
	`provider` text NOT NULL,
	`model` text NOT NULL,
	`prompt_version` text DEFAULT 'v1' NOT NULL,
	`status` text DEFAULT 'Running' NOT NULL,
	`input_tokens` integer DEFAULT 0 NOT NULL,
	`output_tokens` integer DEFAULT 0 NOT NULL,
	`latency_ms` integer DEFAULT 0 NOT NULL,
	`output_json` text,
	`error_message` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`run_id`) REFERENCES `agent_runs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`engagement_id`) REFERENCES `engagements`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `loss_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`engagement_id` text NOT NULL,
	`source_document_id` text,
	`carrier_name` text,
	`valuation_date` text,
	`policy_period_start` text,
	`policy_period_end` text,
	`line_of_business` text,
	`claim_count` integer DEFAULT 0 NOT NULL,
	`total_incurred` real DEFAULT 0 NOT NULL,
	`data_quality_notes` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`engagement_id`) REFERENCES `engagements`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_document_id`) REFERENCES `engagement_documents`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `claims` (
	`id` text PRIMARY KEY NOT NULL,
	`loss_run_id` text NOT NULL,
	`engagement_id` text NOT NULL,
	`source_document_id` text,
	`source_page_ref` text,
	`claim_number` text,
	`policy_year` integer,
	`loss_date` text,
	`report_date` text,
	`line_of_business` text DEFAULT 'Unknown' NOT NULL,
	`claim_status` text DEFAULT 'Unknown' NOT NULL,
	`paid_loss` real DEFAULT 0 NOT NULL,
	`outstanding_reserve` real DEFAULT 0 NOT NULL,
	`lae` real DEFAULT 0 NOT NULL,
	`incurred_loss` real DEFAULT 0 NOT NULL,
	`recoveries` real DEFAULT 0 NOT NULL,
	`deductible_amount` real,
	`exposure_basis` text,
	`description` text,
	`verification_status` text DEFAULT 'VERIFIED_PROVISION' NOT NULL,
	FOREIGN KEY (`loss_run_id`) REFERENCES `loss_runs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`engagement_id`) REFERENCES `engagements`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_document_id`) REFERENCES `engagement_documents`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `claims_analysis_snapshots` (
	`id` text PRIMARY KEY NOT NULL,
	`engagement_id` text NOT NULL,
	`engine_version` text DEFAULT 'deterministic-claims-v1' NOT NULL,
	`total_claims` integer DEFAULT 0 NOT NULL,
	`open_claims` integer DEFAULT 0 NOT NULL,
	`total_paid` real DEFAULT 0 NOT NULL,
	`total_reserve` real DEFAULT 0 NOT NULL,
	`total_lae` real DEFAULT 0 NOT NULL,
	`total_incurred` real DEFAULT 0 NOT NULL,
	`average_severity` real DEFAULT 0 NOT NULL,
	`median_severity` real DEFAULT 0 NOT NULL,
	`largest_claim` real DEFAULT 0 NOT NULL,
	`large_loss_count` integer DEFAULT 0 NOT NULL,
	`large_loss_threshold` real DEFAULT 100000 NOT NULL,
	`top3_concentration_pct` real DEFAULT 0 NOT NULL,
	`historical_loss_ratio` real,
	`years_analyzed` integer DEFAULT 0 NOT NULL,
	`credibility_level` text DEFAULT 'Low' NOT NULL,
	`metrics_json` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`engagement_id`) REFERENCES `engagements`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `risk_layer_assessments` (
	`id` text PRIMARY KEY NOT NULL,
	`engagement_id` text NOT NULL,
	`run_id` text,
	`line_of_business` text NOT NULL,
	`proposed_layer_description` text NOT NULL,
	`attachment_point` real,
	`layer_limit` real,
	`aggregate_cap_note` text,
	`suitability_category` text NOT NULL,
	`recommended_structure_hint` text,
	`rationale` text NOT NULL,
	`key_risks` text,
	`missing_data_flags` text,
	`confidence` real DEFAULT 0.75 NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`engagement_id`) REFERENCES `engagements`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`run_id`) REFERENCES `agent_runs`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `suitability_decisions` (
	`id` text PRIMARY KEY NOT NULL,
	`engagement_id` text NOT NULL,
	`run_id` text,
	`overall_recommendation` text NOT NULL,
	`executive_summary` text NOT NULL,
	`structure_comparison_notes` text,
	`key_assumptions_json` text,
	`unresolved_issues_json` text,
	`decision_status` text DEFAULT 'PENDING' NOT NULL,
	`decision_rationale` text,
	`decided_by_user_id` text,
	`decided_at` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`engagement_id`) REFERENCES `engagements`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`run_id`) REFERENCES `agent_runs`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`decided_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
