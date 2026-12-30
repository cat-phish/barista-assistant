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
| `unavailableMethods` | the methods it can't grind for, each of `METHOD_KINDS` once; `[]` is stored as `null` |

The range and step size are sent to the AI analysis so its reasoning can talk
in steps ("2 clicks finer"), the usual adjustment so it sizes a grind change
like the barista does (a hint, not a rule: it goes smaller when a brew is
nearly there), and the speed range so it can suggest a speed; the rest is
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
- On a dial with turns, `settingMin`, `settingMax`, `startingSetting` and each
  starting point's `setting` must be whole numbers (0–9999), else `400`.
- A grinder **has history** when a brew, a recipe, a starting point, its range
  or an experiment's baseline holds a setting for it. A change that would give
  those settings another meaning is refused with `409` and
  `"code": "dial_needs_choice"`, and nothing in that `PATCH` is saved. Switching
  between `turns` and `numbers` with the same `clicksPerTurn` only changes how
  settings are written, so it saves.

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
  The dial's fields are checked together with the stored ones. A new
  `dialStyle` clears the fields it has no use for, and sending one of those
  is a `400`.
- **Success (`200 OK`):** `{ "grinder": { ...grinder } }`
- **Errors:** `400`; `403` viewer; `404` not in this workspace; `409` name
  taken, or with `"code": "dial_needs_choice"` a dial change on a grinder with
  history ("Dial style" above).

## `GET /api/workspaces/:workspaceId/grinders/:grinderId/usage`

What deleting it would take with it (see README, "Deleting").

- **Auth Required:** `true` (any member)
- **Success (`200 OK`):** `{ "brewLogCount": 12, "recipeCount": 2 }`: brews made with it, and recipes with a grind setting for it or it as their default grinder.
- **Errors:** `404` not in this workspace.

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
  skipped), or `null` if there's none.
- **Errors:** `400` missing/invalid `recipeId`; `404` grinder not in this
  workspace.
