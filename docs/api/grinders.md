# 3b. Grinders

> Part of the API spec. Conventions, auth rules and the section index are in
> [README.md](README.md); a bare `§N` refers to that index.

Each workspace keeps its own grinders. Brew logs record which grinder was used
(§6), because a grind setting like `"20"` only means something for one
grinder. Recipes are grinder-neutral.

**Grinder object:**

```json
{
  "id": "uuid",
  "name": "Comandante C40",
  "notes": "Red Clix",
  "adjustment": "stepped",
  "dialStyle": "plain",
  "clicksPerTurn": null,
  "numbersPerTurn": null,
  "clicksPerNumber": null,
  "numbersBackwards": false,
  "settingMin": 0,
  "settingMax": 40,
  "stepSize": 1,
  "usualAdjustment": 2,
  "burrType": "conical",
  "burrSizeMm": 39,
  "power": "manual",
  "variableSpeed": false,
  "rpmMin": null,
  "rpmMax": null,
  "startingSetting": 20,
  "startingPoints": [
    { "method": "espresso", "style": null, "setting": 8 },
    { "method": "filter", "style": "cold_brew", "setting": 30 }
  ],
  "typicalSettings": [
    { "method": "filter", "style": null, "from": 22, "to": 28, "url": "https://example.com/c40" }
  ],
  "offsetMode": "learned",
  "offsetValue": null,
  "unavailableMethods": ["stovetop"],
  "archivedAt": null,
  "createdAt": "2026-10-18T09:00:00.000Z"
}
```

Everything after `name` is optional (`null` when unknown):

| Field | Values |
|---|---|
| `notes` | text, ≤ 255 chars, blank becomes `null` |
| `adjustment` | `stepped` (clicks/detents) or `stepless` (`GRINDER_ADJUSTMENTS`) |
| `dialStyle` | how the dial writes a setting (`DIAL_STYLES`): `plain` (default), `turns` (turns and clicks) or `numbers` (turns, numbers and clicks). Never `null`. See "Dial style" below |
| `clicksPerTurn` | `turns`: integer 2–1000. `numbers`: must equal `numbersPerTurn` × `clicksPerNumber`. `plain`: `null` |
| `numbersPerTurn`, `clicksPerNumber` | `numbers` only: integers 2–100 and 1–100. Otherwise `null` |
| `numbersBackwards` | boolean, default `false`, only with `numbers`: 1.9 is finer than 1.5, as on a 1Zpresso JX |
| `settingMin`, `settingMax` | the dial's range, numbers 0–9999 with ≤ 2 decimals; both or neither, min < max |
| `stepSize` | one step/click on the dial, > 0, < 1000, ≤ 2 decimals |
| `usualAdjustment` | how far the barista usually moves the dial when dialing in, in dial units (e.g. 2 on a C40, 0.5 on an Encore), > 0, < 10000, ≤ 2 decimals |
| `burrType` | `conical` or `flat` (`BURR_TYPES`) |
| `burrSizeMm` | integer 10–200 |
| `power` | `manual` or `electric` (`GRINDER_POWER`) |
| `variableSpeed` | boolean, default `false` (never `null`): the motor's speed can be set, so brews record it (`grindRpm`, §6) |
| `rpmMin`, `rpmMax` | the speed range, integers 50–5000; both or neither, min < max, and only when `variableSpeed` is `true` |
| `startingSetting` | the general starting point, on the dial like a grind setting (0 ≤ n < 10000, ≤ 2 decimals) |
| `startingPoints` | up to 20 `{ method, style, setting }`: `method` one of `METHOD_KINDS`, `style` `null` (every style of the method) or one of that method's styles (`STYLES_BY_KIND`, not `other`), `setting` like `startingSetting`; each (method, style) once. `[]` is stored as `null` |
| `typicalSettings` | up to 20 `{ method, style, from, to, url }`: `method` and `style` as in `startingPoints`, each (method, style) once; `from` and `to` like `startingSetting`, `from` < `to`; `url` the page they came from, an http(s) address of ≤ 1000 chars, or `null`. Every key is required. `[]` is stored as `null`. See "Typical settings" below |
| `offsetMode` | `learned` (default), `typed` or `off` (`OFFSET_MODES`). Never `null`. See "Calibration offset" below |
| `offsetValue` | a number with `typed`, otherwise `null`: −9999 to 9999, ≤ 2 decimals, whole clicks on a dial with turns. Positive is coarser |
| `unavailableMethods` | the methods it can't grind for, each of `METHOD_KINDS` once; `[]` is stored as `null` |

