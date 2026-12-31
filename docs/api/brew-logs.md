# 6. Brew Logs

> Part of the API spec. Conventions, auth rules and the section index are in
> [README.md](README.md); a bare `§N` refers to that index.

A brew log records one actual brew: what was used, what happened, and how it
tasted. The pour-over timer's **Finish & Save** creates one. Logs are what the
LLM analysis (§8) and parameter suggestions read.

**Permissions:** any member can read. Owners can create, edit and delete any
log. Baristas can create logs and edit or delete **their own** (`403`
otherwise). Viewers are read-only. The log's `userId` is always the caller who
created it and can't be changed.

**Brew log object** (returned by every endpoint below):

```json
{
  "id": "uuid",
  "workspaceId": "uuid",
  "userId": "uuid",
  "beanId": "uuid",
  "recipeId": "uuid",
  "timestamp": "2026-10-18T08:55:00.000Z",
  "actualDoseGrams": 15,
  "actualWaterGrams": 250,
  "actualIceGrams": null,
  "targetDoseGrams": 15,
  "targetWaterGrams": 250,
  "targetIceGrams": null,
  "actualYieldGrams": 225,
  "vesselId": "uuid",
  "vesselWeightGrams": 312.5,
  "tdsPercent": 1.38,
  "actualTempC": 93,
  "stepTempShiftC": null,
  "grinderId": "uuid",
  "waterProfileId": "uuid",
  "actualGrindSetting": 18,
  "grindRpm": null,
  "beanWeightInGrams": 15.2,
  "groundWeightOutGrams": 15,
  "actualTimeSec": 150,
  "steeping": false,
  "steepTemp": null,
  "dilutionRatio": null,
  "dilutedWith": null,
  "jarWaterGrams": null,
  "steepMinHours": null,
  "steepMaxHours": null,
  "expectedFinishMinSec": null,
  "expectedFinishMaxSec": null,
  "rating": 3,
  "tastingNotes": "Sour, thin body",
  "drinkRating": null,
  "drinkTastingNotes": null,
  "quickTastes": null,
  "bean": { "id": "uuid", "roasterName": "Onyx Coffee Lab", "beanName": "Southern Weather", "batchNumber": null, "decaf": false, "species": ["arabica"], "roastLevel": "light" },
  "recipe": { "id": "uuid", "name": "House V60", "expectedYieldGrams": 220, "style": { "id": "uuid", "name": "Pour over", "brewsLike": "pour_over" }, "methodKind": "filter" },
  "grinder": { "id": "uuid", "name": "Comandante C40", "dialStyle": "plain", "clicksPerTurn": null, "numbersPerTurn": null, "clicksPerNumber": null, "numbersBackwards": false },
  "waterProfile": { "id": "uuid", "name": "Third Wave Water (classic)" },
  "vessel": { "id": "uuid", "name": "Glass carafe" },
  "brewerId": "uuid",
  "brewer": { "id": "uuid", "name": "V60", "kind": "filter" },
  "style": { "id": "uuid", "name": "Pour over", "brewsLike": "pour_over" },
  "drink": { "id": "uuid", "name": "The Atlas", "hasIngredients": true },
  "servingSize": null,
  "servingUnit": null,
  "marks": [],
  "tools": [{ "id": "uuid", "name": "Rinsed paper filter" }],
  "problems": [{ "id": "uuid", "name": "Slow drawdown / stalled bed" }],
  "flavors": [{ "key": "fruity.citrus.lemon", "label": "Lemon" }, { "key": "sour_fermented.sour", "label": "Sour" }],
  "brewedBy": { "id": "uuid", "email": "barista@example.com", "name": "Jo" },
  "analyzed": false,
  "analysisDueAt": "2026-10-23T09:15:00.000Z",
  "analysisError": null,
  "batchFinishedAt": null,
  "suggestionId": "uuid",
  "suggestionRoute": 1,
  "experimentId": null,
  "experimentOption": null,
  "experimentCountsAsBrew": false,
  "sweetness": 4,
  "acidity": 3,
  "body": null,
  "bitterness": 2,
  "clarity": null,
  "forMe": true,
  "guests": [{ "id": "uuid", "name": "Sam" }],
  "unnamedGuests": 0,
  "servingCount": 0,
  "pouredGrams": 0
}
```

