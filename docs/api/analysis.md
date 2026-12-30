# 8. LLM Brew Analysis / Parameter Suggestions

> Part of the API spec. Conventions, auth rules and the section index are in
> [README.md](README.md); a bare `§N` refers to that index.

## `POST /api/brew-logs/:brewLogId/analyze`

Queues a background BullMQ job in Redis to analyze that one brew log (no
earlier brews are sent, §9), returning starting parameter suggestions for
the next brew.

- **Auth Required:** `true` (role `owner` or `barista` in the brew log's
  workspace)
- **Body (optional):** `{ "note": "Tasted papery today." }`, a one-off note
  for the AI (up to 500 characters, `docs/api/auth.md` §1c). The prompt is
  the brew's barista's own (§1c), whoever asks, so only the brew's barista
  can add a note (SEC-120); anyone else gets `400`.
- **Success Response (`202 Accepted`):**
  ```json
  {
    "status": "queued",
    "jobId": "bullmq-job-id",
    "message": "Brew analysis queued."
  }
  ```
- **Errors:** `400` a note on someone else's brew; `404` brew log not found or not in a workspace the caller
  belongs to (same message, and the same single query, for both, so neither
  body nor timing reveals whether the log exists); `403` viewer; `409` the
  brew is a cold brew still steeping (§6: finish it first), or it has no
  rating (`rating` and `drinkRating` both `null`) and the workspace keeps
  unrated brews from the AI (`aiHidden` has `analyzeUnrated`, §9); `503` the queue
  (Redis) is unavailable.
- **Duplicates:** while a log's analysis is waiting or running, another
  request returns `202` with the **same** `jobId` and queues nothing new. Once
  that job finishes (or finally fails), the log can be analyzed again, and each
  run adds a new `llm_analyses` row. (One already waiting or running keeps
  its note.)
- **While an automatic analysis waits** (auto-analyze, below): the request
  runs that job now instead of adding one (same `jobId`), as asked for, so
  the daily cap doesn't apply, with the note asked with. Asking also clears the brew's
  `analysisDueAt` and `analysisError` (§6).
- **Getting the result:** there is no job-status endpoint. The frontend polls
  `GET /api/workspaces/:workspaceId/brew-logs/:brewLogId` (§6) until
  `latestAnalysis` is newer than when it requested the analysis (by
  `createdAt`).

## `PUT /api/brew-logs/:brewLogId/analyses/:analysisId/feedback`

Was the advice useful? An owner or barista of the brew's workspace rates it.
- **Body:** `{ "helpful": true | false | null, "reason"?: "..." | null }`;
  `null` takes it back; `reason` up to 300 characters, trimmed.
- Saved with who gave it (`feedbackBy`, `feedbackReason`, `ratedAt`); it
  feeds that person's learned preferences (docs/api/llm-contract.md §9g)
  and, with `learn: "auto"`, queues learning.
- **Success (`200 OK`):** `{ "helpful": …, "feedbackReason": … }`.
- **Errors:** `400` bad body; `403` a viewer; `404` no such analysis on
  this brew; `409` the person's Learn about me is off (docs/api/auth.md §1d)
  and it isn't taking one back.

## Auto-analyze

Owners switch it on under Settings → **AI** (`autoAnalyze`,
`autoAnalyzeDelayMinutes`, `autoAnalyzeDailyCap`; `docs/api/workspaces.md`
§2). Then:

- **A rated brew** saved with `POST …/brew-logs` (§6) queues an analysis
  `autoAnalyzeDelayMinutes` later (`0`: right away): a delayed job, same `jobId` as above, data
  `{ brewLogId, auto: true }`. The brew is read when the job runs, so edits
  made meanwhile are included; deleting the brew removes the waiting job.
- **An unrated brew** (Rate later, or no rating given) and a cold brew still
  steeping queue nothing. The `PATCH` that gives it its first rating (quick
  rate, edit) or finishes the steep with one queues it to run now, unless
  it already has an analysis. Brews never rated cost nothing.
- While it waits, the brew log's `analysisDueAt` (§6) says when; it's
  cleared once the analysis is saved or skipped.
- **When the job runs** it's skipped (no API call) if auto-analyze was
  switched off meanwhile, or if the workspace has made
  `autoAnalyzeDailyCap` automatic analyses in the last 24 hours; then
  `analysisError` says "Not analyzed automatically: the workspace's daily
  limit was reached". Analyses asked for are never capped and don't count.
  Saved analyses record `auto: true`.
