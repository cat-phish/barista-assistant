ALTER TABLE `grinders` ADD `dial_style` varchar(10) DEFAULT 'plain' NOT NULL;--> statement-breakpoint
ALTER TABLE `grinders` ADD `clicks_per_turn` int;--> statement-breakpoint
ALTER TABLE `grinders` ADD `numbers_per_turn` int;--> statement-breakpoint
ALTER TABLE `grinders` ADD `clicks_per_number` int;--> statement-breakpoint
ALTER TABLE `grinders` ADD `numbers_backwards` boolean DEFAULT false NOT NULL;