`bean`'s `decaf` and `species` are for the caffeine estimate, worked out by
clients (§11, "How the client counts"), and `roastLevel` (or `null`) for a
yield estimate when none was measured. `recipe` is `null` when `recipeId` is
`null` (no recipe used, or the recipe was deleted later); its `expectedYieldGrams` is the recipe's current estimate (or
target, for espresso), for comparing with the measured `actualYieldGrams`,
`style` is its style (`{ id, name, brewsLike }`, §5e, or `null`), whose
`brewsLike` decides how extraction yield is worked out, and `methodKind` is its brewer's kind. `grinder` is
`null` when no grinder was recorded; an archived
grinder still appears here. It carries the grinder's dial fields (`grinders.md`
§3b, "Dial style"), so a client can write `actualGrindSetting` the way the dial
does. `waterProfile` (`{ "id", "name" }`, §3c) is the
water used, or `null`; archived ones still appear. `vessel`
(`{ "id", "name" }`, §3g) is what the yield was weighed in, or `null`;
archived ones still appear. `brewerId` / `brewer` (`{ "id", "name",
"kind" }`, archived ones included) is the brewer it was made with: set by the
API from the recipe, kept if the recipe later moves or is deleted, and `null`
for a brew without a recipe. `style` (`{ "id", "name", "brewsLike" }`, §5e,
or `null`) is the style it was **brewed as**, the same way: set from the
recipe, follows a change of this brew's `recipeId` (re-sending the same
recipe keeps it), and kept when the recipe
is later restyled or deleted (`recipe.style` is the recipe's style now).
It's `null` when the recipe had none, or a custom style was deleted. It
decides whether the brew is a cold brew batch (§6c), and the list's
`styleId` filter. Brews from before it was kept (migration 0118) took
their recipe's style at the time. `drink`
(`{ "id", "name", "hasIngredients" }`) is the drink it was for, or `null`;
`hasIngredients` tells clients to show the shot and the drink tasting apart. `marks` lists
the timer's marks (`{ "kind", "stepOrder", "atSec" }`, `stepOrder` `null`
except for `step_end`), earliest first. `tools` lists the prep tools used
(§3d, `{ "id", "name" }`, archived ones included) in checklist order; `[]`
when none were recorded. `problems` lists what went wrong (§6b,
`{ "id", "name" }`, archived ones included) in list order; `[]` when none
were recorded. `flavors` lists the coffee's flavors picked on the
workspace's wheel (§2c) as `{ "key", "label" }`, in the wheel's order;
`label` is the wheel's now, or for a flavor it no longer has, the one saved
when it was picked (those come last). `[]` when none were picked. `userId` and `brewedBy` are `null` when the brewer deleted their
account. Such logs can only be edited or deleted by owners. `analyzed` says
whether it has at least one AI suggestion; `analysisDueAt` is when an
automatic analysis is due (auto-analyze, §8), else `null`; `analysisError`
says why the last analysis failed or wasn't made (e.g. the daily cap), else
`null`, cleared when it's asked for again. `jarWaterGrams` (≥ 0, one decimal, or `null`) is water
added to a long cold brew batch's whole jar (§6c); dilution normally happens
in each glass. `batchFinishedAt`, `servingCount` and `pouredGrams`
are a long cold brew batch's (§6c): when it was marked finished (else
`null`), how many servings were logged from it, and the concentrate they
took in grams; `0` for any other brew.

