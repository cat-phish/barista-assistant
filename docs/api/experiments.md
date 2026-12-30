# 6d. Experiments

> Part of the API spec. Conventions, auth rules and the section index are in
> [README.md](README.md); a bare `§N` refers to that index.

One variable tested at a time, to learn what a person likes: hotter or
cooler, a shorter or longer ratio, two pours or five (Insights →
Experiments, `BACKLOG.md` item 72). A **template** says what to test;
an **experiment** is a person's run of one on one bean and brewer. Its
brews are ordinary brew logs that name the experiment and the option they
brewed (§6 `experimentId`, `experimentOption`), so they use up bean stock
and show in the Journal. They're kept apart from normal brews (Insights,
the AI's history) unless `experimentCountsAsBrew` is ticked; recaps count
them as experiment brews either way, and as normal brews too when ticked.

## Options

A template or experiment has 2–4 **options**, keyed `a`, `b`, `c`, `d` in
order, with distinct labels. Each sets only the field of the **variable**:

| `variable` | Option field | Meaning |
|---|---|---|
| `temperature` | `tempC` | water temperature, 0–100, 1 decimal |
| `ratio` | `ratio` | water per gram of coffee (espresso: yield per gram), 1 decimal |
| `grind` | `grindSteps` | usual grind adjustments from the base setting, −10 to 10; negative = finer |
| `dose` | `doseGrams` | grams, 1 decimal |
| `rest` | `restDays` | days off roast when brewed, 0–365 |
| `recipe` | `recipeId` | brew this recipe instead of the base one |
| `waterProfile` | `waterProfileId` | the water profile to brew with (§3c) |
| `mixed` | any of the above | each option changes something, not necessarily the same thing |

A template never names a recipe or water profile: a run picks them when it
starts, and then every `recipe` or `waterProfile` option must name one in
this workspace (archived allowed). Errors are `400` with the option, e.g.
`options.b: needs tempC` or `options.a: only ratio for a ratio experiment`.

```json
{ "key": "a", "label": "88 °C", "tempC": 88 }
```

## Templates

### Built-in

Code constants (`BUILT_IN_TEMPLATES`, `@barista/shared/experiments`), from
the research in `docs/research/`. Each has a `key`, `name`, `variable`,
`options`, `scope` (the brews it suits: `any`, `filter`, `pourOver`,
`immersion`, `espresso`), `modes` (rest is spread out only), `evidence`
(`peerReviewed`, `expert`, `anecdotal`, or `openQuestion` where the
research disagrees and the experiment settles it for you), `hold` (what to
keep the same), `expect` (what the research says the options tend to do),
`researchKeys` (§1f findings) and `source` (the research file).

| Key | Options |
|---|---|
| `temperature` | 88 vs 93 °C |
| `lightRoastBoiling` | 90 vs 99 °C (open question) |
| `darkRoastCooler` | 85 vs 93 °C (expert) |
| `ratio` | 1:15 vs 1:16.5 |
| `espressoRatio` | 1:2 vs 1:2.5 |
| `grind` | one step finer, the base grind, one step coarser |
| `sourCup` | shorter ratio vs finer grind (mixed, open question) |
| `bloomLength` | 30 vs 90 s (recipes) |
| `bloomWater` | 2× vs 3× dose (recipes) |
| `pours` | 2 pours vs 5 pulses (recipes) |
| `firstPourSplit` | bigger vs smaller first pour (recipes) |
| `coldBloom` | cool vs hot bloom (recipes, anecdotal) |
| `twoRecipes` | your recipe vs a new one (recipes, anecdotal; what a chat experiment card starts, no research source) |
| `water` | two water profiles |
| `rest` | ~7, ~14 and ~21 days (spread out only) |

None for magnesium (the research contradicts it) or grinder RPM
(conjecture).

### The workspace's own

```json
{
  "id": "uuid",
  "name": "Hot or not",
  "variable": "temperature",
  "options": [{ "key": "a", "label": "88 °C", "tempC": 88 }, { "key": "b", "label": "93 °C", "tempC": 93 }],
  "notes": "Same grind and pours",
  "archivedAt": null,
  "createdAt": "2026-11-30T09:00:00.000Z"
}
```

