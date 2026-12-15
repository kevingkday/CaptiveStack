-- Migration 0005: Controlled Remediation — Document Findings Separation,
-- Engagement Reconciliation, Policy Endorsements, Conflicts, and Historical Premiums/Exposures.

ALTER TABLE `insurance_policies` ADD `canonical_key` text;
--> statement-breakpoint
ALTER TABLE `insurance_policies` ADD `provenance_json` text;
--> statement-breakpoint
ALTER TABLE `claims` ADD `original_line_of_business` text;
--> statement-breakpoint
ALTER TABLE `claims` ADD `duplicate_status` text DEFAULT 'unique' NOT NULL;
--> statement-breakpoint
ALTER TABLE `claims` ADD `source_excerpt` text;
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS `extracted_program_findings` (
	`id` text PRIMARY KEY NOT NULL,
	`engagement_id` text NOT NULL,
	`source_document_id` text NOT NULL,
	`document_category` text NOT NULL,
	`provider` text NOT NULL,
	`model` text NOT NULL,
	`page_count` integer,
	`findings_json` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`engagement_id`) REFERENCES `engagements`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_document_id`) REFERENCES `engagement_documents`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS `policy_endorsements` (
	`id` text PRIMARY KEY NOT NULL,
	`engagement_id` text NOT NULL,
	`policy_id` text,
	`source_document_id` text,
	`source_page_ref` text,
	`endorsement_number` text NOT NULL,
	`policy_number` text,
	`line_of_business` text NOT NULL,
	`effective_date` text,
	`title` text NOT NULL,
	`effect_summary` text NOT NULL,
	`modifies_field` text,
	`prior_value` real,
	`new_value` real,
	`source_excerpt` text,
	`applied_to_canonical` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`engagement_id`) REFERENCES `engagements`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`policy_id`) REFERENCES `insurance_policies`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`source_document_id`) REFERENCES `engagement_documents`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS `reconciliation_conflicts` (
	`id` text PRIMARY KEY NOT NULL,
	`engagement_id` text NOT NULL,
	`conflict_type` text NOT NULL,
	`line_of_business` text,
	`policy_number` text,
	`field_name` text NOT NULL,
	`authoritative_value` text,
	`authoritative_source_doc_id` text,
	`conflicting_value` text,
	`conflicting_source_doc_id` text,
	`severity` text DEFAULT 'High' NOT NULL,
	`status` text DEFAULT 'Open' NOT NULL,
	`description` text NOT NULL,
	`resolution_notes` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`engagement_id`) REFERENCES `engagements`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`authoritative_source_doc_id`) REFERENCES `engagement_documents`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`conflicting_source_doc_id`) REFERENCES `engagement_documents`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS `historical_premiums` (
	`id` text PRIMARY KEY NOT NULL,
	`engagement_id` text NOT NULL,
	`source_document_id` text,
	`source_page_ref` text,
	`policy_year` integer NOT NULL,
	`line_of_business` text NOT NULL,
	`original_line_of_business` text,
	`premium_basis` text DEFAULT 'written' NOT NULL,
	`amount` real,
	`deductible_amount` real,
	`currency` text DEFAULT 'CAD' NOT NULL,
	`reporting_period` text,
	`is_missing` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`engagement_id`) REFERENCES `engagements`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_document_id`) REFERENCES `engagement_documents`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS `historical_exposures` (
	`id` text PRIMARY KEY NOT NULL,
	`engagement_id` text NOT NULL,
	`source_document_id` text,
	`source_page_ref` text,
	`policy_year` integer NOT NULL,
	`exposure_type` text NOT NULL,
	`value` real,
	`unit` text,
	`reporting_period` text,
	`is_missing` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`engagement_id`) REFERENCES `engagements`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_document_id`) REFERENCES `engagement_documents`(`id`) ON UPDATE no action ON DELETE set null
);