`suggestionId` and `suggestionRoute` are the Suggest parameters result and
route (its index in `routes`) whose values the brew used (**Use these
values**, `docs/api/analysis.md` §8b), so its rating tells how that route
went; `null` when none was used. Sent on create or update, both together,
both set or both `null`: the suggestion must be one of this workspace's
beans', `done`, and have that route (one from before routes has only `0`),
else `400`. Deleting the suggestion clears `suggestionId`
(`suggestionRoute` is then meaningless). Not sent to the AI yet: learned
preferences (`BACKLOG.md` items 19–20) will use it.

`experimentId` and `experimentOption` are the experiment (§6d) the brew was
for and the option it brewed (`a`–`d`); `null` when none. Sent on create or
update, both together, both set or both `null`: the experiment must be one
of this workspace's, the brew's person's own, and have that option, else
`400`. Deleting the experiment clears only `experimentId`: the kept
`experimentOption` still marks the brew as an experiment cup, so it stays
apart as below.

`experimentCountsAsBrew` (default `false`) says whether an experiment's cup
also counts as a normal brew. Off, it's kept apart: left out of Insights,
the brew counts in recaps (which count experiment brews separately either
way), and the AI's brew history, profile and learned preferences. It still
uses up bean stock and shows in the Journal, marked as an experiment.
Ignored when `experimentOption` is `null`.

**Taste attributes:** `sweetness`, `acidity`, `body`, `bitterness` and
`clarity`, whole numbers 1–5 or `null` (not scored), for any brew. An
experiment's results compare them by option (§6d). Not sent to the AI yet
(`BACKLOG.md` item 72, phase 4).

**Who it's for** (backlog 67): `forMe` (default `true`) says whoever logged
it drank some; `guests` lists the named guests it was for (§2d,
`{ "id", "name" }`, archived ones included) by name, `[]` when none;
`unnamedGuests` (0–50, default `0`) counts the others. Its volume and
caffeine split equally among them, so a brew for you and Sam counts half as
drunk by you (Insights and recaps, in a later phase). Rating, best brew and
brew counts stay with whoever logged it. A brew is always for someone:
`forMe: false` with no guests is a `400`. Deleting a guest makes them one of
the brew's unnamed guests, so the split stays the same. Not sent to the AI.

## `GET /api/workspaces/:workspaceId/brew-logs`

- **Auth Required:** `true` (any member)
- **Query (all optional):** `beanId`, `recipeId`, `brewerId` (filters);
  `styleId` (brews brewed as that style: the log's own `style`); `status`: `steeping`, `unrated` (finished, with no rating and
  no drink rating) or `unanalyzed` (finished, with no AI analysis);
  `mine=1` (only the caller's brews); `from`, `to` (ISO dates, inclusive, on
  the brew's own local date as Insights counts it: by the workspace's time
  zone when its `utcOffsetMinutes` is unknown, CLAUDE.md rule 16; `from` after `to` is a `400`); `limit`
  (1–100, default 50); `offset` (default 0).
- **Success (`200 OK`):** `{ "brewLogs": [ ...brewLog ], "total": 123 }`, newest
  `timestamp` first. `total` counts all matches, ignoring `limit`/`offset`.
- **Errors:** `400` invalid query.

## `GET /api/workspaces/:workspaceId/brew-logs/repeats`

The brew page's quick repeat buttons: the newest brew of each of the last
`n` different things brewed, searched over **the caller's own** brews
(Repeat a brew only ever offers your own; owners included) and grouped in
SQL, so only the picked brews are sent.

