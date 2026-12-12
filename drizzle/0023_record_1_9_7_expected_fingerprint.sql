UPDATE `release_info` SET `store_name` = 'this app''s own storage (prototype)' WHERE `id` = 1 AND `store_name` = 'Muse''s store (prototype)';
--> statement-breakpoint
UPDATE `release_info` SET `latest_version` = 'proto-wizard-1.9.7', `release_kind` = 'update', `release_note` = NULL WHERE `id` = 1;
