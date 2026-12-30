ALTER TABLE `grinders` ADD `offset_mode` varchar(10) DEFAULT 'learned' NOT NULL;--> statement-breakpoint
ALTER TABLE `grinders` ADD `offset_value` decimal(6,2);