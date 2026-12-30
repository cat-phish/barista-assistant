# 2. Workspaces

> Part of the API spec. Conventions, auth rules and the section index are in
> [README.md](README.md); a bare `§N` refers to that index.

## `POST /api/workspaces`

Creates a workspace, adds the caller as `owner`, and seeds the default brewer
methods, recipe styles, bean processes, prep tools and brew problems in one
transaction. The brewer and recipe lists start empty.

- **Auth Required:** `true`. A person can be in up to 20 workspaces
  (`MAX_OWNED_WORKSPACES`); past that `409` with `code: "workspace_limit"`
  (also for a restore).
- **Body:** `{ "name": "Jordan's Coffee Bar", "slug": "jordans-coffee-bar" }`
  (slug: lowercase letters, digits and hyphens, 3–64 chars)
- **Success (`201 Created`):**
  ```json
  {
    "workspace": {
      "id": "uuid",
      "name": "Jordan's Coffee Bar",
      "slug": "jordans-coffee-bar",
      "isPublicMenuEnabled": false,
      "settings": { "recipeRoastLevel": "light", "roastScale": "names" },
      "createdAt": "2026-10-18T00:00:00.000Z"
    }
  }
  ```
- **Errors:** `400` invalid body; `409` slug already taken.

## `POST /api/workspaces/:workspaceId/setup`

Adds selected starter brewers and their recipes, named recipes, water
profiles, drink categories, custom brewers, and an optional grinder to the
workspace using list import (§2b). The starter recipes, steps, water
profiles and categories come from `backend/src/starter/starter.json`
(F-STARTER-EXTRAS).

