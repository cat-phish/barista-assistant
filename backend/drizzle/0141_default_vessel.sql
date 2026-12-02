ALTER TABLE `brewers` ADD `default_vessel_id` varchar(36);--> statement-breakpoint
ALTER TABLE `recipes` ADD `default_vessel_id` varchar(36);--> statement-breakpoint
ALTER TABLE `brewers` ADD CONSTRAINT `brewers_default_vessel_id_vessels_id_fk` FOREIGN KEY (`default_vessel_id`) REFERENCES `vessels`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `recipes` ADD CONSTRAINT `recipes_default_vessel_id_vessels_id_fk` FOREIGN KEY (`default_vessel_id`) REFERENCES `vessels`(`id`) ON DELETE set null ON UPDATE no action;