-- Migration 0006: Structured Professional Review Records
-- Controls actuarial, brokerage, legal, tax, and regulatory review status strictly
-- in application records (never writable by AI agents).

CREATE TABLE IF NOT EXISTS `professional_reviews` (
	`id` text PRIMARY KEY NOT NULL,
	`engagement_id` text NOT NULL,
	`review_status` text DEFAULT 'NotStarted' NOT NULL,
	`reviewer_user_id` text,
	`reviewer_name` text NOT NULL,
	`professional_role` text NOT NULL,
	`review_date` text,
	`scope_of_review` text NOT NULL,
	`reviewed_study_version` text NOT NULL,
	`reviewer_comments` text,
	`supporting_opinion_ref` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`engagement_id`) REFERENCES `engagements`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`reviewer_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