`name` is trimmed, 1–100 chars, unique in the workspace (`409`); `notes` ≤
500, blank = `null`. Archived ones leave the picker. Either mode can run it.

## `GET /api/workspaces/:workspaceId/experiment-templates`

- **Auth Required:** `true` (any member)
- **Success (`200 OK`):** `{ "builtIn": [ ... ], "templates": [ ... ] }`: the
  built-in templates, and the workspace's own (active first, then by name).

## `POST /api/workspaces/:workspaceId/experiment-templates`

- **Auth Required:** `true` (role `owner` or `barista`)
- **Body:** `name`, `variable`, `options`, `notes` (optional).
- **Success (`201 Created`):** `{ "template": { ... } }`
- **Errors:** `400` invalid (options as above), `409` name taken.

## `PATCH /api/workspaces/:workspaceId/experiment-templates/:templateId`

Any of `name`, `variable`, `options`, `notes`, `archived`. A new variable
or options are checked together as they'd be saved. Runs keep their own
copy, so nothing already started changes.

- **Auth Required:** `true` (role `owner` or `barista`)
- **Success (`200 OK`):** `{ "template": { ... } }`
- **Errors:** `400`, `404`, `409`.

## `GET /api/workspaces/:workspaceId/experiment-templates/:templateId/usage`

- **Auth Required:** `true` (any member)
- **Success (`200 OK`):** `{ "experimentCount": 2 }`: runs of it.

## `DELETE /api/workspaces/:workspaceId/experiment-templates/:templateId`

Its runs stay, with their copied name and options and `templateId` `null`.

- **Auth Required:** `true` (role `owner` or `barista`)
- **Success (`204 No Content`)**; **Errors:** `404`.

## Experiments

```json
{
  "id": "uuid",
  "userId": "uuid",
  "templateKey": "temperature",
  "templateId": null,
  "name": "Water temperature",
  "variable": "temperature",
  "mode": "sideBySide",
  "blind": true,
  "status": "concluded",
  "preferredOption": "b",
  "note": "93 was sweeter, 88 cleaner",
  "concludedAt": "2026-11-30T10:00:00.000Z",
  "createdAt": "2026-11-30T09:00:00.000Z",
  "bean": { "id": "uuid", "roasterName": "Onyx", "beanName": "Southern Weather" },
  "brewer": { "id": "uuid", "name": "V60", "kind": "filter" },
  "recipe": { "id": "uuid", "name": "House V60" },
  "grinder": { "id": "uuid", "name": "C40", "dialStyle": "plain", "clicksPerTurn": null, "numbersPerTurn": null, "clicksPerNumber": null, "numbersBackwards": false },
  "baseline": { "tempC": null, "ratio": 16, "doseGrams": 15, "grindSetting": 20, "waterProfile": { "id": "uuid", "name": "Lake" } },
  "variationOf": null,
  "options": [{ "key": "a", "label": "88 °C", "tempC": 88 }, { "key": "b", "label": "93 °C", "tempC": 93 }],
  "brewCount": 4
}
```

- `userId`: whose experiment it is (`null` once they delete their account).
  Everyone in the workspace can see it; only its person, or an owner,
  changes it.
- `templateKey` or `templateId`: what it ran (`templateId` is cleared when
  that template is deleted). `name`, `variable` and `options` are copied.
- `mode`: `sideBySide` (every option brewed in one session and tasted
  together) or `spread` (one option per brew, over days). `blind`, side by
  side only, hides which cup is which until each is rated (the page does
  this; the API returns everything).
- `status`: `open`, `concluded` (with `preferredOption`, or `null` for no
  preference, and `concludedAt`) or `abandoned` (can be reopened).
- `bean`, `brewer`, `recipe`: what it runs on; `recipe` is the base the
  options change. Each `null` once deleted. `bean` also has its `roastDate`,
  for each cup's days off roast.
- `grinder` and `baseline`: what every cup holds steady (`tempC`, `ratio`,
  `doseGrams`, `grindSetting` on that grinder, `waterProfile`), each `null`
  when not recorded. An option overrides only its own field, so the field
  the options vary is always `null` here; the base grind stays, as grind
  steps move from it. Recorded so a variation can run the same test with
  one of them changed (a grind test at 90 °C instead of 93 °C). `grinder`
  carries its dial fields (`grinders.md` §3b, "Dial style"), so a client can
  write `grindSetting` the way the dial does.
