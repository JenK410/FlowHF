-- Dedicated sandbox-billing QA identity. This grant selects Stripe test mode
-- only; it does not grant Flow+ access or owner/admin privileges.
INSERT INTO `access_grants` (
	`id`,
	`profile_id`,
	`kind`,
	`note`,
	`expires_at`,
	`created_by`,
	`updated_at`
)
SELECT
	'5e394ab5-d768-452f-aa36-505b1a537f3b',
	`id`,
	'qa_payment',
	'Dedicated FlowHF sandbox payment lifecycle QA account',
	NULL,
	'8da2ca26-cef0-4da8-8e33-0a2d885c212f',
	CURRENT_TIMESTAMP
FROM `profiles`
WHERE lower(`verified_email`) = 'qa-payment-01@flowhf.com'
ON CONFLICT (`profile_id`, `kind`) DO UPDATE SET
	`note` = excluded.`note`,
	`expires_at` = NULL,
	`created_by` = excluded.`created_by`,
	`updated_at` = CURRENT_TIMESTAMP;
