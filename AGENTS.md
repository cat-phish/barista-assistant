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
     `- B-<NNN> [idea|bug|debt|question] [high|medium|low] (YYYY-MM-DD, from <source>) Summary.`
     (priority optional, `medium` when missing) with detail indented beneath, under Ideas, Issues, Tech debt, Questions
     or Done (rules at the top of the file). Never renumber or reuse an ID.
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
   - Run `npm test` at the repo root (backend + worker suites). It first
     type-checks the frontend, backend and worker tests (`typecheck:tests`), which
     vitest alone doesn't. Needs the db
     and redis containers up; first time only: `npm run test:db:create`.
     Tests use `coffee_journal_test` and Redis db 1, never the real data.
     Add or update tests with every API or worker change.
5. **No Secrets:** Never commit `.env` files or hardcode API keys/passwords.
   Always use `process.env`.
   - Commits are scanned by a gitleaks pre-commit hook (`.githooks/pre-commit`,
     rules in `.gitleaks.toml`; `npm install` enables it). Never bypass it
     with `--no-verify`. If it flags something, remove the secret; for a
     genuine false positive, ask before adding an allowlist entry.
6. **Hideable and repeatable fields:** every new optional field on the
   brew, bean or recipe forms gets an entry in the field registry
   (`frontend/src/lib/fields.ts`) and a `show('<key>')` in its form, so a
   workspace can hide it under Settings → Fields (`docs/api/workspaces.md`
   §2, "Field visibility"). A new **brew** field also needs an entry in
   `REPEAT_FOR_FIELD` (`frontend/src/lib/repeatBrew.ts`): either the Repeat
   brews option that copies it (add one to `REPEAT_KEEPS` and
   `REPEAT_OPTIONS`, and apply it in `applyRepeat`), `'always'` if a repeat
   always copies it (like the prep checklist), or `'result'` if it's
   measured each time and never copied (`docs/api/auth.md` §1
   repeatKeeps). The type and a test fail until it's there.
7. **Confirming major actions:** an action that can't be undone, or that
   affects other things or other people (deleting something others use,
   deleting a workspace, leaving one, …), confirms in a dialog with a red
   action button and an **"I understand"** checkbox that must be ticked
   before the button works (the pattern in `DeleteDialog.vue`). Used today
   by: deleting anything something else uses (`DeleteDialog.vue`), deleting
   a bean with its brew history, deleting a cold brew batch with servings,
   deleting a drink category, changing the
   workspace's web address, deleting or leaving a workspace, removing a
   member, demoting yourself from owner, replacing the flavor wheel or
   going back to the built-in one, saving server chat limits that delete
   people's chats, importing account settings with chat limits that delete
   your chats, and deleting your account.
   Deliberately without it: deleting a brew log with no servings, deleting
   a serving, Batch finished (Reopen undoes it), deleting a menu section,
   abandoning a brew, and deleting things nothing uses. When building or
   changing an action that seems to qualify, **ask the user before adding
   the checkbox** to it; don't add it unasked.
8. **Backups cover every table:** a new table in the schema goes into a
   workspace backup (`BACKUP_TABLES` in `backend/src/backup.ts`, in insert
   order, with its enum and JSON columns) or is left out on purpose
   (`NOT_BACKED_UP`), per `docs/api/backup.md` §2b, and a top-level one
   needs a match key for imports (`MATCH_KEYS` in
   `backend/src/listImport.ts`). `backup.test.ts` and
   `list-import.test.ts` fail until it's decided.
9. **What the AI sees stays in step:** a field added to or removed from
   the analysis context (`worker/src/context.ts`) is either always sent or
   switchable under Settings → AI, decided in the same change: classify it
   in `worker/tests/aiDetails.test.ts` (its test typecheck fails until
   then), drop a switchable one in `toLlmInput` when its key is hidden, and
   update `docs/api/llm-contract.md` §9 "What the AI sees". A new key goes
   in `AI_DETAILS` (`@barista/shared/aiDetails`) and
   `frontend/src/lib/aiDetails.ts` with its label (a frontend test checks
   they match). Ask the user which it should be when it isn't obvious.
   Those switches tune the analysis and suggestions only: AI chat attachments
   go in full (`docs/api/llm-contract.md` §9e).
10. **Required and optional fields:** only a required field gets the red
    asterisk after its label (`<span class="req" aria-hidden="true">*</span>`,
    with `aria-required` on the field). An optional field carries no note:
    no "(optional)" tag and no "Optional" in its hint.
11. **Tests before pushing `testing`:** `testing` is what the test server
    pulls, so run `npm test` at the repo root on the `dev` commit first, and
    push `testing` only once every suite passes. GitHub Actions runs CI again
    on the pushed commit before publishing images. If a local suite fails,
    fix it on a branch off `dev` before pushing.
    Every push of `testing` also adds a section to
    `docs/testing-checklist.md` (in the `dev` commit being pushed) with one
    unticked item per user-visible change, written as what to try on the
    test server, with its commit(s) and date. A push that changes no app
    code (only tests, test config, docs, hooks or scripts) needs no
    section; `.githooks/pre-push` checks this. Don't merge into `main` a
    commit an unticked item needs: merge `testing` only up to just before
    the oldest unticked item, as the checklist explains; after the merge,
    tag it with its semver version (`v0.1.0`, the root `package.json`
    `version`) and delete the items it carried. Each release gets one
    What's new entry in `shared/src/whatsNew.ts`, committed on `dev` after
    the tag: draft it from the checklist items the merge carried, before
    deleting them, and commit it only once the user has edited and
    approved it. Never write release notes unasked; a `testing` push gets
    none (`docs/specs/features/F-WHATS-NEW.md`).
12. **Every table column sorts:** a column added to a list table (a view's
    `TABLE`) gets a sort column in the same change, in its header and the
    Sort by dropdown. `useTableColumns` (`frontend/src/lib/tableColumns.ts`)
    won't compile until it's there.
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
15. **The Yearly tab and Your Year in Coffee count alike:** the Yearly
    recap counts live in the browser (`frontend/src/lib/recap.ts`); Your
    Year in Coffee is counted and frozen on the server
    (`shared/src/yearInCoffee.ts`). A figure added to, changed in or
    removed from either is done in the other in the same change, with
    `YEAR_FIGURES_VERSION` bumped so older frozen copies are known to lack
    it (`docs/api/recaps.md` §11c "Parity with the Yearly tab").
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
    `BrewFields.vue`.
18. **Local plans live in `.plans/`:** store working plans that aren't
    product-level `BACKLOG.md` items (e.g. cleanup/refactoring
    sprints, multi-PR execution playbooks, temporary migration checklists)
    in the gitignored `.plans/` directory. When asked to write or read a
    local plan, use `.plans/<name>.md` and update its checklist items as
    work completes.
