CREATE TABLE `access_grants` (
	`id` text PRIMARY KEY NOT NULL,
	`profile_id` text NOT NULL,
	`kind` text NOT NULL,
	`note` text,
	`expires_at` text,
	`created_by` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`profile_id`) REFERENCES `profiles`(`id`) ON UPDATE no action ON DELETE cascade
);
CREATE UNIQUE INDEX `access_grants_profile_kind_unique` ON `access_grants` (`profile_id`,`kind`);
CREATE INDEX `access_grants_profile_idx` ON `access_grants` (`profile_id`);
ALTER TABLE `subscriptions` ADD `billing_mode` text DEFAULT 'live' NOT NULL;
