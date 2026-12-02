-- Suggest parameters: best match (auto) and a recap of the coffee's history
-- (docs/api/analysis.md §8b).
ALTER TABLE `parameter_suggestions` ADD COLUMN IF NOT EXISTS `matches` json;--> statement-breakpoint
ALTER TABLE `parameter_suggestions` ADD COLUMN IF NOT EXISTS `recap` text;--> statement-breakpoint
-- A workspace on the old default (every bag of the coffee, this recipe) starts on best match.
UPDATE `workspaces` SET `settings` = JSON_SET(`settings`, '$.suggestSource', 'auto') WHERE JSON_UNQUOTE(JSON_EXTRACT(`settings`, '$.suggestSource')) = 'beanRecipe';
