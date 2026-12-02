-- Suggest parameters' Only mine (docs/api/analysis.md §8b): new requests default to the asker's own
-- brews; earlier ones keep everyone's, as they were made.
ALTER TABLE `parameter_suggestions` ADD COLUMN IF NOT EXISTS `only_mine` boolean DEFAULT false NOT NULL;
