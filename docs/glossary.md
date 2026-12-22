# Glossary

Plain definitions of domain terms used across code, APIs, specs, and UI.
Keep code identifiers and user-facing labels aligned with these names.

| Term | Meaning | Code / Table Name | Notes |
|---|---|---|---|
| *(Term)* | *(Plain definition a junior dev can follow)* | *(identifier)* | *(What it is NOT)* |
| Container | A jar, canister or bag type that beans are kept in, with its empty weight. Example: "Fellow Atmos 1.2 L, 386 g". | `containers` | Managed in Settings → Containers. |
| Inventory round | One pass on the **Do inventory** page over every bean that isn't archived, to bring stock back in step with the scale. Use **List** or **One at a time** to weigh, mark **Matches**, or skip each bean. **Finish** saves them all at once. Switching views keeps the same entries. Leaving with entries asks before discarding them. | `POST /inventory`; `beans.lastCountedAt` | A count saves remaining grams, the container, and the last counted date. |
| First-time setup | A short, skippable wizard after creating a workspace: tick your brewers, name your grinder, and get one starter recipe per brewer. Can be run again from Settings → Data. | `SetupView.vue` at `/setup`, `lib/setup.ts`; `POST /api/workspaces/:workspaceId/setup` | Not a backup restore, and not the always-seeded lists (prep tools, brew problems, processes, styles, methods). |
| Starter recipe | A generic recipe the first-time setup adds for a brewer you ticked, e.g. "V60, 15 g to 250 g". An ordinary recipe once added. | `backend/src/starter/starter.json` | Not a named, credited recipe (those are B-093). |
| Named recipe | A well-known recipe the first-time setup can add, credited to its author in its name, e.g. "4:6 method (Tetsu Kasuya), 20 g to 300 g". Only its numbers come from the author; step labels are our own. An ordinary recipe once added. | `backend/src/starter/starter.json` (planned, B-093) | Not a starter recipe (the generic one per brewer), and not endorsed by the author. |
| Release | A merge of `testing` into `main`, tagged with its semver version (`v0.1.0`; minor bump for features, patch bump for fixes only). The version is also in the root `package.json`. | git tags on `main` | Not a push of `testing`, which gets no version or notes. Releases before `v0.1.0` were tagged by date (`2026.12.01`); those tags stay as history. |
| What's new entry | The short, hand-approved list of user-visible changes for one release: one sentence per change, no links. Shown once per person in a dismissible card, and always on Settings → What's new. | `shared/src/whatsNew.ts` (`WHATS_NEW`) | Not the testing checklist, whose items are steps for testers. |
| Seen marker | The newest release version a person has seen in What's new, stored in their preferences. `''` means none seen yet. Entries newer than it show in the card. | `preferences.whatsNewSeen` | Per person, not per device. |
| Account settings export | A file with what belongs to a person across all workspaces (preferences, own AI prompt, notification channels without their secrets), downloaded and imported under Settings → Account. | planned, B-052 | Not a workspace backup, which holds the workspace's data and each member's per-workspace Insights charts and research. |