- `variationOf`: the run this one varies (`null` once that's deleted).

## `GET /api/workspaces/:workspaceId/experiments`

- **Auth Required:** `true` (any member)
- **Query:** `mine=1` (only the caller's), `status` (one of the above).
- **Success (`200 OK`):** `{ "experiments": [ ... ] }`, newest first.

## `GET /api/workspaces/:workspaceId/experiments/results`

Results across finished runs (`concluded`; open and abandoned runs are left
out), one per template, newest run first. Counted by `experimentResults` in
`@barista/shared/experiments`, so the AI can read the same tallies.

- **Auth Required:** `true` (any member)
- **Query:** `mine=1` (only the caller's runs).
- **Success (`200 OK`):**

```json
{
  "results": [
    {
      "templateKey": "temperature",
      "templateId": null,
      "name": "Water temperature",
      "variable": "temperature",
      "runs": 3,
      "noPreference": 1,
      "options": [
        { "label": "88 °C", "option": { "tempC": 88 }, "runs": 3, "wins": 1, "cups": 3, "rating": 4, "attributes": { "sweetness": 4, "acidity": null, "body": null, "bitterness": null, "clarity": null } }
      ],
      "by": {
        "roastLevel": [{ "value": "light", "runs": 1, "noPreference": 0, "options": [ ... ] }],
        "process": [{ "value": "Washed", ... }],
        "brewerKind": [{ "value": "filter", ... }]
      }
    }
  ]
}
```

- Runs group by `templateKey`, else `templateId`, else (a deleted
  template's runs) by `name`; `name` is the newest run's.
- Options match across runs by what they change (`optionValueKey`: the
  temperature to the whole degree, the ratio, grind steps, dose, rest days,
  recipe or water profile), not by name, so "93 °C" and "200 °F" count
  together; `label` is the newest run's name for it and `option` what it
  changes (the page shows a temperature in the viewer's unit). A run that
  changed a value ("90 °C") is its own option. Grind steps are counted as
  steps from each run's base grind, whatever the grinder. Per option: `runs` it was in, `wins`
  (runs that preferred it), `cups`, and the mean `rating` and taste
  attributes, to one decimal (`null` with none scored).
- `noPreference`: runs concluded with no preferred option.
- `by`: the same tallies per bean roast level, bean process name and
  brewer kind; `value` is `null` where it isn't set (or the bean or brewer
  was deleted).
- **Errors:** `400` (bad query).

## `GET /api/workspaces/:workspaceId/experiments/:experimentId`

- **Auth Required:** `true` (any member)
- **Success (`200 OK`):** `{ "experiment": { ... }, "brews": [ ... ] }`: its
  brews, oldest first, each with `id`, `timestamp`, `userId`,
  `experimentOption`, `experimentCountsAsBrew`, `rating`, the five taste attributes (§6),
  `tastingNotes`, `actualDoseGrams`, `actualWaterGrams`, `actualYieldGrams`,
  `actualTempC`, `actualTimeSec`, `actualGrindSetting`, `grindRpm`,
  `grinderId`, `grinder` (like the experiment's, or `null`),
  `waterProfileId`, `recipeId` and `tdsPercent`: what each cup was actually
  brewed at.
- **Errors:** `404`.

## `POST /api/workspaces/:workspaceId/experiments`

- **Auth Required:** `true` (role `owner` or `barista`); the experiment is
  the caller's.
- **Body:**
  - `templateKey` (a built-in's), `templateId` (the workspace's) or
    `variationOfId` (an experiment in this workspace to vary: its variable,
    template and modes; name default "<its name>, variation"): exactly one.
  - `options`: the run's, usually the template's as shown, values may be
    changed (90 vs 94 °C); recipe and water options name theirs.
  - `beanId` (required), `recipeId` (optional, nullable: the base recipe),
    `brewerId` (optional; default the base recipe's, and must match it).
  - `mode`: one the template allows (`400` otherwise); `blind` (default
    `false`, side by side only).
  - `name` (optional): default the template's.
  - `grinderId` (optional, nullable) and `baseline` (optional): `tempC`
    (0–100), `ratio`, `doseGrams`, `grindSetting`, `waterProfileId`, each
    optional and nullable; a field the options vary is dropped. A grinder
    and `baseline.grindSetting` are required when an option has
    `grindSteps`. On a dial with turns `grindSetting` is the total clicks
    from zero, a whole number from 0 to 9999, else `400`.
- **Success (`201 Created`):** `{ "experiment": { ... } }`
- **Errors:** `400` (each reference must be in this workspace).

## `PATCH /api/workspaces/:workspaceId/experiments/:experimentId`

Any of `status`, `preferredOption` (one of its keys, or `null`), `note`
(≤ 5000, blank = `null`) and `blind` (side by side only). Concluding sets
`concludedAt`; abandoning or reopening clears it. Concluding also queues
learning preferences for the run's person when they learn automatically
(`learnAfterSignal`, llm-contract.md §9g); what it proposes stays a
proposal even with apply on.

- **Auth Required:** `true` (its person as `barista`, or an `owner`)
- **Success (`200 OK`):** `{ "experiment": { ... } }`
- **Errors:** `400`, `403`, `404`.

## `GET /api/workspaces/:workspaceId/experiments/:experimentId/usage`

- **Auth Required:** `true` (any member)
- **Success (`200 OK`):** `{ "brewLogCount": 4 }`

## `DELETE /api/workspaces/:workspaceId/experiments/:experimentId`

Its brews stay in the Journal and stay experiment cups: `experimentId` is
cleared but `experimentOption` kept, so they're still kept apart from
normal brews unless ticked to count (deliberately extreme cups shouldn't
start shaping averages or the AI). With brews, the page confirms with the
"I understand" checkbox (CLAUDE.md rule 7); abandoning doesn't, as it can
be reopened.

- **Auth Required:** `true` (its person as `barista`, or an `owner`)
- **Success (`204 No Content`)**; **Errors:** `403`, `404`.

## The page

Insights → **Experiments** (`views/stats/StatsExperimentsView.vue`): the
runs, Running / Finished / Abandoned, with **Only mine** on by default
(`mine=0` when off, CLAUDE.md rule 13), then the templates to start one
from and **New template**. The Insights filters don't apply.

- **Start** (`/insights/experiments/new?template=` or `?templateId=`): the
  template's options (values can be changed; recipe and water options pick
  theirs), the coffee, a base recipe or brewer, **Held steady** (the
  baseline, filled from the base recipe's targets and the grinder's last
  setting for it), and side by side (blind optional) or spread out.
  `?from=<id>` starts a variation, filled in from that run.
- **A run** (`/insights/experiments/:id`): **Brew A**, **Brew B**… open the
  brew page at `/brew?experiment=<id>&option=<key>`, which sets the bean and
  recipe, the baseline, then the option's one change (a grind option steps
  the base grind by the grinder's usual adjustment, in whole clicks on a dial
  with turns), and saves the cup with the
  experiment, its **Count as a normal brew** box, and the taste attributes,
  which experiment cups always ask for. Its values aren't remembered for
  the next brew. Cups are scored on the run page too; blind, they show as
  "Cup 1, 2…" in a fixed shuffled order until every one is rated. Each cup
  shows what it was brewed at (temperature, ratio, dose, grind, time, TDS,
  days off roast). Then the results (cups, mean rating and attributes, and
  mean temperature, ratio, time and TDS per option), and Conclude with the
  preferred option, Abandon or Reopen. A finished or abandoned run offers
  **Make a variation**; the run and its variations link to each other.
- **Results**, on the tab under the finished runs: per template, each
  option's wins, cups, mean rating and taste attributes over the finished
  runs (with the Only mine box), all together or split by roast level,
  process or brewer kind.
- **From the chat:** an experiment card's **Try as an experiment**
  (chat.md §12) saves the card as a new recipe (a change as a copy, "<name>,
  trial", leaving the recipe as it is), then opens Start with `twoRecipes`,
  `?recipeA=` (the recipe; none for a new recipe) and `?recipeB=` (the new
  one); option A is also the base recipe.
- **The AI** sees experiments under the `experiments` switch
  (llm-contract.md §9 "Experiments").
- The Journal marks experiment cups with an **Experiment** badge; a cup's
  entry links to its experiment and has the **Count as a normal brew** box,
  also once its experiment is deleted.
