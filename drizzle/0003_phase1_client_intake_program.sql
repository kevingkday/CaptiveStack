CREATE TABLE `clients` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text,
	`name` text NOT NULL,
	`industry_slug` text DEFAULT 'other' NOT NULL,
	`jurisdiction` text DEFAULT 'OTHER' NOT NULL,
	`primary_contact_name` text,
	`primary_contact_email` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `engagements` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text,
	`client_id` text NOT NULL,
	`title` text NOT NULL,
	`status` text DEFAULT 'Intake' NOT NULL,
	`lead_consultant_user_id` text,
	`summary_notes` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`lead_consultant_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `engagement_documents` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text,
	`engagement_id` text NOT NULL,
	`document_record_id` text,
	`document_category` text DEFAULT 'policy' NOT NULL,
	`file_name` text NOT NULL,
	`file_type` text NOT NULL,
	`blob_key` text NOT NULL,
	`page_count` integer,
	`parse_status` text DEFAULT 'Pending' NOT NULL,
	`extracted_summary` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`engagement_id`) REFERENCES `engagements`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`document_record_id`) REFERENCES `document_records`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `insurance_policies` (
	`id` text PRIMARY KEY NOT NULL,
	`engagement_id` text NOT NULL,
	`source_document_id` text,
	`source_page_ref` text,
	`carrier_name` text NOT NULL,
	`policy_number` text,
	`line_of_business` text NOT NULL,
	`policy_period_start` text,
	`policy_period_end` text,
	`annual_premium` real,
	`currency` text DEFAULT 'USD' NOT NULL,
	`coverage_trigger` text DEFAULT 'Unknown' NOT NULL,
	`named_insureds_json` text,
	`exposures_json` text,
	`verification_status` text DEFAULT 'AI_INTERPRETATION' NOT NULL,
	`confidence` real DEFAULT 0.8 NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`engagement_id`) REFERENCES `engagements`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_document_id`) REFERENCES `engagement_documents`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `policy_coverages` (
	`id` text PRIMARY KEY NOT NULL,
	`policy_id` text NOT NULL,
	`engagement_id` text NOT NULL,
	`source_document_id` text,
	`source_page_ref` text,
	`coverage_name` text NOT NULL,
	`limit_amount` real,
	`sublimit_amount` real,
	`deductible_amount` real,
	`sir_amount` real,
	`aggregate_limit` real,
	`retention_notes` text,
	`verification_status` text DEFAULT 'AI_INTERPRETATION' NOT NULL,
	`source_excerpt` text,
	FOREIGN KEY (`policy_id`) REFERENCES `insurance_policies`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`engagement_id`) REFERENCES `engagements`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_document_id`) REFERENCES `engagement_documents`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `policy_provisions` (
	`id` text PRIMARY KEY NOT NULL,
	`policy_id` text,
	`engagement_id` text NOT NULL,
	`source_document_id` text,
	`source_page_ref` text,
	`provision_type` text NOT NULL,
	`title` text NOT NULL,
	`summary` text NOT NULL,
	`impact_severity` text DEFAULT 'Medium' NOT NULL,
	`requires_broker_review` integer DEFAULT 0 NOT NULL,
	`verification_status` text DEFAULT 'AI_INTERPRETATION' NOT NULL,
	`source_excerpt` text,
	FOREIGN KEY (`policy_id`) REFERENCES `insurance_policies`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`engagement_id`) REFERENCES `engagements`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_document_id`) REFERENCES `engagement_documents`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `missing_info_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`engagement_id` text NOT NULL,
	`category` text NOT NULL,
	`question` text NOT NULL,
	`rationale` text NOT NULL,
	`priority` text DEFAULT 'Required' NOT NULL,
	`status` text DEFAULT 'Open' NOT NULL,
	`client_response` text,
	`created_at` text NOT NULL,
	`resolved_at` text,
	FOREIGN KEY (`engagement_id`) REFERENCES `engagements`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `model_usage_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`engagement_id` text,
	`provider` text NOT NULL,
	`model` text NOT NULL,
	`task_type` text NOT NULL,
	`input_tokens` integer DEFAULT 0 NOT NULL,
	`output_tokens` integer DEFAULT 0 NOT NULL,
	`latency_ms` integer DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'Success' NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`engagement_id`) REFERENCES `engagements`(`id`) ON UPDATE no action ON DELETE set null
);
