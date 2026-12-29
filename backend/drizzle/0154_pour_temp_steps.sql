-- Pour temp only on steps that pour (docs/api/recipes.md §5). On the others it
-- moves to an empty "set kettle to" (filter recipes only), then goes.
UPDATE `recipe_steps` `s`
JOIN `recipes` `r` ON `r`.`id` = `s`.`recipe_id`
JOIN `brewers` `b` ON `b`.`id` = `r`.`brewer_id`
SET `s`.`kettle_set_c` = `s`.`target_temp_c`
WHERE `s`.`step_type` IN ('prep', 'swirl', 'stir', 'wait', 'press') AND `s`.`target_temp_c` IS NOT NULL AND `s`.`kettle_set_c` IS NULL AND `b`.`kind` <> 'espresso';
--> statement-breakpoint
UPDATE `recipe_steps` SET `target_temp_c` = NULL WHERE `step_type` IN ('prep', 'swirl', 'stir', 'wait', 'press', 'soak') AND `target_temp_c` IS NOT NULL;
