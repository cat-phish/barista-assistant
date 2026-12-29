-- Each step temp says for itself whether it follows the recipe's target
-- (docs/api/recipes.md §5). Where the whole recipe did, its steps' temps become
-- the difference from the target; everywhere else they stay fixed.
ALTER TABLE `recipe_steps` ADD `temp_offset_c` decimal(5,2);--> statement-breakpoint
ALTER TABLE `recipe_steps` ADD `kettle_offset_c` decimal(5,2);--> statement-breakpoint
UPDATE `recipe_steps` `s`
JOIN `recipes` `r` ON `r`.`id` = `s`.`recipe_id`
SET `s`.`temp_offset_c` = `s`.`target_temp_c` - `r`.`target_temp_c`, `s`.`kettle_offset_c` = `s`.`kettle_set_c` - `r`.`target_temp_c`
WHERE `r`.`step_temps_follow_brew` = 1 AND `r`.`target_temp_c` IS NOT NULL;
--> statement-breakpoint
-- Apart from the above: a joined UPDATE's assignments run in no promised order.
UPDATE `recipe_steps` SET `target_temp_c` = NULL WHERE `temp_offset_c` IS NOT NULL;
--> statement-breakpoint
UPDATE `recipe_steps` SET `kettle_set_c` = NULL WHERE `kettle_offset_c` IS NOT NULL;
--> statement-breakpoint
ALTER TABLE `recipes` DROP COLUMN `step_temps_follow_brew`;
