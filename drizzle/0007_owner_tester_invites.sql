CREATE TABLE `tester_invites` (`id` text PRIMARY KEY NOT NULL,`token_hash` text NOT NULL,`campaign` text NOT NULL,`issued_by` text NOT NULL,`redeem_by` text NOT NULL,`redeemed_at` text,`redeemed_profile_id` text,`access_expires_at` text,`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,FOREIGN KEY (`redeemed_profile_id`) REFERENCES `profiles`(`id`) ON UPDATE no action ON DELETE set null);
--> statement-breakpoint
CREATE UNIQUE INDEX `tester_invites_token_hash_unique` ON `tester_invites` (`token_hash`);--> statement-breakpoint
CREATE INDEX `tester_invites_campaign_idx` ON `tester_invites` (`campaign`);
