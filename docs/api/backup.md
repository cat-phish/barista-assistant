# 2b. Backup and Restore

> Part of the API spec. Conventions, auth rules and the section index are in
> [README.md](README.md); a bare `§N` refers to that index.

A **backup** is a whole workspace as one JSON file (or, with its bean
photos, a `.zip` holding that file and the photos): every list, bean,
recipe, drink, the menu, and every brew with its marks, prep items,
problems and AI analyses. A **restore** turns a backup into a **new**
workspace owned by the person restoring; nothing existing is changed. An
**export** is the same file format holding only some lists, and an
**import** brings lists from an export or a backup into the current
workspace ("By list"). A **CSV** is a spreadsheet of the journal or the
beans, for reading only.

## Where it is

Everything here is for **owners** (restore: anyone signed in, who owns the
new workspace).

| What | In the app | Endpoint | Code |
| --- | --- | --- | --- |
| Back up the whole workspace | Settings → Data → Back up | `GET …/backup` | `backend/src/backup.ts` |
| Restore a backup as a new workspace | Settings → Data → Restore; the workspaces page | `POST /api/workspaces/restore` | `backup.ts` |
| Export whole lists (several at once) | Settings → Data → Export lists | `POST …/export` | `backend/src/listImport.ts` |
| Export chosen items of one list | each list page: **Select to export…** | `POST …/export` with `ids` | `listImport.ts` |
| Import lists (several at once) | Settings → Data → Import | `POST …/import/preview`, `…/import` | `listImport.ts` |
| Import one list | each list page: **Import…** | the same, with `lists: [that list]` | `listImport.ts` |
| Spreadsheet (CSV) | Settings → Data → Spreadsheet | `GET …/csv/:list` | `backend/src/csv.ts` |

**List pages** (Journal, Beans, Recipes, Drinks, Ingredients, Brewers,
Grinders, Water profiles, Vessels, Settings → Containers, Prep, Problems) have one bar, `frontend/src/components/ListDataBar.vue`:
"Select to export…" (the rows get ticks; "Export selected" downloads them
with what they need) and "Import…" (a dialog with the import below,
limited to that list; a file without it is refused with what it does have).
Exporting a whole list, several lists, CSV and backups are only on
Settings → Data. The frontend's pieces: `api/backup.ts` (calls and types),
`lib/backup.ts` (reading files, names, labels), `components/ImportLists.vue`
(the import with its preview, used by both places),
`components/RestoreBackup.vue`, `views/SettingsDataView.vue`.

## The file

```json
{
  "format": "barista-backup",
  "version": 9,
  "exportedAt": "2026-10-23T08:00:00.000Z",
  "workspace": { "name": "Home bar", "slug": "home-bar", "settings": { "roastScale": "levels" }, "menuTitle": null, "menuCurrency": "USD", "menuShowMethod": true, "menuShowIngredients": false, "menuAccentColor": "#8a4b2a", "menuTagline": null, "menuLogoIds": [], "isPublicMenuEnabled": true, "flavorLexicon": null, "research": null },
  "members": [
    { "email": "barista@example.com", "insightCharts": [], "insightLayout": null, "research": null }
  ],
  "tables": {
    "brewer_methods": [ { "id": "uuid", "name": "Filter", "builtin": "filter", "...": "…" } ],
    "brew_logs": [ { "id": "uuid", "beanId": "uuid", "brewedBy": "barista@example.com", "...": "…" } ]
  }
}
```

- **`tables`**: rows by database table name, as stored, columns by their API
  (camelCase) names, without `workspaceId`. IDs are kept as they were: they
  only link rows inside the file. Timestamps are ISO strings, dates
  `YYYY-MM-DD`, decimals numbers.
