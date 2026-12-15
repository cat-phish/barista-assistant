# Glossary

Plain definitions of domain terms used across code, APIs, specs, and UI.
Keep code identifiers and user-facing labels aligned with these names.

| Term | Meaning | Code / Table Name | Notes |
|---|---|---|---|
| *(Term)* | *(Plain definition a junior dev can follow)* | *(identifier)* | *(What it is NOT)* |
| Container | A jar, canister or bag type that beans are kept in, with its empty weight. Weighing a bean in its container gives its remaining grams. Example: "Fellow Atmos 1.2 L, 386 g". | (planned, B-090) | Not a **vessel**: vessels are what a brew is served into (cups, carafes). |
| Inventory round | A count of every bean that isn't archived, to bring stock back in step with the scale. One round per workspace is open at a time; each bean shows **Counted** once weighed or marked **Matches**, and the round can't finish until all are. | (planned, B-090) | Not a history: it only sets remaining grams; the weights aren't kept. |
| First-time setup | A short, skippable wizard after creating a workspace: tick your brewers, name your grinder, and get one starter recipe per brewer. Can be run again from Settings → Data. | `SetupView.vue` at `/setup`, `lib/setup.ts`; `POST /api/workspaces/:workspaceId/setup` | Not a backup restore, and not the always-seeded lists (prep tools, brew problems, processes, styles, methods). |
| Starter recipe | A generic recipe the first-time setup adds for a brewer you ticked, e.g. "V60, 15 g to 250 g". An ordinary recipe once added. | `backend/src/starter/starter.json` | Not a named, credited recipe (those are B-093). |