- **Auth Required:** `true` (any member)
- **Query (all optional):** `by`, what makes two brews different (the
  caller's `repeatButtonsBy`, `auth.md` §1; default `made`):
  - `made`: a drink brew by its drink; a plain brew by its brewer's method
    (the brewer's `methodId`, else its `kind`); no brewer is one group;
  - `brewer`: the drink (or plain) and the brewer;
  - `recipe`: as `brewer`, and the recipe;
  - `coffee`: as `recipe`, and the bean's roaster + name (trimmed, case
    ignored), so batches of one coffee are one group.

  `n`: how many (1–6, default 3).
- **Success (`200 OK`):** `{ "brewLogs": [ ...brewLog ] }`, each the newest
  of its group, newest `timestamp` first.
- **Errors:** `400` invalid query.

## `GET /api/workspaces/:workspaceId/brew-logs/:brewLogId`

- **Auth Required:** `true` (any member)
- **Success (`200 OK`):** `{ "brewLog": { ...brewLog, "latestAnalysis": LlmAnalysis | null } }`,
  where `latestAnalysis` is the newest `llm_analyses` row for this log.
- **Errors:** `404` log not in this workspace.

## `POST /api/workspaces/:workspaceId/brew-logs`

- **Auth Required:** `true` (role `owner` or `barista`)
- **Body:**
  ```json
  {
    "beanId": "uuid",
    "recipeId": "uuid",
    "timestamp": "2026-10-18T08:55:00.000Z",
    "actualDoseGrams": 15,
    "actualWaterGrams": 250,
    "actualYieldGrams": 225,
    "actualTempC": 93,
    "grinderId": "uuid",
    "waterProfileId": "uuid",
    "drinkId": "uuid",
    "actualGrindSetting": 18,
    "actualTimeSec": 150,
    "rating": 3,
    "tastingNotes": "Sour, thin body"
  }
  ```
  - Required: `beanId`, `actualDoseGrams`, `actualTimeSec`, and
    `actualWaterGrams`, except for **espresso**: when `recipeId` is an
    espresso recipe, `actualWaterGrams` must be absent/`null` and
    `actualYieldGrams` (the shot weight) is required.
  - `actualIceGrams` (optional, nullable, same rules as water): **flash
    chilled**, the ice in the server the hot water was brewed onto (§5).
    `actualWaterGrams` is then the hot water; the ratio is dose:(water + ice)
    and `actualYieldGrams` is the server weighed with the ice in it. Must be
    absent/`null` for espresso. A brew with ice takes **no TDS reading**:
    `tdsPercent` must be `null` when `actualIceGrams` is set (`400`), and it
    has no extraction yield.
  - `targetDoseGrams`, `targetWaterGrams`, `targetIceGrams` (optional,
    nullable, same limits as the actuals): what the brew **aimed for**, the
    batch the recipe or scale slider set before any overshoot (a 250 g target
    poured to 252 g sends 250 and 252). Repeating a brew restores these, not
    the actuals, so an overshoot isn't copied into the next brew (auth.md §1,
    repeatKeeps `doseWater`); the AI sees both (llm-contract.md §9). Without
    a recipe the client sends the amounts a repeat filled in (the earlier
    brew's target, whatever is typed over them), or else the typed ones.
    `null` on brews logged before migration 0138.
    Water and ice must be absent/`null` for espresso (`400`).
  - `marks` (optional, default `[]`): when things actually happened, recorded
    by the timer: `[{ "kind": "first_drop", "atSec": 7.4 }, { "kind":
    "step_end", "stepOrder": 1, "atSec": 52 }]`. `kind` is one of
    `MARK_KINDS`; `atSec` is 0–`actualTimeSec` with at most 1 decimal.
    - `first_drop`: espresso brews only, at most one, no `stepOrder`. It can
      also be typed into the log form after the shot.
    - `step_end`: the real end of a step that waited for a tap or was logged,
      or of a held step ended with Next (`stepOrder` 1–50, at most one per
      step); needs a `recipeId`.
    - `step_hold` / `step_resume`: a timed step held on the timer, its
      countdown stopped until it was resumed (`docs/timer_architecture.md`
      §3). Per step (`stepOrder` 1–50, needs a `recipeId`) they alternate,
      starting with a hold, each later than the last, at most 10 holds; the
      last hold may have no resume (ended by a `step_end`, or the brew
      finished while held). The list holds at most 1,051 marks.
  - `drinkId` (optional, nullable): the drink this brew was for, in this
    workspace. With a `recipeId`, the recipe's brewer must be of the drink's
    kind (any such brewer). A plain brew (just the V60) has no drink.
  - `servingSize` / `servingUnit` (optional, nullable; same rules as on a
    drink, both or neither): the size made, when a drink was scaled from its
    default. Only with a `drinkId`; on `PATCH`, checked against the log after
    the change when any of the three is sent.
  - There is no brewer field: the log takes its recipe's brewer. Unknown
    fields (e.g. the old `machineId`) are rejected.
  - `toolIds` (optional): the prep tools used (§3d), each once, all from this
    workspace (archived ones accepted). A tool's `methodKind` isn't checked
    against the recipe; it only decides where the checklist shows it. On
    `PATCH` the list replaces the old one; `[]` clears it.
  - `problemIds` (optional): what went wrong (§6b), with the same rules as
    `toolIds`: each once, all from this workspace (archived accepted), the
    method not checked, replaced on `PATCH`.
  - `forMe` (optional boolean), `guestIds` (optional, up to 50) and
    `unnamedGuests` (optional integer 0–50): **who it's for** (above).
    `guestIds` are guests of this workspace (§2d, archived accepted), each
    once, replaced on `PATCH`. Leaving `forMe` off and naming nobody is a
    `400`; on `PATCH`, checked against the log after the change when any of
    the three is sent.
  - `flavors` (optional): **the coffee's flavors**, picked on the
    workspace's flavor wheel (§2c: the built-in `FLAVORS`,
    `@barista/shared/flavors`, or its own lexicon), as keys, each once. A
    key must be on the current wheel (`400` otherwise), except that editing
    a brew can keep a pick it already had after the wheel changed. Each
    pick is stored with its label and place at the time. The wheel has up to three
    rings and its dots give each key's place (`"fruity.berry.blueberry"`
    sits under `"fruity.berry"`, under `"fruity"`); a pick can be from any
    ring, so "Berry" alone says berry without saying which. The built-in
    wheel includes off flavors (`off.*`, papery, rubber…), which overlap
    with problems on purpose: problems are what went wrong while brewing,
    these are what's tasted. Like `rating` and `tastingNotes`, they
    describe the coffee on its own (not the finished drink), and
    `tastingNotes` stays alongside for anything the wheel doesn't have.
    Replaced on `PATCH`; `[]` clears it.
  - `beanId`, plus `recipeId`, `grinderId` and `waterProfileId` (all
    optional, nullable), must belong to **this** workspace. An archived grinder
    or water profile is accepted (e.g. when logging an old brew afterwards);
    clients just don't offer them for new brews, and start on the default
    water profile (§3c) if there is one.
  - `timestamp` is optional (default: now). Backdating is allowed so a brew
    can be logged afterwards, but it can't be more than 5 minutes in the
    future (allowing for clock skew).
  - `utcOffsetMinutes` (optional, nullable): the logging device's offset
    from UTC in minutes, from −720 to 840 (e.g. `-420` for PDT). The worker
    uses it to get the brew's local calendar date, which roast age is
    counted to (§9), since roast and freeze dates are local dates. Clients
    send `-new Date().getTimezoneOffset()`. Returned on every brew log.
  - Grams and °C follow the recipe rules in §5 (`actualDoseGrams` 0–1000,
    `actualWaterGrams` 0–10000, both > 0, max 2 decimals; `actualTempC` 0–100,
    max 1 decimal, nullable).
  - `stepTempShiftC` (optional, nullable, −100 to 100, 1 decimal): how far this
    brew's water temp was from the recipe's target, for the step temps that
    follow it (`recipes.md` §5); `null` when none do or there's no difference.
    Clients fix it when the brew leaves setup, so changing the log's
    temperature afterwards doesn't change it. The AI sees the step temps
    moved by it, and the shift itself (`llm-contract.md` §9). On a brew logged
    before migration 0155 it moved every step temp: its recipe copy still has
    `stepTempsFollowBrew`, or it has no copy at all.
  - **Recipe copy** (`recipeCopy`, stored, never sent or returned): the API
    keeps a copy of the recipe on the log when it's created, and again
    when `PATCH` changes `recipeId` to a different recipe (`null` clears
    it). Re-sending the same `recipeId`, other edits, and later edits or
    deletion of the recipe all leave it. It holds what
    the AI judges a brew against: name, brewer, style, kind, targets
    (dose, water, ice, temp, expected yield), finish and first-drop windows,
    cold-style fields, flow unit, step time scaling
    and the steps with their offsets, all as the recipe wrote them (`RecipeCopy`,
    `@barista/shared/recipeCopy`). It leaves out grind starting points,
    notes and the finish offset. The app's screens and Repeat brew use the
    current recipe; only the AI uses the copy (`llm-contract.md` §9). Logs
    from before migration 0109 have none and are read against the live
    recipe.
  - `actualYieldGrams` is the **measured** beverage weight: optional,
    nullable, same rules as water. Unlike the recipe's rough
    `expectedYieldGrams`, it's a measurement, and clients show it against the
    recipe's expected yield.
  - `vesselId` / `vesselWeightGrams` (optional, nullable, both or neither,
    only with an `actualYieldGrams`; on `PATCH`, checked after the change
    when any of the three is sent): the vessel the yield was weighed in
    (§3g, of this workspace, archived ones accepted) and the weight
    subtracted, same rules as water. `actualYieldGrams` is always already
    **net** of it, for filter and espresso alike: clients take the total
    weighed, subtract the vessel, and send both. The weight is the one used
    then, so re-weighing the vessel changes no past brew, and clients show
    the original total (yield + `vesselWeightGrams`) when editing. Deleting
    the vessel clears both; the yield stays. With ice, only the vessel
    comes off: the yield is still weighed with the ice.
  - `tdsPercent` (optional, nullable): a refractometer reading in %, > 0 and
    ≤ 30, max 2 decimals. **Extraction yield** isn't stored; clients and the
    worker (§9) work it out as `tdsPercent × beverage / actualDoseGrams`,
    rounded to 0.1 %. The beverage is `actualWaterGrams` for styles that brew
    like `immersion`, `cold_brew` or `ibrik` (custom ones by their `brewsLike`, §5e) (the liquid left in the grounds is as
    strong as the cup), else the measured `actualYieldGrams`; with no yield
    (or with ice, `actualIceGrams`) there's no extraction yield. Clients may also take a °Brix reading and
    convert it, `TDS = (0.0036 × Bx + 0.7897) × Bx − 0.0071` (as
    Beanconqueror does), rounded to 2 decimals; only `tdsPercent` is stored.
  - `grindRpm` (optional, nullable): the grinder's speed, an integer 50–5000,
    only with a `grinderId` whose grinder has `variableSpeed` (§3b), and
    within its `rpmMin`–`rpmMax` when it has a range. The range is checked
    only when `grindRpm` is sent, so an old brew stays editable after the
    range changes. On `PATCH` the grinder is checked against the log after
    the change, so moving a brew to a grinder without speed control means
    sending `grindRpm: null` too.
  - `beanWeightInGrams` / `groundWeightOutGrams` (optional, nullable, each
    on its own): the beans weighed before grinding and the grounds that came
    out, same rules as `actualDoseGrams`. When both are given, out can't be
    more than in (on `PATCH`, checked after the change). **Grinder
    retention** isn't stored: clients and the worker (§9) work it out as
    in − out. `actualDoseGrams` stays the dose that went into the brew. This
    is coffee left in the grinder, not the water the spent grounds keep
    (which the yield estimate uses, §5).
  - **Cold styles** (§5e):
    - `steeping` (boolean, default `false`): a long cold brew (cold brew,
      Kyoto drip) is saved when it starts, with `steeping: true`.
      `timestamp` is the start, `actualTimeSec` is usually `0`, and there's
      no rating yet. It's **finished** with a `PATCH` sending
      `steeping: false` plus its steep time, yield, TDS, dilution and
      rating. The yield is the **concentrate made**, weighed after
      straining. It stays optional, but clients ask for it on Finish and on
      a finished batch without one, since a batch's servings and stock are
      worked out from it (backlog item 14). Unweighed, clients estimate it
      (`frontend/src/lib/batch.ts`) and show it with "≈".
      Easy mode's **It's ready** sends only `steeping: false` and the time
      since `timestamp` as `actualTimeSec`, at most 7 days, and doesn't ask
      for the yield.
    - A finished brew can be set back with `steeping: true`; easy mode's
      Undo does so, with the `actualTimeSec` from before. Its steep reminder
      is still sent if it wasn't due yet, and no new one is queued.
    - A steeping brew can't be analyzed (§8 `409`), and the AI leaves it
      out of other brews' history (§9). `POST` with `steeping: true` also
      queues the **steep reminder** when the recipe has a window (§1b). The
      reply adds `steepReminder`: `queued`, `off` or `unavailable`.
    - `steepTemp` (`fridge` | `room`), `dilutionRatio` (> 0, ≤ 10, 1
      decimal) and `dilutedWith` (`water` | `milk` | `ice` | `other`), all
      nullable: where it steeped and how it was served (1 :
      `dilutionRatio`). The dilution is accepted on any brew: clients ask
      for it on cold styles and on a concentrate's brews (recipes.md §5),
      whose `tdsPercent` is the concentrate's, before diluting.
    - **The brew's window**, `POST` only (not changed by `PATCH`, `400`),
      so the steep reminder queued at the start stays right:
      `steepMinHours` / `steepMaxHours` (0.5–72, 1 decimal) for a long
      brew, `expectedFinishMinSec` / `expectedFinishMaxSec` (0–86400 s)
      for any other timed brew (espresso: the shot time). Each pair is
      both or neither (`null` both for no window), min ≤ max. Clients
      start from the recipe's (the finish window shifted for the batch
      with `stepTimeScaling`, recipes.md §5), let it be changed before the
      brew starts, and send the window the timer used, changed or not.
      Left out, a steeping brew takes its recipe's steep window; the
      finish window stays `null` (brews from before this was on every
      brew, which Insights judges by the recipe's). The steep
      reminder and "ready from" use the brew's `steepMinHours`. Brews from
      before migration 0059 got their recipe's steep window then.
  - `actualTimeSec`: integer 0–604800 (7 days, for long steeps). `rating`: **0.5–5 in steps
    of 0.5** (3.5 is fine, 3.25 a `400`), nullable; whole stars before
    migration 0083 carry over. The workspace's `ratingStep`
    (`workspaces.md` §2) only changes how clients enter it. `actualGrindSetting` (nullable): the number on the grinder's
    dial, 0 ≤ x < 10000 with at most 2 decimals, as in `grindSettings` (§5);
    text is a `400`. With a `grinderId` whose dial has turns (`grinders.md`
    §3b, "Dial style") it is the total clicks from zero, a whole number from
    0 to 9999, else `400`. On `PATCH` that is checked when `grinderId` or
    `actualGrindSetting` is sent, against the log after the change.
    `tastingNotes` ≤ 5000 chars, nullable, and blank
    becomes `null`. `rating` and `tastingNotes` are
    **the coffee tasted on its own**.
  - `drinkRating` (0.5–5 in steps of 0.5, as `rating`) and `drinkTastingNotes` (≤ 5000), both optional and
    nullable: **the finished drink**, for a brew made for a drink (`400`
    otherwise; on `PATCH`, checked against the log after the change, so
    clearing the drink means clearing these too). Clients show both groups when
    the drink has ingredients; for a milk drink the straight tasting is
    optional (only if the shot was tasted on its own).
  - `quickTastes` (optional, nullable): easy mode's one-tap verdicts
    (`docs/specs/features/F-EASY-MODE.md`), a list of `just_right`,
    `too_sour`, `not_sour_enough`, `too_bitter`, `not_bitter_enough`,
    `too_sweet`, `not_sweet_enough`, `too_weak`, `too_strong`, such as
    `["too_sour", "too_weak"]`. Each at most once. `just_right` with another,
    or both sides of a pair (`too_strong` and `too_weak`), is a `400`. `[]`
    is stored as `null`. On `PATCH` a sent list replaces the old one; left
    out, the brew keeps its own. They are not a rating: a brew with only
    quick tastes is still `unrated` in the list's `status` filter and isn't
    analyzed automatically.
  - `remindToRate` (optional boolean, `POST` only, not stored): **Rate
    later**. Queues a reminder to rate this brew after the caller's delay
    (§1b), if they have reminders on and an enabled channel. The reply then
    adds `reminder`: `"queued"`, `"off"` or `"unavailable"`. The brew is
    saved either way.
  - `id` (optional UUID, `POST` only): the new brew's id, made up by the
    client. Left out, the server makes one. See **Saving once**.
- **Saving once:** a client that got no answer can send the same request
  again with the same `id`. If the first one was saved, the reply is the
  same `201` with that brew, and nothing happens twice: no second brew, no
  grams taken from the bean again, no second reminder, notice or automatic
  analysis. This also holds for two copies sent at the same moment.
  - The saved brew isn't changed, even if the second request has other
    values. Use `PATCH` for that.
  - `reminder` and `steepReminder` then say `"queued"` when the caller's
    settings allow the reminder. The queue isn't checked again.
  - If the brew was deleted in between, its `id` is free and the brew is
    saved again.
- **Success (`201 Created`):** `{ "brewLog": { ...brewLog } }` (plus
  `reminder` when `remindToRate` was sent)
- **Errors:** `400` invalid body, or `beanId`/`recipeId`/`grinderId`/
  `waterProfileId`/`vesselId`/`toolIds`/`problemIds`/`guestIds` not in this
  workspace, or the brew is for nobody; `403` viewer; `409` the `id` belongs
  to a brew that isn't the caller's own in this workspace. The message is
  always the same and doesn't say whose brew it is.
- **Bean stock:** logging a brew takes its grams from the bean's
  `inventoryWeightGrams`: `beanWeightInGrams` when given, else
  `actualDoseGrams`, rounded to whole grams, never below 0. A `PATCH` that
  changes the bean or either weight gives the old grams back to the old bean
  and takes the new ones; a `DELETE` gives them back (so a bean emptied to 0
  can come back above what was really left). Backup restores and list
  imports don't change stock. A brew that takes the workspace's home roasts
  below `roastedLowStockGrams` sends a notice (`notifications.md` §1b,
  "Low roasted stock").

## `PATCH /api/workspaces/:workspaceId/brew-logs/:brewLogId`

- **Auth Required:** `true` (owner, or the barista who created it)
- **Body:** any non-empty subset of the `POST` fields, with the same rules
  (not the ones marked `POST` only).
  Unknown fields are rejected. `marks`, if present, replaces the whole list
  (`[]` clears it). Sending `recipeId` also sets the log's brewer to that
  recipe's. The espresso rule is checked against the log as it is after the
  change, but only when the request sends `recipeId`, `actualWaterGrams`,
  `actualIceGrams`, `targetWaterGrams`, `targetIceGrams`, `actualYieldGrams`
  or `marks` (marks must also fit within
  `actualTimeSec`), and so is TDS with ice when it sends `actualIceGrams` or
  `tdsPercent`, so editing the notes of an old log whose recipe later moved to another
  brewer still works.
- **Success (`200 OK`):** `{ "brewLog": { ...brewLog } }`
- **Errors:** `400` invalid or empty body, or `beanId`/`recipeId` not in this
  workspace; `403` viewer, or a barista editing someone else's log; `404` log
  not in this workspace.

## `DELETE /api/workspaces/:workspaceId/brew-logs/:brewLogId`

Deletes the log, its `llm_analyses` and its servings (§6c), by cascade.
Clients confirm first when it has servings (`servingCount`).

- **Auth Required:** `true` (owner, or the barista who created it)
- **Success (`204 No Content`)**
- **Errors:** `403` viewer, or a barista deleting someone else's log; `404` log
  not in this workspace.
