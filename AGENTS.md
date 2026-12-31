# Coffee Brew Journal PWA - Agent Instructions

## The Stack (npm workspaces monorepo)

- **Frontend (`/frontend`):** Vue 3 (`<script setup lang="ts">`), Vite, Pinia,
  Vue Router, `vite-plugin-pwa`.
- **Backend (`/backend`):** Node.js, TypeScript, Express, Drizzle ORM,
  `mysql2`.
- **Worker (`/worker`):** Node.js, TypeScript, Redis, BullMQ, OpenAI/LLM SDK
  (Structured Outputs).
- **Shared (`/shared`, package `@barista/shared`):** Drizzle schema
  (`@barista/shared/schema`) and BullMQ job contracts (`@barista/shared/jobs`)
  used by backend and worker. Built with `tsc -b`; backend and worker reference
  it as a TypeScript project, so their `npm run build` builds it first.
- **Database & Infrastructure:** MariaDB and Redis via root
  `docker-compose.yml`.

## Development Rules

1. **Spec First (Progressive Disclosure):** Before writing code for a feature,
   read the corresponding specification file. Do not deviate from defined
   schemas or contracts without asking:
   - Database models & migrations: read `docs/schema.md`.
   - API routes, public menu & LLM worker jobs: read `docs/api/README.md`
     (conventions + a § → file index), then only the section file(s) you
     need, e.g. `docs/api/drinks.md` for §5c. Update those files when a
     contract changes, and cite `docs/api/<file>.md §N` in code comments.
   - PWA config, mobile viewport & pour-over timer UI: read
     `docs/timer_architecture.md`.
   - Planned features and ideas: read `BACKLOG.md` when asked to review
     or pick upcoming work, and update it when plans change. Entries are
     in the format and sections the rules at the top of the file give. Never renumber or reuse an ID.
     Run `python3 scripts/spec.py lint` after editing it.
2. **Small Diffs:** Implement one feature or route at a time. Plan your steps
   before writing code and avoid massive multi-file refactors.
3. **TypeScript Strict:** Use strict mode. Define proper interfaces for all API
   payloads and infer types from Drizzle schemas where possible. No `any`
   types.
4. **Verification:** Never assume code works.
   - Backend/Worker: run `npx tsc --noEmit` or `npm run build` in the
     respective folder to verify compilation.
   - Frontend: run `npm run build` in `/frontend` to verify Vite compiles.
   - Run `npm test` at the repo root. It first type-checks the frontend,
     backend and worker tests (`typecheck:tests`), which vitest alone
     doesn't. Needs the db and redis containers up; first time only:
     `npm run test:db:create`.
   - Run `npm run lint` (Biome and the file-size check
     `scripts/loc_ratchet.py`); CI runs it too.
     Tests use `coffee_journal_test` and Redis db 1, never the real data.
     Add or update tests with every API or worker change.
5. **No Secrets:** Never commit `.env` files or hardcode API keys/passwords.
   Always use `process.env`.
   - Commits are scanned by a gitleaks pre-commit hook (`.githooks/pre-commit`,
     rules in `.gitleaks.toml`; `npm install` enables it). Never bypass it
     with `--no-verify`. If it flags something, remove the secret; for a
     genuine false positive, ask before adding an allowlist entry.
