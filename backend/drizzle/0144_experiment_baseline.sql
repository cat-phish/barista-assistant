ALTER TABLE `experiments` ADD `grinder_id` varchar(36);--> statement-breakpoint
ALTER TABLE `experiments` ADD `base_temp_c` decimal(4,1);--> statement-breakpoint
ALTER TABLE `experiments` ADD `base_ratio` decimal(4,1);--> statement-breakpoint
ALTER TABLE `experiments` ADD `base_dose_grams` decimal(6,1);--> statement-breakpoint
ALTER TABLE `experiments` ADD `base_grind_setting` decimal(6,2);--> statement-breakpoint
ALTER TABLE `experiments` ADD `base_water_profile_id` varchar(36);--> statement-breakpoint
ALTER TABLE `experiments` ADD `variation_of_id` varchar(36);--> statement-breakpoint
ALTER TABLE `experiments` ADD CONSTRAINT `experiments_grinder_id_grinders_id_fk` FOREIGN KEY (`grinder_id`) REFERENCES `grinders`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `experiments` ADD CONSTRAINT `experiments_base_water_profile_id_water_profiles_id_fk` FOREIGN KEY (`base_water_profile_id`) REFERENCES `water_profiles`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `experiments` ADD CONSTRAINT `experiments_variation_of_id_experiments_id_fk` FOREIGN KEY (`variation_of_id`) REFERENCES `experiments`(`id`) ON DELETE set null ON UPDATE no action;