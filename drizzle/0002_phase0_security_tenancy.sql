CREATE TABLE `organizations` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`organization_type` text DEFAULT 'business' NOT NULL,
	`industry_slug` text,
	`jurisdiction` text,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `organization_memberships` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`user_id` text NOT NULL,
	`membership_role` text DEFAULT 'member' NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `org_memberships_org_user_unique` ON `organization_memberships` (`organization_id`, `user_id`);
--> statement-breakpoint
ALTER TABLE `users` ADD `organization_id` text REFERENCES `organizations`(`id`) ON DELETE set null;
--> statement-breakpoint
ALTER TABLE `associations` ADD `organization_id` text REFERENCES `organizations`(`id`) ON DELETE set null;
--> statement-breakpoint
ALTER TABLE `projects` ADD `organization_id` text REFERENCES `organizations`(`id`) ON DELETE set null;
--> statement-breakpoint
ALTER TABLE `document_records` ADD `organization_id` text REFERENCES `organizations`(`id`) ON DELETE set null;