6. **Hideable and repeatable fields:** a new optional field on the brew,
   bean or recipe forms gets an entry in `frontend/src/lib/fields.ts` and a
   `show('<key>')` in its form (`docs/api/workspaces.md` §2, "Field
   visibility"). A new **brew** field also goes in `REPEAT_FOR_FIELD`
   (`frontend/src/lib/repeatBrew.ts`) as a Repeat option, `'always'` or
   `'result'` (`docs/api/auth.md` §1 repeatKeeps). The type and a test
   fail until it's there.
7. **Confirming major actions:** an action that can't be undone, or that
   affects other things or other people, confirms in a dialog with a red
   action button and an **"I understand"** checkbox that must be ticked
   before the button works (the pattern in `DeleteDialog.vue`). The
   actions that have it, and those deliberately without it, are under
   "Major action" in `docs/glossary.md`. When building or changing an
   action that seems to qualify, **ask the user before adding the
   checkbox** to it; don't add it unasked.
8. **Backups cover every table:** a new table is either in a workspace
   backup or left out on purpose, and a top-level one needs an import match
   key (`docs/api/backup.md` §2b). `backup.test.ts` and
   `list-import.test.ts` fail until it's decided.
9. **What the AI sees stays in step:** a field added to or removed from
   the analysis context (`worker/src/context.ts`) is either always sent or
   switchable under Settings → AI, decided in the same change, as
   `docs/api/llm-contract.md` §9 "What the AI sees" describes;
   `worker/tests/aiDetails.test.ts` doesn't typecheck until it's
   classified. Ask the user which it should be when it isn't obvious.
   Those switches tune the analysis and suggestions only: AI chat
   attachments go in full (§9e).
10. **Required and optional fields:** only a required field gets the red
    asterisk after its label (`<span class="req" aria-hidden="true">*</span>`,
    with `aria-required` on the field). An optional field carries no note:
    no "(optional)" tag and no "Optional" in its hint.
11. **Tests before pushing `testing`:** `testing` is what the test server
    pulls, so run `npm test` at the repo root on the `dev` commit first, and
    push `testing` only once every suite passes. If a local suite fails,
    fix it on a branch off `dev` before pushing. Each push that changes app
    code adds a section to `docs/testing-checklist.md` in that `dev`
    commit (`.githooks/pre-push` checks this). Merging into `main`,
    tagging and the What's new entry follow that file's steps. Never write
    release notes unasked; a `testing` push gets none.
12. **Every table column sorts:** a column added to a list table (a view's
    `TABLE`) gets a sort column in its header and the Sort by dropdown.
    `useTableColumns` (`frontend/src/lib/tableColumns.ts`) won't compile
    until it's there.
13. **"Only mine" stays out of the filters and starts on:** a list or page
    that can show only the signed-in person's own records has an **Only
    mine** checkbox, on by default, outside any folded Filters panel
    (`FilterBar.vue`). A Clear/Reset filters button leaves it as it is. In
    the URL it's written only when off (`mine=0`), as Insights
    (`useStats.ts`), the Journal (`lib/journalFilters.ts`) and the chat
    attach picker do. Exception: Repeat a brew (its quick buttons and
    "Pick a brew…") only ever shows your own brews, with no checkbox.
14. **AI buttons only with a model:** anything that asks the AI (a button,
    a tab, a section such as Suggest parameters, Write summary, Fill in
    with AI, the Chat tab, a "Preview what's sent" link) shows only when
    the workspace has a model configured: gate it on `useAiAvailable()`
    (`frontend/src/composables/useAiAvailable.ts`), hiding it rather than
    disabling it, along with text that promises an AI result. A setting
    that only tunes an AI feature (like Settings → Recaps' AI summary
    column) hides with it.
15. **The Yearly tab and Your Year in Coffee count alike:** a figure
    added to, changed in or removed from `frontend/src/lib/recap.ts` or
    `shared/src/yearInCoffee.ts` changes in both in the same change, with
    `YEAR_FIGURES_VERSION` bumped (`docs/api/recaps.md` §11c).
    `frontend/src/lib/yearInCoffee.parity.test.ts` fails until they match.
16. **Days and times follow the workspace's time zone:** anything that
    turns a stored timestamp into a day, a time of day or "today" (a
    period's bounds, a recap, a streak, a reminder, a roast age, when an
    experiment finished, …) uses the workspace's `timeZone`
    (`docs/api/workspaces.md` §2), else the server's `BREW_TIMEZONE`, else
    UTC: in the worker `workspaceZone` / `settingsZone`
    (`worker/src/zone.ts`) with `localBrewDate` (`worker/src/localDate.ts`).
    Never slice a UTC ISO string for a day. Two things come first: a brew's
    own `utcOffsetMinutes` (where it was logged), and a member's own
    `timeZone` for what's only theirs (their recap notifications, auth.md
    §1). A date range queried in UTC is widened by a day either side and
    then filtered by the local day, as `periodContext.ts` does. New code
    gets a test with a zone far from UTC.
17. **Quick rating carries every rating control:** any tasting or rating
    buttons added to a brew (star rating, drink rating, taste attributes,
    flavor wheel, or any future scoring buttons in `BrewFields.vue`) must
    also be added to the inline "Rate this brew" quick-rating form on
    `frontend/src/views/JournalEntryView.vue` (where rate-later
    notifications land, `docs/api/notifications.md` §1b), sent in
    `saveRating()`, and shown in the journal entry's details card —
    respecting Settings → Fields (`useFieldVisibility`) the same way as
    `BrewFields.vue`. Exception: the quick taste buttons
    (`QuickTastes.vue`) are only on easy mode's rating form
    (`EasyRating.vue`, `docs/specs/features/F-EASY-MODE.md`); the details
    card still shows what was picked.
18. **Local plans live in `.plans/`:** store working plans that aren't
    product-level `BACKLOG.md` items (e.g. cleanup/refactoring
    sprints, multi-PR execution playbooks, temporary migration checklists)
    in the gitignored `.plans/` directory. When asked to write or read a
    local plan, use `.plans/<name>.md` and update its checklist items as
    work completes.
