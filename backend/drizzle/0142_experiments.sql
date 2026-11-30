CREATE TABLE `experiment_options` (
	`experiment_id` varchar(36) NOT NULL,
	`key` varchar(1) NOT NULL,
	`label` varchar(60) NOT NULL,
	`temp_c` decimal(4,1),
	`ratio` decimal(4,1),
	`grind_steps` int,
	`dose_grams` decimal(5,1),
	`rest_days` int,
	`recipe_id` varchar(36),
	`water_profile_id` varchar(36),
	CONSTRAINT `experiment_options_experiment_id_key_pk` PRIMARY KEY(`experiment_id`,`key`)
);
--> statement-breakpoint
CREATE TABLE `experiment_templates` (
	`id` varchar(36) NOT NULL,
	`workspace_id` varchar(36) NOT NULL,
	`name` varchar(100) NOT NULL,
	`variable` varchar(20) NOT NULL,
	`options` json NOT NULL,
	`notes` varchar(500),
	`archived_at` timestamp,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `experiment_templates_id` PRIMARY KEY(`id`),
	CONSTRAINT `experiment_templates_workspace_name_unique` UNIQUE(`workspace_id`,`name`)
);
--> statement-breakpoint
CREATE TABLE `experiments` (
	`id` varchar(36) NOT NULL,
	`workspace_id` varchar(36) NOT NULL,
	`user_id` varchar(36),
	`template_key` varchar(40),
	`template_id` varchar(36),
	`name` varchar(100) NOT NULL,
	`variable` varchar(20) NOT NULL,
	`bean_id` varchar(36),
	`brewer_id` varchar(36),
	`recipe_id` varchar(36),
	`mode` varchar(20) NOT NULL,
	`blind` boolean NOT NULL DEFAULT false,
	`status` varchar(20) NOT NULL DEFAULT 'open',
	`preferred_option` varchar(1),
	`note` text,
	`concluded_at` timestamp,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `experiments_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `brew_logs` ADD `experiment_id` varchar(36);--> statement-breakpoint
ALTER TABLE `brew_logs` ADD `experiment_option` varchar(1);--> statement-breakpoint
ALTER TABLE `brew_logs` ADD `sweetness` int;--> statement-breakpoint
ALTER TABLE `brew_logs` ADD `acidity` int;--> statement-breakpoint
ALTER TABLE `brew_logs` ADD `body` int;--> statement-breakpoint
ALTER TABLE `brew_logs` ADD `bitterness` int;--> statement-breakpoint
ALTER TABLE `brew_logs` ADD `clarity` int;--> statement-breakpoint
ALTER TABLE `experiment_options` ADD CONSTRAINT `experiment_options_experiment_id_experiments_id_fk` FOREIGN KEY (`experiment_id`) REFERENCES `experiments`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `experiment_options` ADD CONSTRAINT `experiment_options_recipe_id_recipes_id_fk` FOREIGN KEY (`recipe_id`) REFERENCES `recipes`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `experiment_options` ADD CONSTRAINT `experiment_options_water_profile_id_water_profiles_id_fk` FOREIGN KEY (`water_profile_id`) REFERENCES `water_profiles`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `experiment_templates` ADD CONSTRAINT `experiment_templates_workspace_id_workspaces_id_fk` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `experiments` ADD CONSTRAINT `experiments_workspace_id_workspaces_id_fk` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `experiments` ADD CONSTRAINT `experiments_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `experiments` ADD CONSTRAINT `experiments_template_id_experiment_templates_id_fk` FOREIGN KEY (`template_id`) REFERENCES `experiment_templates`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `experiments` ADD CONSTRAINT `experiments_bean_id_beans_id_fk` FOREIGN KEY (`bean_id`) REFERENCES `beans`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `experiments` ADD CONSTRAINT `experiments_brewer_id_brewers_id_fk` FOREIGN KEY (`brewer_id`) REFERENCES `brewers`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `experiments` ADD CONSTRAINT `experiments_recipe_id_recipes_id_fk` FOREIGN KEY (`recipe_id`) REFERENCES `recipes`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `brew_logs` ADD CONSTRAINT `brew_logs_experiment_id_experiments_id_fk` FOREIGN KEY (`experiment_id`) REFERENCES `experiments`(`id`) ON DELETE set null ON UPDATE no action;