# Unreleased Changes (Agent Reference Draft)

> Agents append user-visible changes here during PRs and `testing` promotions so
> the author can write the public root `CHANGELOG.md` in their own voice.

## Unreleased
- (2026-12-08) Insights → Beans: Flavors by bean is now a chart card like the others, with a bar chart of one bean's top flavors and a Bean picker.
- (2026-12-07) Saved AI request details are shown and exported only when the worker recorded that private text was redacted. Older analysis and suggestion results stay in history.
- (2026-12-07) Chats and recap summaries can be requested when the SQL pool is busy. Photo cleanup preserves newly uploaded photos and photos added to a chat during cleanup.
- (2026-12-07) If Redis is slow to acknowledge an AI job, the server checks the job ID before refunding a charge or allowing an immediate retry.
- (2026-12-07) Recap AI summaries written automatically are now queued: a recap notification can arrive while its recap still shows "Writing the summary…".
- (2026-12-07) Resting-bean reminders can no longer be sent twice when two checks run at once.
- (2026-12-07) Your Year in Coffee now counts a brew made early on 1 January in time zones far ahead of UTC (such as UTC+14).
- (2026-12-07) Server database dumps are named to the second (`barista-db-YYYY-MM-DD-HHmmssZ.sql.gz`) and stop after `BACKUP_DUMP_TIMEOUT_MS` (default 30 minutes).
- (2026-12-07) `GET /health` also checks Redis; the frontend and worker containers have healthchecks.
- (2026-12-06) Initial project scaffold.