- **Auth Required:** `true` (role `owner`).
- **Body:**
  ```json
  {
    "brewers": ["V60"],
    "customBrewers": [{ "name": "My siphon", "methodId": "uuid" }],
    "grinder": {
      "name": "Comandante C40",
      "startingPoints": [{ "methodId": "uuid", "setting": 21 }]
    },
    "namedRecipes": ["4:6 method (Tetsu Kasuya), 20 g to 300 g"],
    "waterProfiles": ["Third Wave Water"],
    "drinkCategories": ["Filter", "Iced"]
  }
  ```
  - `brewers` accepts the exact names V60, Kalita Wave, Chemex, AeroPress,
    French press, Moka pot and Espresso machine.
  - `customBrewers` accepts up to 100 custom brewers. Each needs a name
    (trimmed, 1–100 characters) and a method from this workspace. Custom
    brewers come without recipes. Either brewer array can be empty.
  - If sent, `grinder` needs a name (trimmed, 1–100 characters).
    `startingPoints` can be empty. Each point uses a workspace method of
    a selected brewer and a dial setting as in §3b. Send at most one
    point per kind (for example, Filter). A new starter recipe of that
    kind gets the supplied grind setting and grinder. Other starter
    recipes leave both blank. Named recipes follow the same rule.
  - `namedRecipes`, `waterProfiles` and `drinkCategories` are optional
    (missing = empty) and accept only exact names from the bundled file:
    the named recipes (a brewer's recipes other than its generic one, e.g.
    "AeroPress (Tim Wendelboe), 14 g to 200 g"), Third Wave Water and SCA
    target water, and Espresso drinks, Filter and Iced. Any other name is
    `400`. A named recipe adds its brewer when that brewer isn't in
    `brewers` (without the brewer's generic recipe).
  - A starter water profile is never made the default. New drink
    categories go after the workspace's last one (`position`).
- **Success (`200 OK`):** the list import summary (`lists`, `tables`,
  and `details`, §2b). An empty selection with no grinder is valid.
  Setup reuses existing items by name (recipes by name and brewer, water
  profiles and drink categories by name); a reused item keeps its values.
  It adds a missing recipe for a brewer already in the workspace.
- **Errors:** `400` invalid input or a method outside the workspace,
  `403` member who lacks the owner role, `404` workspace unavailable to the
  caller, `409` name conflict (including a starter name on a brewer of a
  different kind, or the grinder's name on one that counts in turns,
  `grinders.md` §3b), `429` import rate limit. Installation is one transaction.

## `GET /api/workspaces`

- **Auth Required:** `true`
- **Success (`200 OK`):** `{ "workspaces": [ { ...workspace, "role": "owner" } ] }`
  (only workspaces the caller belongs to)

## `PATCH /api/workspaces/:workspaceId`

Updates workspace settings: the name, the web address (slug), and turning
the public menu on or off. Used by Settings → Workspace.

- **Auth Required:** `true` (role `owner`)
- **Body:** any non-empty subset of
  `{ "name": "New Name", "slug": "new-name", "isPublicMenuEnabled": true }`
  (slug: same rule as `POST`)
- **Success (`200 OK`):** `{ "workspace": { ...workspace } }`
- **Errors:** `400` invalid or empty body; `403` not an owner; `409` slug
  already taken.

> Changing the slug moves the public menu: `/menu/<old-slug>` returns `404`
> from then on (no redirect), so printed QR codes stop working. The frontend
> warns before saving.

## Settings

Every workspace in a response carries `settings`, defaults filled in
(roadmap: Units and defaults):

- `recipeRoastLevel` (`light` … `dark`, default `light`): the roast the
  workspace's recipes are written for. The recipe form's yield estimate
  uses it, a bean's roast adjusts a recipe's expected yield relative to it,
  and beans with no roast level are assumed to be it.
- `ratingStep` (`whole` | `half`, default `half`): how brews and beans are
  rated, set under Settings → **Defaults**. `half`: ½ to 5 stars, the left
  half of a star picking the half below it. `whole`: 1 to 5 stars. Input
  only: the API takes 0.5 steps either way (`brew-logs.md` §6), and half
  ratings recorded earlier still show as half stars.
- `roastScale` (`names` | `levels`, default `names`): how beans record their
  roast. `names`: the roast name (`detailedRoastLevel`, Cinnamon … French),
  which sets the 5-step level. `levels`: the 5-step `roastLevel` only
  (`docs/api/beans.md` §4 already accepts it alone with a `null` name).
  Names recorded earlier stay stored but aren't shown: the bean list shows
  the level, and the public menu and preview send `detailedRoastLevel: null`
  (`docs/api/public-menu.md` §7).
- `hiddenFields` (array of field keys, default `[]`): the optional form
  fields the workspace hides (see **Field visibility** below). Each key is
  `brew.…`, `bean.…` or `recipe.…` (`^(brew|bean|recipe)\.[a-zA-Z]+$`),
  each at most once, at most 100. A `PATCH` sends the whole list. Keys are
  checked by shape, not against a list, so a key the frontend doesn't
  know just hides nothing.
- `aiHidden` (array of AI detail keys, default `[]`): what the AI doesn't
  get when it analyzes a brew, set under Settings → **AI**. Keys are
  `AI_DETAILS` (`@barista/shared/aiDetails`), each at most once; an unknown
  key is a `400`. A `PATCH` sends the whole list. What each key does is in
  `docs/api/llm-contract.md` §9, "What the AI sees". AI chat ignores it (§12).
- `aiPreferences` (array of up to 20 strings of 1–200 characters, trimmed,
  default `[]`): the workspace's own preferences for the AI, sent with every
  analysis and suggestion (`docs/api/auth.md` §1d); owners edit them under
  Settings → **AI**, "Workspace preferences". In backups with the settings.
- `autoAnalyze` (boolean, default `false`), `autoAnalyzeDelayMinutes` (`0`,
  `5`, `10`, `15` or `30`, default `10`; `0` analyzes right away), `autoAnalyzeDailyCap` (integer 1–500,
  or `null` for no cap, default `null`): auto-analyze (`docs/api/analysis.md`
  §8), set under Settings → **AI**.
- `suggestSource` (one of `auto`, `bag`, `bagRecipe`, `bagBrewer`, `bean`,
  `beanRecipe`, `beanBrewer`, `brewer`, `recipe`; default `auto`, best match;
  migration 0139 moved workspaces on the old default `beanRecipe` to it;
  workspaces from before migration 0074 have `bagRecipe`) and `suggestMaxBrews` (integer 1–20,
  default `5`): which earlier brews "Suggest parameters" sends, and at most
  how many, unless the request says otherwise (`docs/api/analysis.md` §8b),
  set under Settings → **AI**.
- `suggestAlternatives` (each of `recipe`, `brewer`, `bean` at most once;
  default `[]`): what else "Suggest parameters" suggests by default, ticked
  to start with on the brew page (§8b), set under Settings → **AI**.
- `beanReviews` (boolean, default `true`): whether a bean's Review offers
  "Suggest with AI"; off, the route answers `403` (`docs/api/analysis.md` §8e).
  `beanReviewMaxBrews` (integer 1–30, default `10`), `beanReviewRatedOnly`
  (boolean, default `true`) and `beanReviewBrewers` (`"all"`, the default, or
  brewer ids): what that dialog starts with, changeable each time, set under
  Settings → **AI**. Ids the bean never used are ignored, and when none of
  them apply it starts with all its brewers (so does a restored backup,
  whose brewers have new ids).
- `aiChat` (boolean, default `true`): whether the workspace has AI chat
  (`docs/api/chat.md` §12), set under Settings → **AI**. Off, sending is a
  `403`.
- `chatMaxAttachments` (integer 1–100, default `50`): at most how many brews,
  beans and recipes a chat message attaches, and a reply is sent across the
  chat (`docs/api/chat.md` §12), set under Settings → **AI**.
- `chatPeriodMaxBrews` (integer 10–300, default `60`): at most how many
  brews a live period attachment sends in detail; its figures still cover
  every brew in it (`docs/api/chat.md` §12, "Periods"). Set under Settings →
  **AI**; a person can set a lower one for themselves.
- `readLabels` (boolean, default `true`): whether the bean form offers
  "Fill in from a photo", which sends label photos to the AI provider
  (`docs/api/bean-label.md` §4d), set under Settings → **AI**. Off, the
  route answers `403`.
- `labelWebLookup` (boolean, default `false`): whether beans and grinders can
  be looked up on the web, set under Settings → **AI** → **Web lookups**. On,
  the bean form's label card offers "Also look it up on the web" (the label's
  text goes to a web search; bean-label.md §4d), which also needs
  `readLabels`. A grinder's page has **Look up this grinder** (its name and
  burrs go to the search; grinders.md §3b, "lookup"), which doesn't. Off, both
  routes answer `403`. The name is from when it covered bean labels only.
