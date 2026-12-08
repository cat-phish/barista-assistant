# Unreleased Changes (Agent Reference Draft)

> Agents append user-visible changes here during PRs and `testing` promotions so
> the author can write the public root `CHANGELOG.md` in their own voice.

## Unreleased
- (2026-12-07) Recap AI summaries written automatically are now queued: a recap notification can arrive while its recap still shows "Writing the summary…".
- (2026-12-07) Resting-bean reminders can no longer be sent twice when two checks run at once.
- (2026-12-07) Your Year in Coffee now counts a brew made early on 1 January in time zones far ahead of UTC (such as UTC+14).
- (2026-12-07) Server database dumps are named to the second (`barista-db-YYYY-MM-DD-HHmmssZ.sql.gz`) and stop after `BACKUP_DUMP_TIMEOUT_MS` (default 30 minutes).
- (2026-12-07) `GET /health` also checks Redis; the frontend and worker containers have healthchecks.
- (2026-12-06) Initial project scaffold.