- **Tables, in restore order:** `brewer_methods`, `bean_processes`,
  `recipe_styles`, `grinders`, `water_profiles`, `vessels`, `containers`, `guests` (§2d), `prep_tools`,
  `brew_problems`, `notes`, `ingredients`, `drink_categories`, `brewers`,
  `roasting_machines`, `green_coffees`, `prep_tool_brewers`,
  `brew_problem_brewers`, `beans`,
  `bean_freezes`, `bean_photos`, `roasts`, `recipes`, `recipe_steps`, `recipe_grind_settings`, `recipe_prep_tools`,
  `drinks`, `drink_ingredients`, `menu_other_items`, `menu_sections`, `menu_items`,
  `parameter_suggestions` (before the brews, which name the one they used),
  `experiment_templates`, `experiments`, `experiment_options` (before the brews too,
  which name the experiment they were for, §6d; a restored run is the
  restorer's, like a brew), `brew_logs`, `brew_log_marks`, `brew_log_tools`, `brew_log_problems`, `brew_log_guests`,
  `brew_log_flavors`, `brew_servings`, `brew_serving_flavors` (`brew-servings.md`
  §6c; who logged one is its `brewedBy`), `llm_analyses`, `recaps` (written AI
  recap summaries, `status` `done`, and Your Year in Coffee's frozen copies,
  with `figures`; each with its writer's `brewedBy`; a restore keeps only
  the restorer's own, as it was, `recaps.md` §11c) (`BACKUP_TABLES`). A table left out of a file counts as
  empty.
- **`members`** (members' own items, `docs/specs/features/F-SETTINGS-BACKUP.md`):
  one entry per member, keyed by `email`, with their `insightCharts` and
  `insightLayout` (`workspace_members`, `stats.md` §11b) and their
  `research` (`users.research`, own findings included, `research.md` §1f),
  each as stored (`null` = none, or every tab as built). Every member's
  entry is written, as recaps carry every writer's rows. A restore applies
  only the entry whose email matches the restorer:
  - charts and layout go to the restorer's own membership of the new
    workspace; with no matching entry they start empty (`null`). An
    Explore chart's `grinder` moves to the restored grinder's new id (one
    not in the file keeps its old id and shows as removed);
  - research is written only when the restorer has none yet
    (`users.research` is `null`): it is account-wide, so a restore never
    replaces research they already set. When the entry has research but
    theirs is kept, the response says `"researchSkipped": true` and the
    restore form says "Your research settings were kept. The backup's
    research was not restored; use Import account settings to replace
    them."

  Other entries stay in the file only. Each entry is checked like the
  routes that save them; one that doesn't check out fails the restore,
  e.g. `backup.members[1].insightCharts: not valid`. Left out (as in a By
  list file) = no entries.
- Bean container assignments and workspace default containers are backed up.
  Restore rewrites both to the restored container IDs. An export of beans
  includes their assigned containers and omits workspace container defaults.
- **Not in a backup:** people, members and their roles (`role`,
  `chatEnabled`) belong to the server, not the workspace. A brew says who made
  it as `brewedBy` (their email, or `null`) instead of `userId`, and a
  parameter suggestion who asked the same way (`brewedBy` for
  `requestedBy`). A suggestion's `alternatives` keep the ids they named,
  which aren't rewritten: once restored, the brew page shows them by name
  only. Where each person's own items live instead
  (`docs/specs/features/F-SETTINGS-BACKUP.md`):
  - In the backup's `members` block: each member's added Insights charts
    and tab layout (`docs/api/stats.md` §11b), and their research settings
    and own findings (`docs/api/research.md` §1f).
  - In the account file (Settings → Account, `docs/api/auth.md` §1):
    preferences, their own AI prompt (§1c), learned preferences (§1d),
    research settings and own findings, own chat limits and notification
    channels (with their secrets blank).
  - In neither: Web Push subscriptions (tied to one device), the server's
    own settings (`server_settings`, server-wide: a database dump has
    them), and who the person is and how they sign in (email, name,
    password, admin, email verification), their year song and chat avatar
    (files, re-uploaded by hand).

  Every `users` column and preference key is in `ACCOUNT_BACKED_UP` or
  `ACCOUNT_NOT_BACKED_UP` (`backend/src/accountBackup.ts`), and every
  `workspace_members` column in `MEMBER_COLUMNS_BACKED_UP` or
  `MEMBER_COLUMNS_NOT_BACKED_UP` (`backend/src/backupMembers.ts`):
  `settings-backup-guard.test.ts` fails until a new one is placed. The
  workspace's research defaults and shared findings are the `workspace`
  block's `research` (`null` or left out, as in older files, = none; a block
  that doesn't check out is `backup.workspace.research: not valid`).
  `analysis_requests` (when an automatic analysis is due, why one failed,
  §8) is queue state and isn't backed up either.
- **The flavor wheel:** a workspace's own lexicon (§2c, `flavor_lexicons`)
  goes in the `workspace` block as `flavorLexicon` (the lexicon file), or
  `null` on the built-in wheel; it's checked like an import on restore
  (`backup.workspace.flavorLexicon.flavors[3].key: …`). Brews' picks are in
  `brew_log_flavors` with their `label` and `place`; a row from before
  labels were saved (migration 0085) takes the built-in wheel's label. Exporting and
  importing lists doesn't carry the wheel.
- **`version`** goes up only when an older file can't be restored as is;
  the server upgrades older versions on restore and refuses newer ones.
  New optional columns don't change it (an older file just lacks them).
  Versions so far (`UPGRADES` in `backend/src/backupUpgrades.ts`):
  - **2:** a prep item's one `methodKind` (`null` = every method) became
    `methodKinds` (`[]` = every brew), plus the brewers it's offered for
    (`prep_tool_brewers`). A version 1 file restores with `[methodKind]`
    or `[]`, and no brewers.
  - **3:** Suggest parameters' `bean`, `beanRecipe` and `beanBrewer` sources
    (this exact bean) became `bag`, `bagRecipe` and `bagBrewer`; `bean…`
    now means every bag of the coffee (`analysis.md` §8b). A version 2
    file's `parameter_suggestions.source` and `settings.suggestSource` are
    renamed, and a workspace on the default gets `bagRecipe`.
  - **4:** which steps follow the batch became each step's `scalesWithBatch`
    (`recipes.md` §5). A version 3 file's `recipe_steps` get the defaults for
    their types.
  - **5:** a brew problem's one `methodKind` became `methodKinds`, plus the
    brewers it's offered for (`brew_problem_brewers`), as prep items did
    in 2 (`brew-problems.md` §6b). A version 4 file restores with
    `[methodKind]` or `[]`, and no brewers.
  - **6:** resting moved from roasts to beans (`beans.md` §4, "Resting"):
    a roast's `restDays` is gone. A version 5 file's `roasts` lose it; its
    beans restore active.
  - **7:** the `members` block (members' own charts, layout and research).
    A version 6 file restores with `members: []`: the restorer's charts
    and layout start empty and their research is left as it is.
  - **8:** a pour temp only on steps that pour (`recipes.md` §5,
    `targetTempC`). A version 7 file's `recipe_steps` of the other types move
    theirs to an empty `kettleSetC`, or lose it when there is one or the
    recipe's brewer is espresso, as migration 0154 did.
  - **9:** each step temp is fixed or an offset from the recipe's target
    (`recipes.md` §5). A version 8 file's `recipes` lose `stepTempsFollowBrew`;
    where it was on and the recipe has a `targetTempC`, its steps' `targetTempC`
    and `kettleSetC` become `tempOffsetC` and `kettleOffsetC`, as migration 0155
    did. Brews' recipe copies stay as they were (`brew-logs.md` §6). A file with
    an offset beside its fixed value, or on a recipe without a target, is refused.

**Bean photos** (`bean-photos.md` §4c): `bean_photos` rows go only with
their files, so a JSON file has none (`BackupOptions.photos` in
`backend/src/backup.ts`) and a `.zip` has both (below). Exports and imports
(By list) don't carry photos. The **menu logos** (`menu.md` §7b) are the
same: `workspace.menuLogoIds` is `[]` in a JSON file, and a `.zip` holds
each as `photos/<id>.webp`; they restore in order under new ids, each only
if its file is there and valid. An older file's single `menuLogoId`
restores as the one logo.

**A grinder's dial** (`grinders.dialStyle` and its fields, `grinders.md` §3b)
goes in every file and is checked like the API does
(`tables.grinders[0].clicksPerTurn: …`). A file from before migration 0156 has
none, and its grinders restore as `plain`.
Its calibration offset (`offsetMode`, `offsetValue`) is checked the same way,
with the API's limits (−9999 to 9999, at most 2 decimals); a
file from before migration 0158 restores as `learned`.

**A brew's style** (`brew_logs.styleId`, `brew-logs.md` §6): a file from
before brews kept it restores each brew with its recipe's style in the file.

**A brew's suggestion** (`brew_logs.suggestionId` and `suggestionRoute`,
`brew-logs.md` §6) points at a suggestion in the file, like any reference;
a suggestion's `routes` and `feedback` are checked like any JSON column. A
file from before migration 0122 has none of them, and one from before 0123
no `feedback`.

**A brew's recipe copy** (`brew_logs.recipeCopy`, `brew-logs.md` §6) goes
in every file. It's checked against `RecipeCopy` like any JSON column
(`JSON_SCHEMAS`). A file from before migration 0109 has none, and those
brews are read against their live recipe, as before.

**A brew's quick tastes** (`brew_logs.quickTastes`, `brew-logs.md` §6) are
checked by the API's rules. A file from before migration 0159 has none.

**Who gave an analysis feedback, and why** (`feedbackBy`,
`feedbackReason` on `llm_analyses`) is never in a file
(`PERSONAL_COLUMNS`): it only teaches that person's learned preferences,
which belong to them, not the workspace (`auth.md` §1d). The 👍/👎 itself
(`helpful`) is kept.

**What was sent to the AI** (`request` on `llm_analyses` and
`parameter_suggestions`, `analysis.md` §8c) is large and only for looking
back at, so a file leaves it out unless asked (`aiRequests`,
`AI_REQUEST_COLUMNS` in `backend/src/backup.ts`). Restoring or importing
a file keeps a snapshot only if it has the worker’s redaction marker.
Older snapshots are dropped during restore or import and left out of new
exports. Analysis and suggestion results are kept. In the app, a backup,
and an export of the journal or
beans (which carry analyses and suggestions), first ask "Include what was
sent to the AI?" (`frontend/src/components/AiRequestsChoice.vue`).

**Adding a table** to the schema means deciding: back it up (add it to
`BACKUP_TABLES` in insert order, any enum column to `ENUMS`, any JSON
column to `JSON_SCHEMAS`, and for a top-level table a key in `MATCH_KEYS`,
"By list" below) or leave it out (`NOT_BACKED_UP`). A test fails
until one is done, and another checks each table only points at tables
above it.

## `GET /api/workspaces/:workspaceId/backup`

- **Auth Required:** `true` (role `owner`)
- **Query:** `?aiRequests=true` also includes what was sent to the AI
  (below); `false` or left out, it isn't. `?photos=true` makes it a `.zip`
  (`backend/src/backupZip.ts`): `backup.json` (the file above, with its
  `bean_photos` rows) and `photos/<id>.webp` for each, stored as they are on
  the server. A row whose file is missing on the server is left out.
- **Success (`200 OK`):** the file above, with
  `Content-Disposition: attachment; filename="<slug>-backup-YYYY-MM-DD.json"`
  (`.zip` and `application/zip` with photos). In the app, Settings → Data →
  Back up has "Include bean photos (a .zip instead of .json)".
- **Errors:** `403` not an owner; `404` not a member.

## Limits on restores and imports (SEC-61)

A restore (`POST /api/workspaces/restore`), a list import (`POST /:workspaceId/import`),
a chat import (`POST /:workspaceId/chats/import`), and a starter install
(`POST /:workspaceId/setup`) share a limit of 10 an hour per signed-in person
(`HEAVY_IMPORT_LIMIT_PER_HOUR`). They return `429` at the limit. A restore also needs
room under the workspace cap (`workspaces.md`: `409 workspace_limit`).

## `POST /api/workspaces/restore`

- **Auth Required:** `true` (anyone signed in; they own the new workspace)
- **Body** (up to 50 MB, unlike the usual 100 kB):
  `{ "name": "Home bar", "slug": "home-bar", "backup": { ...file } }`.
  `name` and `slug` follow §2's rules. **Or a `.zip` backup** as it is
  (`Content-Type: application/zip`, up to 250 MB), with `?name=…&slug=…`. A zip (here and in the chat import)
  is checked before anything is unpacked and refused with `400` when it has more
  than 3,000 files to unpack (or 10,000 headers), repeats a name, declares more than 128 MB unpacked in total, has entries that share data, an entry unpacks bigger than it declares, or an
  entry's stored size exceeds its declared size.
  Only `backup.json` (≤ 50 MB) and `photos/<id>.webp` (≤ 5 MB each) are
  unpacked; anything else in the zip is ignored. A photo row restores only
  with a file that's a WebP inside 1024 px (its real size is used); others
  are left out, as are all photo rows of a JSON file. The photo files are
  written inside the restore, so a failed restore leaves none. The restore
  form takes either file.
- **What happens:** the whole file is checked first (format, version, every
  table and column known, values of the column's type, enum values, every
  reference pointing at a row in the file). Then, in one transaction:
  - a new workspace with that name and slug, the file's settings, menu
    title and currency, the public menu **off**, and the caller as its only
    member (owner). The default lists a new workspace gets (§2) are **not**
    added: the file has the workspace's own;
  - every row inserted with a new ID and its references rewritten; archive
    dates, positions and "date added" (`createdAt`) are kept;
  - every brew, and every suggestion's `requestedBy`, belongs to the caller
    (`brewedBy` is only kept in the file);
  - the caller's own `members` entry, if any, is applied (above).
- **Success (`201 Created`):** `{ "workspaceId": "uuid", "researchSkipped": false }`
  (`researchSkipped`: the caller's entry had research, but theirs was kept)
- **Errors:** `400` the first problem found (for a zip, also "Not a zip
  file that can be read" or "The zip has no backup.json"), e.g.
  `"tables.recipes[3].brewerId: not in the file"` or
  `"backup.version: made by a newer version of the app; update this server
  first"`; `409` `"Slug already taken"`, or the file repeats a name a
  workspace keeps unique (two grinders called "C40"); `413` larger than 50
  MB. Nothing is created on an error.

## By list

An **export** is a backup file holding only some lists (or some of their
items) and everything they need; an **import** brings a file's lists into
the **current** workspace. A whole backup can be imported a list at a time
too. Where the app offers them: "Where it is" above. Code:
`backend/src/listImport.ts`.

- **Lists:** `beans`, `recipes`, `drinks`, `ingredients`, `brewers`,
  `grinders`, `water_profiles`, `vessels`, `containers`, `prep_tools`, `brew_problems`, `notes`,
  `brew_logs` (the journal).
- **The file** is the backup format above, without `members`, plus
  `"scope": "lists"` and `"lists": [...]`. An import never reads a file's
  `members`. Besides the chosen rows it holds their child rows
  (steps, grind starting points, freezes, a drink's ingredients, a brew's
  marks, prep and problem ticks, AI analyses) and, repeatedly, every row
  they point at: a recipe's brewer, style and grinders, the brewer's method,
  a drink's recipe and ingredients, a brew's bean, recipe, grinder, water, vessel,
  drink, prep items, problems and guests. Nothing else (no menu, no other lists). It's
  worked out from each table's references (`TABLE_INFO`), so a new
  reference comes along by itself:

  | List | Its own rows | Comes along (and what that needs in turn) |
  | --- | --- | --- |
  | `beans` | beans, bean freezes | bean process |
  | `recipes` | recipes, steps, grind starting points, default prep | the recipe it's a variant of, brewer (→ brewer method), recipe style, default grinder, the grinders of its starting points, its prep items |
  | `drinks` | drinks, drink ingredients | drink category, the drink it's a variant of, default recipe (→ as recipes), ingredients |
  | `ingredients` | ingredients | – |
  | `brewers` | brewers | brewer method |
  | `prep_tools` | prep items, the brewers each is offered for | those brewers (→ as brewers) |
  | `brew_problems` | brew problems, the brewers each is offered for | those brewers (→ as brewers) |
  | `grinders`, `water_profiles`, `vessels`, `containers` | themselves | – |
  | `notes` | themselves | – |
  | `brew_logs` | brews, their marks, prep and problem ticks, guests brewed for, servings, AI analyses | bean (→ as beans), recipe (→ as recipes), grinder, water profile, vessel, drink (→ as drinks), brewer, prep items, brew problems, guests |
- **Matching** (`MATCH_KEYS`): a row is "already here" when the workspace
  has one with the same key, and the import uses that one instead:
  - by name (case-insensitive) for brewers, grinders, water profiles, vessels, containers, guests, prep
    items, brew problems, ingredients, drink categories, menu sections,
    roasting machines and green coffees; notes by title;
  - roasts by when they were roasted and their green coffee;
  - brewer methods and bean processes by built-in key or name; recipe
    styles by method and built-in key or name;
  - beans by roaster, name, batch and roast date (two bags of the same
    coffee roasted on different days are two beans; a bean exported before
    its roast date was set no longer matches once it has one); recipes by
    name and brewer; drinks by name and kind;
  - brews by time, bean and dose, so a journal imported twice isn't
    doubled.
  A child row comes with its parent when that's added, and is left out when
  the parent is already here.
- **A matched grinder's dial** (`grinders.md` §3b, "Dial style"): the file's
  grinder and the one here must both store total clicks (`turns` or
  `numbers`), or both a plain number. Otherwise nothing is imported: `409`,
  "K6 counts in turns here but not in the file. Give both the same dial style
  first." Workspace setup (below) uses the same check.
- **Duplicates:** `"existing"` (default) uses what's here; `"copy"` adds the
  chosen lists' items again, renamed `"House V60 (2)"` (a bean's bean name
  gets the number, the roaster stays: `"Test Bean (2)"`; a note's title:
  `"Descaling (2)"`). What they need is
  still reused, and brews are never copied.
- Added rows get new IDs, the importer as their brewer, and keep archive
  dates and "date added"; an added water profile is never the default.

**Adding a list** (a new top-level table people should export and import on
its own): it must already be backed up (above, with its `MATCH_KEYS`
entry). Then add its table name to `LISTS` in `backend/src/listImport.ts`
and in `frontend/src/api/backup.ts`, its name to `LIST_LABELS`
(`frontend/src/lib/backup.ts`), and on its list page a `ListDataBar` with
`list`, `noun`, the page's `useSelection()` and `@imported` reloading the
page. Update the "Where it is" and "What comes along" tables here.

### `POST /api/workspaces/:workspaceId/export`

- **Auth Required:** `true` (role `owner`)
- **Body:** `{ "lists": ["recipes", "drinks"], "ids": { "recipes": ["uuid"] }, "aiRequests": false }`
  (`ids` optional: only those items of a list; `aiRequests` optional, below).
- **Success (`200 OK`):** the file, as an attachment
  `<slug>-<lists>-YYYY-MM-DD.json`.
- **Errors:** `400` unknown list; `403` not an owner.

### `POST /api/workspaces/:workspaceId/import/preview` and `.../import`

- **Auth Required:** `true` (role `owner`)
- **Body** (up to 50 MB): `{ "file": { ...export or backup }, "lists":
  ["recipes"], "duplicates": "existing" | "copy" }`. `lists` defaults to
  the file's `lists`, or for a backup every list it has rows of.
- **Success (`200 OK`):** both answer the same summary; the preview writes
  nothing, the import writes it in one transaction:

  ```json
  {
    "lists": ["recipes"],
    "tables": [
      { "table": "grinders", "added": ["Ode"], "matched": [{ "name": "C40", "existing": "c40" }] },
      { "table": "recipes", "added": ["House V60"], "matched": [] }
    ],
    "details": { "recipe_steps": 1, "recipe_grind_settings": 2 }
  }
  ```

- **Errors:** `400` a bad file (as for restore) or a list the file doesn't
  have; `403` not an owner; `409` the file repeats a name a workspace keeps
  unique (import only), or a matched grinder counts in turns on one side only.
  Nothing is written on an error.

### Starter equipment and recipes

Workspace setup (§2) filters the bundled list export to the selected
brewers and their recipes, the ticked named recipes (with their brewers)
and water profiles, adds the ticked drink categories after the
workspace's last one, any custom brewers and optional grinder, and
validates the result as a list import. Drink categories aren't a list, so
setup passes `drink_categories` to the import as an extra table to bring
in whole. It uses `"existing"` matching
and writes the whole install in one transaction.

## CSV

For spreadsheets: the journal or the beans, one row each, names instead of
IDs. For reading only; moving data between workspaces is the JSON export.
Offered on Settings → Data only. Code: `backend/src/csv.ts`.

### `GET /api/workspaces/:workspaceId/csv/:list`

- **Auth Required:** `true` (role `owner`)
- **`list`:** `brew_logs` or `beans` (anything else is `404`).
- **Success (`200 OK`):** `text/csv; charset=utf-8`, as an attachment
  `<slug>-journal-YYYY-MM-DD.csv` or `<slug>-beans-…`. RFC 4180 with CRLF
  line ends and a UTF-8 byte-order mark (so Excel reads accents); text a
  spreadsheet would run as a formula (starting `=`, `+`, `-` or `@`) gets a
  leading `'`. Yes/no columns are `yes` / `no`; empty means not recorded.
  - **Journal**, newest first: date (the brewing device's local time) and
    UTC, brewed by (email), for (who else it was for, `; ` between:
    "Brewer; Sam; 2 other guests", empty when it was the brewer's alone;
    brew-logs.md §6, "Who it's for"), roaster, bean, batch, recipe, style, brewer,
    drink, size, grinder, grind setting, RPM, water profile, dose, water,
    yield, vessel, ratio, TDS, extraction (worked out as in §6), water temperature,
    time (seconds and m:ss), beans in / grounds out, steeping, steeped in,
    steep window, target finish, dilution, prep and problems (`; `
    between), rating, flavors (the wheel's labels, `; ` between), tasting
    notes, drink rating, drink notes.
  - **Beans**, newest first: roaster, bean, batch, process, roast level,
    detailed roast level, roast type, roast date, blend, decaf, origin,
    country, region, altitude, producer, flavor profile, bag and stock
    weight, price, currency, purchased, green supplier, website, rating,
    notes, number of brews, archived date, date added.
- **Errors:** `403` not an owner; `404` not a member or an unknown list.