- `labelWebContext` (`low`, `medium` or `high`, default `high`): how much
  of each page that web search reads (its `search_context_size`): more
  finds details deeper in a page but costs more and takes longer. Shown
  under **Web lookups** when they are allowed. One setting for beans and
  grinders.
- `homeRoasting` (boolean, default `false`): turns on **roast mode** for
  home roasters (roadmap.md, Home roasting). The app shows a **Brew | Roast**
  switch in the header; roast mode has its own tabs under `/roast/…`
  (green stock, §4e; roasting machines, §3f). Off hides roast mode and its
  routes send you back to brew mode; nothing is deleted. Set under
  Settings → **Defaults**.
- `homeRoasterName` (text, 1–255 chars, trimmed, default `"Home roast"`):
  the roaster name on the beans that logged roasts create.
- `restDays` (default `{ "filter": 7, "espresso": 14, "omni": 10 }`): days a
  roast rests before it's ready, by roast type (`ROAST_TYPES`), each an
  integer 0–60. Sent as the whole map. A roast starts from its type's
  days and can change its own.
- `defaultContainers` (default `{}`) sets the container for six cases in
  Settings → **Defaults**. The keys are `new`, `resting`, `homeRoastResting`,
  `frozen`, `thawed` and `madeActive`. Send any subset of the keys to
  update them, with an active container UUID from the workspace or `null`
  to clear that entry. A default that is archived stops applying until it
  is restored. Deleting a container clears all matching defaults.
- `roastedLowStockGrams` (integer 1–1,000,000 or `null`, default `null`):
  with home roasting on, a brew that takes the home roasts (every bean a
  roast made, not archived) below it sends whoever logged it a notice
  (`notifications.md` §1b, "Low roasted stock"); `null` is off. Set under
  Settings → **Defaults** with the roasting settings.
- `yearInCoffeeForViewers` (boolean, default `true`): viewers get Your
  Year in Coffee as the bar's year, everyone's brews with members by name
  (`recaps.md` §11c); off keeps it from them. Set under Settings →
  **Defaults**.