The range and step size are sent to the AI analysis so its reasoning can talk
in steps ("2 clicks finer"), the usual adjustment so it sizes a grind change
like the barista does (a hint, not a rule: it goes smaller when a brew is
nearly there; without a typed one, the move learned for the brew's method,
"usual-moves" below), and the speed range so it can suggest a speed; the rest is
reference. All go under Settings → AI "Grinder details"
(`docs/api/llm-contract.md` §9).

**Dial style** (`docs/specs/features/F-GRIND-DIAL.md`). On a `plain` dial a
setting is the number on the dial. A **dial with turns** (`turns` or
`numbers`) stores every setting as the total clicks from zero, so a higher
number is always coarser. On a Kingrinder K6 (60 clicks per turn), 2.42 is
stored as 162.

- `shared/src/grindDial.ts` (`@barista/shared/grindDial`) reads and writes the
  dial's way: `readDial`, `writeDial`, and `dialError` for the fields. The
  frontend uses the same file through `frontend/src/lib/grindDial.ts`.
- On a dial with turns, `settingMin`, `settingMax`, `startingSetting`, each
  starting point's `setting` and each typical setting's `from` and `to` must be
  whole numbers (0–9999), else `400`.
- A grinder **has history** when a brew, a recipe, a starting point, a typical
  setting, its range or an experiment's baseline holds a setting for it. A change that would give
  those settings another meaning needs a choice, `oldSettings` ("Changing the
  dial" below). Without it the answer is `409` and
  `"code": "dial_needs_choice"`, and nothing in that `PATCH` is saved. Switching
  between `turns` and `numbers` with the same `clicksPerTurn` only changes how
  settings are written, so it saves.

**Changing the dial** of a grinder with history. `oldSettings` says what the
saved numbers are:

- `totals`: they're already total clicks. The numbers stay: 162 is now written
  as 2.42. This is the only choice when going back to `plain` (`read` is a
  `400`).
- `read`: each is taken as the old dial wrote it and read again on the new one.
  2.42 on a plain K6 becomes 162.

`read` rewrites, all together or not at all:

- the grind setting of the grinder's brews;
- its recipe settings;
- experiments' base settings;
- its starting points, typical settings (which keep their `url`) and range;
- the settings on saved suggestions, with their routes;
- the settings on AI chats' proposal cards.

Text the AI wrote keeps its old numbers. An owner can always do it. A barista
can only when every brew and experiment with a setting for the grinder is their
own, else `403`.

- **An old "2.4".** It was stored as the same number as 2.40. On a new dial
  with more than 10 clicks per turn (`numbers`: more than 10 numbers per turn)
  it can mean 40 clicks or 4. `oneDecimal` says which: `tens` (40, the default)
  or `units` (4), for all of them.
- **A setting that can't be read, not a whole number,** such as 2.75 with 60
  clicks per turn: it's left as it is. It's then an **old setting**
  (`isOldSetting` in `grindDial.ts`), which isn't used for `last-setting` or
  the stats (§11). Editing the brew or recipe fixes it.
- **A whole number that can't be read:** nothing changes, and the answer is
  `409` with `"code": "dial_unreadable"` and the list in `unreadable`. Left
  alone it would look like a normal setting. Examples: 165 (2.45) when going
  from 60 to 40 clicks per turn, or 200 on a plain K6, which would be 200
  turns. On a saved suggestion or a chat card, which nobody can edit, such a
  setting is emptied instead.
- **A range whose two ends become the same setting** (the dial's range or a
  typical setting): also `dial_unreadable`, with both ends in the list.
  Example: 2.04 to 2.4 with 60 clicks per turn and `oneDecimal: "units"` would
  be 124 to 124.
- **A setting that comes out above 10 turns** isn't refused, but the preview
  lists it in `high`. An old 162 that was already total clicks would become
  162 turns, 9720 clicks.
- **Settings sent in the same `PATCH`** (range, starting points, typical settings) are already on
  the new dial. They replace the old ones and aren't converted, so don't send
  the ones that didn't change. Send the same ones to `dial-preview`.
- **From `plain` with `read`**, `usualAdjustment` and `stepSize` are cleared
  unless they're sent: they're distances on the old dial, not clicks.
- **From `plain` to a dial with turns**, with `read` or `totals` or without
  history, a typed calibration offset goes back to `learned` unless the body
  sends an offset. It is a distance on the old dial too.

In the app, the grinder form asks for this in a dialog
(`DialChangeDialog.vue`). It opens when a preview has any `examples` or
`unreadable`, so when something holds a setting. The form then sends only the
range, starting points and typical settings the person changed (the dialog's
preview gets them too), and `usualAdjustment` as typed in
the dialog when the old dial was a plain number. The dialog says when a typed
calibration offset isn't kept.

**Starting points.** What a recipe's grind for this grinder starts at
(clients only; the server stores them). When a grinder is added to a
recipe's starting points (§5) with no setting typed, the recipe form fills
in the row for the recipe's style, else the row for its method, else
`startingSetting`; the recipe then keeps its own number. Brew setup uses the
same fallback after the last setting and the recipe's own starting point
(§6). A grinder whose `unavailableMethods` includes a method is left out of
the grinder pickers for recipes and brews of that method; a recipe or brew
that already uses it keeps it, and the server doesn't refuse it. Neither is
sent to the AI: the recipe's own starting points are (`docs/api/llm-contract.md` §9).

**Typical settings.** The usual grind range for a brew method on this grinder
model, such as the one its maker gives. They count from the dial's true zero
and aren't the person's own settings: those are starting points.

- A recipe uses the row for its style, else the row for its method. The cold
  styles (`COLD_STYLES`: cold brew, Kyoto drip, rapid cold) use only a row of
  their own, since cold coffee is ground differently. `typicalSettingFor` in
  `shared/src/typicalSettings.ts` picks the row, and skips one with an old
  setting. "Suggest parameters" sends the range, shifted by the calibration
  offset, for a recipe with no brew and no starting point on the grinder
  (`docs/api/llm-contract.md` §9b).
- The grinder form drops a row's `url` when its numbers are typed over. The
  server stores what it's sent.
- After a dial change, one end can be an old setting next to a converted one,
  so `from` may then be higher than `to`. A backup keeps such a row. Saving the
  form asks to fix it.

**Calibration offset.** Two grinders of the same model can differ, because
their zero points do. The offset is how far this grinder's settings sit from
its typical settings. Positive is coarser. Example: well-rated filter brews at
78, 81 and 84 clicks against a typical 60–90 (middle 75) give 81 − 75 = 6.

- `offsetMode` says which offset is used:
  - `learned`: worked out from the brews each time, and never stored (`GET
    …/offset` below).
  - `typed`: `offsetValue`, for every typical setting.
  - `off`: none.
- Sending another `offsetMode` clears `offsetValue`. Sending `typed` without a
  value, or a value without `typed`, is a `400`.
- `offsetFor` in `shared/src/calibrationOffset.ts` gives the offset for one
  typical setting: the typed one, else the row's own learned one, else the
  middle of the other rows'. The typical range a suggestion gets is shifted by it.
- Recalibrate leaves a typed offset as it is, and its dialog says so. A learned
  one follows the shifted brews.
- The app shows the controls only when the workspace has a model, since only
  suggestions use the offset. What was learned always shows.

`createdAt` (read-only) is when the grinder was added; lists sort by it.

An **archived** grinder (`archivedAt` set) is hidden from pickers for new brews,
but past brews keep showing it, and it can be restored. Deleting one unlinks
the brews made with it (see `DELETE` below).

## `GET /api/workspaces/:workspaceId/grinders`

- **Auth Required:** `true` (any member)
- **Success (`200 OK`):** `{ "grinders": [ { ...grinder } ] }`: active ones
  first, then archived; each sorted by `name`.

## `POST /api/workspaces/:workspaceId/grinders`

- **Auth Required:** `true` (role `owner` or `barista`)
- **Body:** `{ "name": "Comandante C40", ...details }` (`name` trimmed,
  1–100 chars; the details from the table above, all optional and nullable)
- **Success (`201 Created`):** `{ "grinder": { ...grinder } }`
- **Errors:** `400` invalid body; `403` viewer; `409` a grinder with that name
  already exists in this workspace (case-insensitive).

## `PATCH /api/workspaces/:workspaceId/grinders/:grinderId`

- **Auth Required:** `true` (role `owner` or `barista`)
- **Body:** any non-empty subset of the `POST` fields plus
  `"archived": true | false`. `archived: true` sets `archivedAt` to now
  (unchanged if already archived); `false` restores it. The range is a pair:
  send both ends, or `null` for either to clear both; the RPM range works
  the same way. Setting `variableSpeed: false` clears the RPM range, and a
  range sent alone needs the grinder to already be variable speed (`400`
  otherwise). Brews keep the RPM they recorded.
  `offsetMode` and `offsetValue` are checked together with the stored ones too.
  The dial's fields are checked together with the stored ones. A new
  `dialStyle` clears the fields it has no use for, and sending one of those
  is a `400`. A dial change on a grinder with history also needs
  `"oldSettings": "read" | "totals"`, and `read` takes
  `"oneDecimal": "tens" | "units"` ("Changing the dial" above). Both are
  ignored when no saved setting changes its meaning.
- **Success (`200 OK`):** `{ "grinder": { ...grinder } }`
- **Errors:** `400`; `403` viewer, or a barista who may not rewrite the
  settings; `404` not in this workspace; `409` name taken, or with a `code`:
  - `dial_needs_choice`: a dial change on a grinder with history, without
    `oldSettings`.
  - `dial_unreadable`: some settings can't exist on the new dial, or a range's
    ends would become the same. `unreadable` lists them, as in the preview below.

## `POST /api/workspaces/:workspaceId/grinders/:grinderId/dial-preview`

What a dial change would do to the saved settings. It changes nothing.

- **Auth Required:** `true` (role `owner` or `barista`)
- **Body:** the new dial's fields, `oldSettings` (required) and `oneDecimal`,
  as for `PATCH`. Also the `settingMin`, `settingMax`, `startingSetting`,
  `startingPoints` and `typicalSettings` the same `PATCH` will send: what they
  replace is left out of the answer. No other fields.
- **Success (`200 OK`):**

```json
{
  "counts": { "brews": 12, "recipes": 2, "startingPoints": 1, "experiments": 0 },
  "examples": [{ "before": 2.42, "after": 162 }],
  "unreadable": [
    { "kind": "brew", "id": "uuid", "name": "Onyx Southern Weather", "day": "2026-10-12", "setting": 2.75, "blocks": false }
  ],
  "emptied": 0,
  "oneDecimal": { "setting": 2.4, "tens": 160, "units": 124 },
  "high": [
    { "kind": "brew", "id": "uuid", "name": "Onyx Southern Weather", "day": "2026-10-14", "setting": 162, "after": 9720 }
  ],
  "mayApply": true
}
```

  - `counts`: how many hold a setting for this grinder. `startingPoints`
    includes the general one. The range and typical settings aren't counted.
  - `examples`: up to five different settings, the newest brews' first, as
    stored before and after. Write `before` with the old dial and `after` with
    the new one.
  - `unreadable`: `kind` is `brew`, `recipe`, `experiment`, `startingSetting`,
    `startingPoint`, `typicalSetting`, `settingMin` or `settingMax`. `id` is the brew's, recipe's
    or experiment's, else `null`. `name` is the brew's coffee, the recipe's or
    experiment's name, or a starting point's or typical setting's method and style
    (`"filter cold_brew"`). `day` is the brew's own local day, else `null`.
    `blocks: true` refuses the change: a whole number, or an end of a range
    whose ends would become the same. The others are left alone.
  - `emptied`: how many settings on suggestions and chat cards would be
    emptied. Only the number, since chats are private.
  - `oneDecimal`: set when the saved settings include an old "2.4" (above),
    with one as the example and what it would become. `null` for a reading its
    dial doesn't have, and when there's nothing to ask.
  - `high`: with `read`, every setting that comes out above 10 turns, as in
    `unreadable`, with `after` as stored. Only a warning.
  - `mayApply`: whether the caller may save this choice.
- **Errors:** `400` a wrong dial or setting, or `read` for a `plain` one; `403` viewer;
  `404` not in this workspace.

## `POST /api/workspaces/:workspaceId/grinders/:grinderId/recalibrate`

Shifts the grinder's saved settings by a fixed amount, for when its zero point
was moved (`docs/specs/features/F-GRINDER-DATA.md`). With −3, an old 20 becomes
17. The opposite shift with the same range undoes it.

- **Auth Required:** `true` (role `owner`; a `barista` only when every brew and
  experiment it changes is their own. A finished experiment is never changed,
  and an open one only with `includeRecipes`)
- **Body**, every field required:
  `{ "shift": -3, "from": "2026-12-01", "to": null, "includeRecipes": true, "dryRun": true }`
  - `shift`: positive is coarser. −9999 to 9999 with ≤ 2 decimals, not 0; whole
    clicks on a dial with turns.
  - `from`, `to`: the first and last day of the brews to shift (`YYYY-MM-DD`,
    both included), or `null` for no limit. A brew's day is its own local day
    (`utcOffsetMinutes`), else the workspace's `timeZone`.
  - `includeRecipes`: also shift the recipe settings, the starting points and
    the base settings of open experiments: all of them, whatever the dates.
  - `dryRun`: `true` changes nothing.
- **Not shifted:** the dial's range, typical settings and a typed calibration offset, old settings the dial can't read, finished
  experiments, and settings the AI gave (suggestions and chat cards).
- **Success (`200 OK`)**, the same for a dry run and the change:

```json
{
  "counts": { "brews": 12, "othersBrews": 4, "recipes": 2, "startingPoints": 1, "experiments": 0 },
  "examples": [{ "before": 20, "after": 17 }],
  "inTheWay": [],
  "mayApply": true
}
```

  - `counts`: how many settings it covers. `othersBrews` are the ones of
    `brews` that aren't the caller's. `startingPoints` includes the general one.
  - `examples`: up to five different settings, the newest brews' first, as
    stored.
  - `inTheWay`: the settings that would go below 0 or above 9999, each
    `{ kind, id, name, day, setting }` as in `unreadable` above. Any of
    them stops the change.
  - `mayApply`: whether the caller may do it.
- **Errors:** `400` invalid body; `403` viewer, or a barista who may not
  (without `dryRun`); `404` not in this workspace; `409` with
  `"code": "recalibrate_out_of_range"` and the `inTheWay` list (without
  `dryRun`). Nothing is changed then.

## `POST /api/workspaces/:workspaceId/grinders/:grinderId/new-burrs`

Adds the grinder again with other burrs in it
(`docs/specs/features/F-GRINDER-DATA.md`). New burrs are a grinder of their
own, so brews, charts and suggestions never mix settings from both.

- **Auth Required:** `true` (role `owner` or `barista`)
- **Body**, every field required:
  `{ "name": "DF64 (SSP MP)", "burrType": "flat", "burrSizeMm": 64, "archiveOld": true }`
  - `name`, `burrType` and `burrSizeMm`: the new entry's, with the rules from
    the table above. The last two can be `null`.
  - `archiveOld`: also archive the old entry (its date stays if it already is).
- **Copied from the old entry:** `adjustment`, the dial style's fields,
  `settingMin`, `settingMax`, `stepSize`, `power`, `variableSpeed`, `rpmMin`,
  `rpmMax` and `unavailableMethods`.
- **Stays with the old entry:** its brews and recipe settings,
  `startingSetting`, `startingPoints`, `typicalSettings`, `usualAdjustment` and `notes`. They are
  `null` on the new one. The calibration offset stays too; the new one's is `learned`.
- **Success (`201 Created`):** `{ "grinder": { ...grinder } }`, the new entry.
- **Errors:** `400` invalid body; `403` viewer; `404` not in this workspace;
  `409` name taken, by an archived grinder too. Nothing is added or archived
  then.

## `GET /api/workspaces/:workspaceId/grinders/:grinderId/usage`

What deleting it would take with it (see README, "Deleting").

- **Auth Required:** `true` (any member)
- **Success (`200 OK`):** `{ "brewLogCount": 12, "recipeCount": 2 }`: brews made with it, and recipes with a grind setting for it or it as their default grinder.
- **Errors:** `404` not in this workspace.

## `GET /api/workspaces/:workspaceId/grinders/:grinderId/usual-moves`

How far the caller usually moves the dial for each method, learned from their
own brews (`docs/specs/features/F-USUAL-GRIND.md`). The grinder's page shows
it under **Usual adjustment**, and an analysis or suggestion uses it when no
`usualAdjustment` is typed. Nothing is stored.

- **Auth Required:** `true` (any member)
- **Success (`200 OK`):**
  `{ "usualMoves": [ { "method": "filter", "move": 3, "changes": 8 } ] }`
  - `method` is one of `METHOD_KINDS`, in that order. Only methods with at
    least 5 changes are listed.
  - `move` is the median change: whole clicks on a dial with turns, else
    rounded to `stepSize` (0.01 without one). Never less than one step.
  - `changes` is how many it was learned from. A change is two brews in a row
    with the same coffee (roaster and name, any bag) and recipe but another
    grind setting.
  - Left out: brews without a recipe or grind setting, brews still steeping,
    experiment cups kept apart, and old settings.
- **Errors:** `404` not in this workspace.

The calculation is `usualMoves` in `shared/src/usualMoves.ts`.

## `GET /api/workspaces/:workspaceId/grinders/:grinderId/offset`

The learned calibration offset, whatever `offsetMode` is
(`docs/specs/features/F-GRINDER-DATA.md`). The grinder's page shows it in
words. Nothing is stored.

- **Auth Required:** `true` (any member)
- **Success (`200 OK`):**
  `{ "offset": 6, "brews": 3, "rows": [ { "method": "filter", "style": null, "offset": 6, "brews": 3 } ] }`
  - `rows`: the typical settings with at least 3 well-rated brews, in the
    grinder's order. `offset` is the median of those brews' settings minus the
    middle of the row's range: whole clicks on a dial with turns, else rounded
    to 0.01. Positive is coarser.
  - `offset`: the median of the rows', or `null` when there are none.
  - `brews`: how many brews the rows have together.
- **Which brews count:** every member's, with a `rating` of 4 or more, or a
  `drinkRating` of 4 or more when there is no `rating`. A brew counts for the
  row its style or method uses ("Typical settings" above). Left out: brews
  without a grind setting or a brewer, brews still steeping, experiment cups
  kept apart, and old settings.
- **Errors:** `404` not in this workspace.

The calculation is `learnedOffset` in `shared/src/calibrationOffset.ts`.

## `POST /api/workspaces/:workspaceId/grinders/:grinderId/lookup`

Looks the grinder up on the web and answers with specs and typical settings to
pick from (`docs/specs/features/F-GRINDER-DATA.md`). Nothing is saved: the form
fills in what the person uses, and the grinder's Save stores it.

- **Auth Required:** `true` (role `owner` or `barista`)
- **Body:** none. The saved grinder is looked up. Only its name, burr type and
  burr size go to the AI and its search (`llm-contract.md` §9c, "Grinder lookup").
- **Needs** the workspace's `labelWebLookup` setting, which covers beans and
  grinders. `labelWebContext` says how much of each page is read. `readLabels`
  doesn't matter here.
- **Counts as 5** toward the daily AI limit. One lookup at a time per person.
  Waits up to `LABEL_WEB_TIMEOUT_MS` (default 120 s), like the bean's.
- **Success (`200 OK`):** `GrinderLookupResult` (`@barista/shared/jobs`), here for
  a 1Zpresso JX:

```json
{
  "specs": {
    "dial": {
      "value": { "dialStyle": "numbers", "clicksPerTurn": 30, "numbersPerTurn": 10, "clicksPerNumber": 3, "numbersBackwards": false },
      "url": "https://example.com/jx"
    },
    "burrSizeMm": { "value": 48, "url": "https://example.com/jx" }
  },
  "typical": [
    {
      "method": "filter",
      "style": null,
      "from": 69,
      "to": 90,
      "published": {
        "from": { "turns": 2, "numbers": 3, "clicks": null, "number": null },
        "to": { "turns": 3, "numbers": 0, "clicks": null, "number": null }
      },
      "url": "https://example.com/jx"
    }
  ],
  "sources": ["https://example.com/jx", "https://example.com/review"],
  "error": null
}
```

  - `specs`: only what was found: `dial`, `stepSize`, `burrType` and
    `burrSizeMm` as `{ value, url }`, and `range` as `{ from, to, published, url }`.
    It can include one for a box that already has a value. The form leaves
    those out, since it knows what is typed in and not saved yet. It does the
    same for a typical setting whose method and style has a row with numbers.
  - `typical`: up to 20 ranges, each (`method`, `style`) once.
  - `from` and `to` are stored settings on the **saved** dial. Both are `null`
    when the published setting can't be converted, most often because the
    grinder has no clicks per turn yet. `published` is what the page gave. The
    form always converts that itself, on the dial that is on the form, with
    `publishedToSetting` (`shared/src/grindDial.ts`). So a range can be used as
    soon as the dial's boxes are filled in, and a used one follows a later
    change of the dial until someone edits it.
  - Published settings count forwards from zero. 2.3 on a JX is
    2 × 30 + 3 × 3 = 69 clicks, which a JX with backward numbers shows as 2.7.0.
  - `sources`: the pages it looked at, at most 8, those with a result first.
  - Nothing found: `specs` is `{}` and `typical` is `[]`, with the `sources`.
  - The search failed: `error` says whether the provider or model may not support
    web search or it didn't work this time. The rest is empty.
- **Errors:** `403` viewer, or `labelWebLookup` is off; `404` not in this
  workspace; `409` `ai_not_configured`; `429` `ai_busy` or `ai_limit`; `502` the
  job itself failed; `503` the queue is unreachable or could not confirm
  acceptance; `504` no answer in time.

## `DELETE /api/workspaces/:workspaceId/grinders/:grinderId`

Brews made with it are kept, with `grinderId` set to `null` (their grind
setting text stays); recipes lose their grind setting for it, and it as their
default grinder. Clients warn first, from `/usage`.

- **Auth Required:** `true` (role `owner` or `barista`)
- **Success (`204 No Content`)**
- **Errors:** `403` viewer; `404` not in this workspace.

## `GET /api/workspaces/:workspaceId/grinders/:grinderId/last-setting?recipeId=<id>`

The grind setting of the most recent brew made with this grinder **and** this
recipe. The brew flow uses it to pre-fill the grind when both are chosen.

- **Auth Required:** `true` (any member)
- **Query:** `recipeId` (required).
- **Success (`200 OK`):**
  `{ "lastSetting": { "grindSetting": 20, "grindRpm": 900, "timestamp": "…", "brewLogId": "uuid" } | null }`
  (`grindRpm` is that brew's speed, or `null`).
  It's the newest such brew that has a grind setting (brews without one are
  skipped, and so are old settings the dial can't read), or `null` if there's
  none.
- **Errors:** `400` missing/invalid `recipeId`; `404` grinder not in this
  workspace.
