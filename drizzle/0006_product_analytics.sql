CREATE TABLE `product_events` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`anonymous_id` text,
	`profile_id` text,
	`environment` text DEFAULT 'production' NOT NULL,
	`acquisition_source` text,
	`campaign` text,
	`device_class` text,
	`app_version` text NOT NULL,
	`metadata_json` text,
	`occurred_at` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`profile_id`) REFERENCES `profiles`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `product_events_name_time_idx` ON `product_events` (`name`,`occurred_at`);
--> statement-breakpoint
CREATE INDEX `product_events_profile_time_idx` ON `product_events` (`profile_id`,`occurred_at`);
--> statement-breakpoint
CREATE INDEX `product_events_anonymous_time_idx` ON `product_events` (`anonymous_id`,`occurred_at`);
--> statement-breakpoint
CREATE INDEX `product_events_source_time_idx` ON `product_events` (`acquisition_source`,`occurred_at`);