- `batchAddBeans` (boolean, default `false`): whether the Add bean page
  offers **Add several batches**: one bean after another, with **Carry
  over** boxes for what the next batch keeps (`beans.md` §4, "Frontend
  (batch add)"). Each is an ordinary `POST …/beans`. Set under Settings →
  **Defaults**.
- `beanCarryOver` (list of `BEAN_CARRY_KEYS`, `@barista/shared/beanCarry`,
  each once): the boxes that start ticked. Default: the coffee's details;
  not the roast date, roast loss, stock, bag weight, resting, rating or
  review. Sent as the whole list; set under Settings → **Defaults** while
  batch add is on.
- `timeZone` (an IANA name such as `"America/Los_Angeles"`, or `null`,
  default): the workspace's time zone, overriding the server's
  `BREW_TIMEZONE` (`.env`) for this workspace; `null` uses that, else UTC.
  An unknown name is `400`. Used for:
  - brews logged without a UTC offset (older ones): their local date for
    the AI's roast age (llm-contract.md §9) and the time in reminders
    (§1b);
  - "today" in Suggest parameters' roast age (§8b);
  - recap notifications (§1b, "Recaps") for a member without their own
    `timeZone` (auth.md §1).

  Insights (§11) still counts a brew without an offset on its UTC date.
  Set under Settings → **Defaults**, with "Use this device's".

### Field visibility

Settings → **Fields** lets owners hide the optional fields of the brew
(setup and log), bean, recipe, green coffee (`green.*`, §4e) and roast
(`roast.*`, §4f) forms that
the bar doesn't use. Everyone in
the workspace sees the same forms.

- The fields are listed once, in the frontend's registry
  `frontend/src/lib/fields.ts` (`FIELDS`: key, form, label). The forms
  and the Settings page both read it. Required fields aren't in it, so they
  can't be hidden, and neither are a brew's rating and tasting notes, which
  the AI analysis works from.
- Hiding only changes the forms. Recorded values stay stored and are sent
  back unchanged, history views still show them, and the AI still gets them
  (choosing what the AI sees is a backlog item, "Choose what the AI sees"). A hidden field still shows when a
  form opens on a record that has a value in it (`useFieldVisibility`'s
  `reveal`), so nothing recorded is invisible while editing.
- **Every new optional field on the brew, bean or recipe forms must get an
  entry in `lib/fields.ts`** and be wrapped in `show('<key>')` in its form,
  so it can be hidden like the rest. A brew field also decides what a
  repeat does with it (`REPEAT_FOR_FIELD`, `docs/api/auth.md` §1
  repeatKeeps).

### `PATCH /api/workspaces/:workspaceId/settings`

- **Auth Required:** `true` (role `owner`)
- **Body:** any non-empty subset of the settings; unknown keys are `400`.
  Merged into what's stored.
- **Success (`200 OK`):** `{ "settings": { ...all of them } }`
- **Errors:** `400` invalid, empty or unknown keys; `403` not an owner.

## AI key and models (§2d)

Who answers a workspace's AI jobs, looked up when each job runs
(`worker/src/ai/resolve.ts`, `@barista/shared/aiConfig`):

1. the workspace's own key, always at the provider's official address;
2. if the server offers its AI (`docs/api/server.md` §10b): the key saved there,
   else the worker's `OPENAI_*` env;
3. nothing. AI routes answer 409 `{ code: "ai_not_configured" }`, and automatic
   analyses aren't queued.

`provider` is `openai` (or compatible) or `anthropic`. Jobs build the same
requests either way, and `worker/src/ai/anthropic.ts` translates them for
Claude. Its web lookup is two calls, since Claude can't return a schema along
with a web search's citations: the search, then one that fills in the schema.

Keys are AES-256-GCM encrypted under `AI_CONFIG_SECRET` (`shared/src/secrets.ts`),
kept in `workspace_ai_configs`, never sent back, and not in backups
(`NOT_BACKED_UP`). Without that secret a key can't be saved (409); one
set but shorter than 32 characters stops the backend and worker at startup.

### Per feature

A feature can have its own model, and its own key and provider
(`AI_FEATURES` and `resolveFeature` in `@barista/shared/aiConfig`):

| Feature | Jobs |
|---|---|
| `analysis` | brew analysis |
| `suggest` | Suggest parameters |
| `chat` | chat replies (photos too) and chat summaries |
| `writing` | bean reviews, recap summaries |
| `label` | reading label photos |
| `web` | looking a bean up on the web |

Other jobs (preference learning, research drafts) use the main. An override
is `{ provider, apiKeyEncrypted, apiKeyLast4, model }`:

- on the main provider, no key uses the main key, no model the feature's
  usual model (main; for `label`/`web` the vision/web model);
- on another provider, it needs its own key **and** model (400 otherwise);
  one saved without them is ignored;
- its model answers images too (chat with photos).

The vision and web models stay the `label` and `web` models on the main
provider. A workspace's overrides go to the providers' official addresses; the
server's use its `baseUrl` only when on the server's provider. Overrides
apply to saved keys only, not the worker's env. Kept in `overrides` (JSON) on
`workspace_ai_configs`, or in the server's `ai` setting.

In bodies, `overrides` is the whole map `{ [feature]: { provider, apiKey?,
model? } }`: a feature left out has none, `apiKey` left out keeps the saved
key (same provider), `null` drops it back to the main. Left out of the body
altogether, saved ones that still stand with the provider are kept. Responses
give `overrides` as `{ [feature]: { provider, keyLast4, model } }`.

### `GET /api/workspaces/:workspaceId/ai-config`

Any member: `{ available, source: "workspace"|"server"|"env"|null, model,
own, canSaveKeys }`. `own` is `{ provider, keyLast4, model, visionModel,
webModel, overrides }` for owners with a key saved, otherwise `null`.

### `PUT /api/workspaces/:workspaceId/ai-config`

Owners. Body `{ provider, apiKey?, model, visionModel?, webModel?, overrides? }`. `apiKey`
left out keeps the saved key; a different provider needs a new one. A blank
vision model uses `model`, a blank web model the vision model. A `baseUrl` is
refused (400): only the server's admin says where requests go.

### `POST /api/workspaces/:workspaceId/ai-config/models` and `.../test`

Owners, once a key is saved (409 otherwise). Both run on the worker with the
saved key, so no key is ever in a job, and answer `{ ok, models, error }`,
`error` being the provider's reason. Test sends a tiny request with the real
analysis schema to the main model; vision and web aren't tried. Body
`{ feature? }` uses that feature's key, provider and model instead.

### `DELETE /api/workspaces/:workspaceId/ai-config`

Owners. Forgets the key and models: the workspace goes back to the server's AI.

## `DELETE /api/workspaces/:workspaceId?confirm=<slug>`

Permanently deletes the workspace and everything in it: members, brewers,
beans, recipes, brew logs and analyses.

- **Auth Required:** `true` (role `owner`)
- **Query:** `confirm` must equal the workspace's `slug`.
- **Success (`204 No Content`)**
- **Errors:** `400` `confirm` missing or not equal to the slug; `403` not an
  owner.

> **Frontend requirement:** ask the owner to type the workspace slug (like
> GitHub's "type the repository name") and pass exactly what they typed as
> `confirm`. Never fill it in automatically.

## Members

There is no email delivery, so "inviting" adds an already-registered user
directly by email.

### `GET /api/workspaces/:workspaceId/members`

- **Auth Required:** `true` (any member)
- **Success (`200 OK`):**
  ```json
  { "members": [ { "userId": "uuid", "email": "a@b.com", "name": "Jo", "role": "owner" } ] }
  ```
  Sorted by email.

### `POST /api/workspaces/:workspaceId/members`

Invites an email to the workspace. Nothing changes for that person until they
accept (see "Invites" below).

- **Auth Required:** `true` (role `owner`)
- **Body:** `{ "email": "barista@example.com", "role": "barista" }` (role is
  `owner`, `barista` or `viewer`)
- **Success (`202 Accepted`):** `{ "invited": true }`: the same whether the
  email has an account, has none yet, or is already a member (nothing is
  created then). Inviting an email again replaces its pending role.
- **Errors:** `400` invalid body; `403` not an owner; `409` 50 invites are
  already pending; `429` more than 30 invites in an hour (per person).

### `PATCH /api/workspaces/:workspaceId/members/:userId`

- **Auth Required:** `true` (role `owner`)
- **Body:** `{ "role": "viewer" }`
- **Success (`200 OK`):** `{ "member": { "userId": "uuid", "email": "...", "name": null, "role": "viewer" } }`
- **Errors:** `400` invalid body; `403` not an owner; `404` that user is not a
  member; `409` the change would leave the workspace with no owner.

### `DELETE /api/workspaces/:workspaceId/members/:userId`

Removes a member. Owners can remove anyone. Any member can remove themselves
(leave the workspace).

- **Auth Required:** `true` (role `owner`, or `:userId` is the caller)
- **Success (`204 No Content`)**
- **Errors:** `403` not an owner and not removing yourself; `404` that user is
  not a member; `409` would leave the workspace with no owner.

### Invites

A pending invite is a row in `workspace_invites` (`workspaceId`, lower-case
`email`, `role`, `invitedBy`, `createdAt`; one per workspace and email). It
expires after 14 days and isn't part of a backup. The person sees it under
their own account once signed in with that email, including an account made
after the invite was sent.

#### `GET /api/workspaces/:workspaceId/invites` (owner)
`200 { "invites": [ { "id", "email", "role", "createdAt" } ] }`, by email.

#### `DELETE /api/workspaces/:workspaceId/invites/:inviteId` (owner)
Cancels it: `204`; `404` no such invite.

#### `GET /api/invites`
The signed-in person's pending invites:
`200 { "invites": [ { "id", "workspace": { "name", "slug" }, "role", "invitedBy": "owner@email", "createdAt" } ] }`.

#### `POST /api/invites/:inviteId/accept`
Joins with the invited role and removes the invite. With email verification on
(`docs/api/auth.md` §1e) the caller's address must be confirmed first (`403`):
`200 { "workspace": { "id", "name", "slug" }, "role" }`. `404` if it isn't
theirs, has expired or is gone.

#### `DELETE /api/invites/:inviteId`
Declines it: `204`; `404` as above.