- Queueing never fails the save: if Redis is unavailable the brew just
  isn't analyzed automatically.

**Failures:** when every attempt fails, the brew log's `analysisError`
says so ("The AI service couldn't be reached", or "The AI service refused
the request" for a rejected key or model); the worker's log has the
details. Asking again (`POST …/analyze`) clears it.

## 8b. Suggest parameters

On the brew page, before brewing: starting values for the brew being set
up (bean, recipe, grinder, batch), from the earlier brews the barista
picks, each sent with its latest analysis (§9b). The batch (how much to
brew) is the barista's: the AI keeps it and suggests a ratio for it.
Saved in `parameter_suggestions` (`docs/schema.md`), pending until the
worker fills in the result. Always asked for, so the auto-analyze cap
doesn't apply.

**Sources** (`SUGGEST_SOURCES`, `@barista/shared/schema`), newest first, at
most `maxBrews` (1–20), without brews still steeping (and without unrated
ones when the workspace keeps them from the AI, `aiHidden`
`unratedHistory`, §9):

| `source` | Brews sent |
| --- | --- |
| `auto` | best match (the default): the tiers below, filled in order |
| `bag` | this bag's (this exact bean), any recipe |
| `bagRecipe` | this bag's with this recipe |
| `bagBrewer` | this bag's on this brewer (`brew_logs.brewerId`) |
| `bean` | every bag of this coffee, any recipe |
| `beanRecipe` | every bag of this coffee, with this recipe |
| `beanBrewer` | every bag of this coffee, on this brewer |
| `brewer` | this brewer's, any bean |
| `recipe` | this recipe's, any bean |

A bag is one bean record (one bag, roast date or batch). The bean is every
bag of the same coffee in the workspace: the same roaster and bean name,
ignoring case and spaces at the ends, as Repeat brew's "next bag" does.
Until migration 0074 the `bean…` sources meant this exact bean; it renamed
them `bag…` in saved suggestions and workspace settings (a workspace on the
default got `bagRecipe`), so nothing compared differently.

**Best match** (`auto`) fills `maxBrews` tier by tier, newest first within
each tier, each tier only taking what's left; a brew is sent once, in its
first tier, tagged with it (`match`, §9b):

| `match` | Brews |
| --- | --- |
| `bagRecipe` | this bag, with this recipe |
| `beanRecipe` | the coffee's other bags, with this recipe |
| `beanBrewer` | every bag of this coffee, on this brewer (another recipe) |
| `bean` | every bag of this coffee, any recipe or brewer |
| `similarBean` | other coffees of the same roast level and process (the same origin first), with this recipe or on this brewer |
| `method` | this recipe's or this brewer's, any bean |

Without a recipe or brewer chosen, only `bean` and `similarBean` (any
recipe) apply. Every other source is an explicit filter and sends only its
own brews, with no fallback.

The workspace's defaults are `suggestSource` and `suggestMaxBrews`
(`docs/api/workspaces.md` §2, Settings → **AI**).

### `POST /api/workspaces/:workspaceId/parameter-suggestions`

- **Auth Required:** `true` (role `owner` or `barista`)
- **Body:**
  ```json
  {
    "beanId": "uuid", "recipeId": "uuid", "grinderId": "uuid", "source": "beanRecipe", "maxBrews": 5,
    "note": "Guests like it stronger.", "alternatives": ["recipe", "bean"],
    "batch": { "doseGrams": 22.5, "waterGrams": 375, "iceGrams": null, "yieldGrams": null }
  }
  ```
  - `beanId` required; `recipeId`, `grinderId` optional (or `null`). The
    brewer is the recipe's; without a recipe, `brewerId` may name one.
  - `source` and `maxBrews` optional: the workspace's defaults.
  - `mine` optional, default `true` (the brew page's **Only mine**, on by
    default): send only the asker's own earlier brews, in every tier and
    in `history`; `false` sends everyone's in the workspace. Saved as
    `onlyMine` (`false` on suggestions from before migration 0140, which
    sent everyone's).
  - `note` optional: a one-off note for the AI (up to 500 characters,
    `docs/api/auth.md` §1c). The prompt is the asker's own (§1c), saved as
    `requestedBy`.
  - `alternatives` optional: what else to suggest, each of `recipe`
    (another recipe for this bean), `brewer` (another brewer) and `bean`
    (another bean in stock for this recipe) at most once; `[]` for none.
    Default: the workspace's `suggestAlternatives`. Saved as
    `alternativesAsked`.
  - `batch` optional: the batch as planned, each amount in grams (over 0,
    saved to 0.1 g) or `null`. Filter: dose, hot water and ice; espresso:
    dose and shot weight (`yieldGrams`). Without one the worker uses the
    recipe's targets.
- **Success Response (`202 Accepted`):** `{ "suggestion": { ... } }`, the
  row below with `status: "pending"`. Queued on `parameter-suggestion`
  (job `suggest`, data `{ "suggestionId": "uuid" }`, 3 attempts with
  backoff, like an analysis).
- **Errors:** `400` an id that isn't the workspace's, a `source` that needs
  a recipe (`bagRecipe`, `beanRecipe`, `recipe`) or a brewer (`bagBrewer`,
  `beanBrewer`, `brewer`)
  without one, a `maxBrews` out of range, an unknown key; `403` viewer;
  `404` not a member; `503` the queue (Redis) is unavailable (nothing is
  saved).

### `GET /api/workspaces/:workspaceId/beans/:beanId/suggest-history`

Any member. The coffee's brew history, counted without the AI, for the
panel above Suggest parameters; the same counts are sent to the AI as
`history` (§9b, `summarizeHistory` in `@barista/shared/brewHistory`).
Every bag of the coffee, without brews still steeping; only the caller's
own brews unless `mine=0` (Only mine, as Suggest's `mine`).

- **Query:** `recipeId`, `brewerId` optional: marks those rows `current`.
  `mine` optional, `0` for everyone's brews in the workspace (a shop's
  shared history), `1` (the default) for the caller's own; anything else
  is a `400`.
- **Success Response (`200 OK`):**
  ```json
  {
    "history": {
      "brews": 6, "firstAt": "2026-08-02T07:10:00.000Z", "lastAt": "2026-10-03T07:40:00.000Z",
      "recipes": [
        { "id": "uuid", "name": "V60 Standard", "brewer": "V60", "brews": 4, "lastAt": "…", "bestRating": 4.5, "current": true,
          "best": { "grindSetting": 18, "grinder": "Comandante C40", "grinderDial": { "dialStyle": "plain", … }, "tempC": 94, "rating": 4.5, "at": "…" } }
      ],
      "brewers": [{ "id": "uuid", "name": "V60", "brews": 4, "lastAt": "…", "bestRating": 4.5, "current": true, "best": { …, "recipe": "V60 Standard" } }]
    }
  }
  ```
  - Rows most brewed first. `best`: the best-rated brew's settings, else
    the latest's (`rating` `null`). A brew without a recipe counts only
    under its brewer. A brewer row covers all its recipes, so its `best` also
    has `recipe`, the name of the one that brew used (`null` without one).
    `grinderDial` is that grinder's dial fields (`grinders.md` §3b, "Dial
    style"), which write `grindSetting`; `null` without a grinder. The AI isn't
    sent it.
- **Errors:** `404` not a member, or not a bean of this workspace.

### `GET /api/workspaces/:workspaceId/parameter-suggestions/:suggestionId`

Any member. The frontend polls it until `status` is `done` or `failed`.

A suggestion still `pending` after 10 minutes means the worker died. It is
marked `failed` ("The suggestion stopped before it finished") and its charge
is given back, once. This happens when it's next read, or when the person who
asked for it asks for another. A suggestion nobody was charged for (one from
an imported backup) gets nothing back. The brew page shows **Try again** under
a failed one.

If the worker finds that a queued suggestion was deleted before it called the
AI, it gives back the charge once.

- **Success Response (`200 OK`):**
  ```json
  {
    "suggestion": {
      "id": "uuid", "beanId": "uuid", "recipeId": "uuid", "brewerId": "uuid", "grinderId": "uuid",
      "source": "beanRecipe", "maxBrews": 5, "brewCount": 3,
      "batchDoseGrams": 22.5, "batchWaterGrams": 375, "batchIceGrams": null, "batchYieldGrams": null,
      "requestedBy": "uuid", "note": null, "alternativesAsked": ["recipe"],
      "status": "done", "error": null,
      "recap": "Brewed 6 times since August: 4 on V60 Standard (best 4.5★ at 18, 94 °C), 2 on the Kalita, which ran sour.",
      "reasoning": "The last two cups were sour at 20; one step finer and a degree hotter.",
      "nextStep": "Watch the drawdown: aim to finish by 3:00.",
      "confidence": "medium",
      "grindSetting": 19, "grindRpm": null, "tempC": 95, "ratio": 16,
      "routes": [
        { "label": "One step finer", "why": "Sour and thin: extract more.", "findings": ["sourStrong"], "grindSetting": 19, "grindRpm": null, "tempC": 95, "ratio": 16 },
        { "label": "Longer ratio", "why": "If it was heavy too, more water first.", "findings": ["sourStrong", "leverOrder"], "grindSetting": 20, "grindRpm": null, "tempC": 95, "ratio": 17 }
      ],
      "alternatives": [{ "kind": "recipe", "id": "uuid", "name": "Tetsu 4:6 (V60)", "why": "A lighter, more even pour for this washed Ethiopian." }],
      "feedback": { "suggestion": null, "routes": [null, { "vote": "down", "reason": "I never want cooler water" }] },
      "model": "gpt-…", "promptVersion": "2026-10-f",
      "createdAt": "2026-10-26T08:00:00.000Z", "completedAt": "2026-10-26T08:00:06.000Z"
    }
  }
  ```
  - `brewCount`: how many earlier brews were sent (`0`: the recipe and
    bean alone). `matches`: for `auto`, how many of them came from each
    tier (`{ "beanRecipe": 2, "similarBean": 3 }`); `null` otherwise.
  - `recap`: the AI's short look back at this coffee's history (how often,
    on what, what worked) and which brews the values lean on; `null` on
    suggestions from before it (prompt `2026-11-…`) and while pending.
  - `requestedBy`: who asked, whose AI prompt was used (`null` once their
    account is deleted); `note`: the one-off note, if any. `promptVersion`
    ends in `+custom` when either changed the prompt (`docs/api/auth.md` §1c).
  - `alternatives`: what else to try, at most one of each kind asked, each
    naming its row by `id` and `name` (as it was then) with `why`; `[]`
    when nothing stood out or none were asked for, `null` while pending.
    What can be suggested (§9b): the workspace's active recipes (on active
    brewers) and active brewers with an active recipe, other than this
    one; for `bean`, its other active beans with weight left
    (`inventoryWeightGrams` over 0).
  - `routes`: 1–3 ways to brew it (`MAX_SUGGESTED_ROUTES`; the AI is asked
    for 2–3, and one left the same as another is dropped), the main pick
    first, so where the research or the brews leave a real choice (more
    water or a finer grind for a sour cup) the barista picks rather than the
    AI. Each has a `label`, `why`, the research findings it follows
    (`findings`, keys of `@barista/shared/research`, `docs/api/llm-contract.md`
    §9; unknown keys and experiments are dropped) and its values. The top-level
    `grindSetting`, `grindRpm`, `tempC` and `ratio` are the first route's.
    Routes left the same as an earlier one once the values are checked are
    dropped. `null` while pending, and on suggestions from before routes
    (prompt `2026-11-c`), whose values are their only route.
  - The values (each route's) are for the grinder named (`grindSetting` `null` without one,
    or without a brew or starting point on it to go on); `ratio` is for the
    batch, `(water + ice) / dose` or for espresso shot weight / dose, `null`
    to keep the batch's; `grindRpm` only on a variable-speed grinder.
    Results are `null` while pending.
  - `failed`: `error` says why ("The AI service couldn't be reached", or
    "… refused the request"), shown with Try again.
  - `feedback`: likes and dislikes (below); `null` when none.
- **Errors:** `404` not a member, or not a suggestion of this workspace's
  beans (same message).

### `PUT /api/workspaces/:workspaceId/parameter-suggestions/:suggestionId/feedback`

**Feedback:** whether the person who asked liked the advice, on the whole
suggestion or one route, apart from how a brew made with it rated: some
advice is wrong for them before they brew it ("I never want cooler water").
Kept with the suggestion (`feedback`, and `feedbackAt` when it last
changed); the asker's latest votes go with their next suggestions, and with
`learn: "auto"` a vote queues the learning job (docs/api/llm-contract.md
§9g, docs/api/auth.md §1d).

- **Request Body:** `{ "route": 1, "vote": "down", "reason": "I never want cooler water" }`
  - `route`: the route's index, or `null` for the whole suggestion. A
    suggestion from before routes has route `0` only.
  - `vote`: `"up"`, `"down"` (`SUGGESTION_VOTES`), or `null` to take it
    back. `reason`: up to 300 characters (`MAX_FEEDBACK_REASON`), trimmed;
    empty or left out is `null`. Sending a vote replaces that one.
- **Success Response (`200 OK`):** `{ "suggestion": … }` as GET, with
  `feedback` `{ suggestion, routes }`: `routes[i]` is route `i`'s vote or
  `null`, the list ending at the last one with a vote; `feedback` is `null`
  once nothing is left.
- **Errors:** `400` bad body or no such route; `403` not the person who
  asked; `404` as GET; `409` not done yet, or a vote with the person's Learn
  about me off (docs/api/auth.md §1d; taking one back is fine).

**On the brew page** a small **Feedback** link sits under the suggestion
(and under an analysis), with Learn about me on, showing the votes given
(👍👎). It opens a dialog (`FeedbackDialog.vue`) with 👍/👎 and a reason
for the whole suggestion and each route (when there's more than one), and
a few quick reasons to tap; tapping the chosen thumb again takes it back.
Nothing shows inline, so it stays out of the way.

The brew page shows each route with its values, why, the findings it
follows (by title) and **Use these values**; with one route, it shows no
label. Using one fills its values in (temperature, the ratio, and the grind
when it's for the grinder chosen), hides the other routes, and they can be
changed as usual. **Dismiss** clears the suggestion. The brew saved then
records the suggestion and route it came from (`suggestionId`,
`suggestionRoute`, `docs/api/brew-logs.md` §6), so its rating tells how that
route went. The
ratio moves the batch around what it holds (`heldForRatio`,
`frontend/src/lib/suggest.ts`): espresso keeps the dose, which the basket
fixes, so the shot weight moves; a filter batch keeps what was typed last
(dose, water, drink size or cup), and untouched the recipe's water, so the
cup stays about the same size and the dose moves.

**Also suggest** (checkboxes under the pickers, ticked from the workspace's
`suggestAlternatives`, then as last left on the device) asks for
alternatives. They show under the values as **Or try**; tapping one
switches setup to that bean, recipe or brewer (keeping the drink when the
brewer can make it, `switchPlan` in `frontend/src/lib/brewChoice.ts`) and
clears the suggestion, since its values were for the setup before. One
that's gone or archived shows by name only.

## 8c. What was sent to the AI

Analyses and suggestions can keep a redacted snapshot of what the worker sent:
`request`, a JSON column on `llm_analyses` and `parameter_suggestions`,
built from the request itself (`analysisSent` / `suggestionSent`,
`worker/src/llm.ts`):

```json
{ "sections": ["core", "output", "…", "end"], "system": "You are an expert…", "input": { "bean": { "…": "…" }, "brew": { "…": "…" } } }
```

- `sections`: the prompt sections it was built from (`docs/api/llm-contract.md`
  §9 and §9b), in order; `system`: the system prompt as sent; `input`: the
  user message, as JSON.
- The person's own instructions and a request's note (`docs/api/auth.md` §1c)
  are saved as `[written by the person who asked; not shown to other members]`,
  since any member can read this (SEC-22).
- Older snapshots can contain personal text in the prompt or input. The
  worker adds `redactionVersion: 1` after redacting a new snapshot. The
  request endpoints return `null` for unmarked snapshots and omit the
  marker from visible snapshots. Migration `0148` deleted the unmarked
  snapshots that were stored. The analysis or suggestion stays in history.
- It's large (often 10-30 KB), so rows are returned without it: an
  analysis (`latestAnalysis`, §6) and a suggestion (§8b) carry
  `"hasRequest": true | false` instead, and it's read on its own.
- Backups and exports leave it out unless asked (`docs/api/backup.md` §2b,
  "What was sent to the AI").

### `GET /api/brew-logs/:brewLogId/analyses/:analysisId/request`
### `GET /api/workspaces/:workspaceId/parameter-suggestions/:suggestionId/request`

- **Auth Required:** `true` (any member)
- **Success Response (`200 OK`):** `{ "request": { ... } }`, or
  `{ "request": null }` when there's none.
- **Errors:** `404` not a member, or not an analysis of that brew / a
  suggestion of this workspace's beans (same message).

The journal's analysis card and the brew page's Suggest parameters card
have **What was sent to the AI** (`frontend/src/components/AiRequestDialog.vue`):
the section keys, the system prompt, and each part of the input folded.

## 8d. Preview what's sent

Before asking, see what would be sent: the same `{ sections, system,
input }` as §8c, built by the worker the same way as the real job
(`processAiPreview`, `worker/src/processor.ts`), so it's what would really
be sent, with the workspace's `aiHidden`. Nothing is sent to the AI and
nothing is saved.

- **Queue** `ai-preview` (`AI_PREVIEW_QUEUE`, `@barista/shared/jobs`), job
  `preview`, data `{ "kind": "analysis", "brewLogId": "uuid" }` or
  `{ "kind": "suggest", "suggestion": { ... } }` (the suggestion as POST
  §8b would save it: ids, `source`, `maxBrews`, the `batch…` amounts,
  `requestedBy`, `note` and `alternativesAsked`). An analysis preview may carry `note` too. Both
  use the same person's prompt as asking would (`docs/api/auth.md` §1c).
  Not retried; the return value is the request, or `null` when the brew
  or bean is gone. The backend waits for it (`job.waitUntilFinished`, up
  to 10 s, `AI_PREVIEW_TIMEOUT_MS`).

### `POST /api/brew-logs/:brewLogId/analyze/preview`
### `POST /api/workspaces/:workspaceId/parameter-suggestions/preview`

- **Auth Required:** `true` (role `owner` or `barista`, as for asking)
- **Body:** for an analysis optional `{ "note": "..." }` (your own brew only, §8); for a suggestion
  the same body as its POST (§8b), checked the same way (`resolveRequest`).
- **Success Response (`200 OK`):** `{ "request": { ... } }`, or
  `{ "request": null }` when there's nothing to preview.
- **Errors:** as for asking (`400`, `403`, `404`); `503` the queue (Redis)
  is unavailable; `504` the worker didn't answer in time.

**Preview what's sent** sits under Suggest parameters on the brew page, and
under Get AI suggestion on the saved brew and the journal entry; it opens
the same dialog as §8c (`AiRequestDialog.vue`, `preview`).

## 8e. A bean's review draft

"Suggest with AI" on a bean's Review: the AI drafts the Review, and suggests a
rating, from the brews the person picks. The request waits for the answer,
as a label read does (`bean-label.md` §4d); nothing is stored, and nothing
reaches the bean until the person uses it and saves. A workspace turns it
off with `beanReviews` and sets what the dialog starts with
(`beanReviewMaxBrews`, `beanReviewRatedOnly`, `beanReviewBrewers`,
`workspaces.md` §2), under Settings → **AI**.

### `POST /api/workspaces/:workspaceId/beans/:beanId/review-draft`

- **Auth Required:** `true` (role `owner` or `barista`)
- **Body** (all optional; left out, the workspace's):
  ```json
  { "brewerIds": ["uuid"], "maxBrews": 10, "ratedOnly": true, "note": "We mostly drank it with milk." }
  ```
  - `brewerIds`: only these brewers' brews; `null` for every brew, with or
    without a brewer. Left out, the workspace's `beanReviewBrewers`, or every
    brew when none of those match.
  - `maxBrews`: 1–30, newest first, of this bag only.
  - `ratedOnly`: only brews with a rating or a drink rating. Always on when
    the workspace hides `unratedHistory` (`llm-contract.md` §9).
  - `note`: a one-off note (`auth.md` §1c). There's no workspace default for
    it: standing instructions are under Settings → Your AI prompt.
- **Success (`200 OK`):**
  `{ "review": "…", "suggestedRating": 4, "brewCount": 8 }`, `brewCount`
  being how many brews were sent.
- **Errors:** `400` invalid body or a brewer outside the workspace; `403`
  viewer, or `beanReviews` off; `404` bean not found; `409` no brews match;
  `429` `ai_busy` or `ai_limit`; `502` the AI failed; `503` the queue (Redis) is unavailable; `504` no answer
  in time (`BEAN_REVIEW_TIMEOUT_MS`, default 60 s).

### `POST /api/workspaces/:workspaceId/beans/:beanId/review-draft/preview`

What asking would send (§8d): the same body and checks, `{ "request": { ... } }`.
Its preview job is `{ "kind": "beanReview", "review": { ... } }`.
