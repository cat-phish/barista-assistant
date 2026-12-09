-- Saved AI requests from before redaction can hold personal text. The API
-- already hides them (docs/api/analysis.md §8c); this deletes them.
UPDATE `llm_analyses` SET `request` = NULL WHERE `request` IS NOT NULL AND NOT COALESCE(JSON_EXTRACT(`request`, '$.redactionVersion') = 1, FALSE);
--> statement-breakpoint
UPDATE `parameter_suggestions` SET `request` = NULL WHERE `request` IS NOT NULL AND NOT COALESCE(JSON_EXTRACT(`request`, '$.redactionVersion') = 1, FALSE);
