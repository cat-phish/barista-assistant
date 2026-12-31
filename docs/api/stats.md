# 11. Statistics

> Part of the API spec. Conventions, auth rules and the section index are in
> [README.md](README.md); a bare `§N` refers to that index.

The Insights page (`docs/roadmap.md`, "Insights") charts a workspace's brews and
beans. The API sends compact rows, and the client adds them up
(`frontend/src/lib/stats.ts`): the Explore chart needs a point per brew, and
per-day buckets need each brew's local date. Notes and other text are left
out to keep the reply small.

## `GET /api/workspaces/:workspaceId/stats`

- **Auth Required:** `true` (any member, viewers included)
- **Query** (all optional):

| Param | Meaning |
|---|---|
| `from`, `to` | `YYYY-MM-DD`, inclusive, compared with the brew's **local** date: `timestamp` shifted by `utcOffsetMinutes`; a brew logged without one is dated by the workspace's time zone (CLAUDE.md rule 16), and the response fills its `utcOffsetMinutes` with that zone's offset at that moment, so the browser counts it the same way. `from` ≤ `to`. |
| `beanId`, `recipeId`, `brewerId` | only brews of that bean, recipe or brewer |
| `mine` | `1`: only the caller's own brews |

- **Success (`200 OK`):**

```json
{
  "brews": [
    {
      "id": "uuid",
      "timestamp": "2026-10-20T07:12:00.000Z",
      "utcOffsetMinutes": -420,
      "userId": "uuid",
      "beanId": "uuid",
      "recipeId": "uuid",
      "brewerId": "uuid",
      "methodId": "uuid",
      "styleId": "uuid",
      "brewsLike": "pour_over",
      "grinderId": "uuid",
      "drinkId": null,
      "toolIds": ["uuid"],
      "problemIds": [],
      "doseGrams": 15,
      "waterGrams": 250,
      "iceGrams": null,
      "yieldGrams": null,
      "servingSize": null,
      "servingUnit": null,
      "drinkServingSize": null,
      "drinkServingUnit": null,
      "dilutionRatio": null,
      "timeSec": 165,
      "expectedFinishMinSec": 150,
      "expectedFinishMaxSec": 180,
      "grindSetting": 22,
      "beanWeightInGrams": 15.3,
      "groundWeightOutGrams": 15,
      "tempC": 94,
      "tdsPercent": 1.38,
      "rating": 4,
      "drinkRating": null,
      "quickTastes": null,
      "forMe": true,
      "guestIds": ["uuid"],
      "unnamedGuests": 0,
      "servings": [],
      "flavors": ["Lemon", "Sweet"]
    }
  ],
  "beans": [
    {
      "id": "uuid",
      "roasterName": "Onyx",
      "beanName": "Southern Weather",
      "batchNumber": null,
      "country": "Colombia, Ethiopia",
      "originArea": "south_america",
      "altitudeMasl": 1900,
      "processId": "uuid",
      "roastLevel": "light",
      "roastDate": "2026-10-01T00:00:00.000Z",
      "varieties": ["Caturra"],
      "species": ["arabica"],
      "decaf": false,
      "priceAmount": 22.5,
      "priceCurrency": "USD",
      "bagWeightGrams": 340,
      "inventoryWeightGrams": 120,
      "purchaseDate": "2026-10-03",
      "createdAt": "2026-10-03T10:00:00.000Z",
      "archivedAt": null,
      "freezes": [{ "frozenOn": "2026-10-05", "thawedOn": null }],
      "photoCount": 2
    }
  ],
  "lookups": {
    "brewers": [{ "id": "uuid", "name": "V60", "methodId": "uuid", "groundsRetention": null, "measured": [{ "doseGrams": 15, "waterGrams": 250, "iceGrams": null, "yieldGrams": 218 }] }],
    "methods": [{ "id": "uuid", "name": "Pour over" }],
    "styles": [{ "id": "uuid", "name": "Pour over", "brewsLike": "pour_over" }],
    "recipes": [{ "id": "uuid", "name": "Daily V60", "expectedFinishMinSec": 165, "expectedFinishMaxSec": 195, "createdAt": "2026-10-03T10:00:00.000Z" }],
    "grinders": [{ "id": "uuid", "name": "Comandante C40", "dialStyle": "plain", "clicksPerTurn": null, "numbersPerTurn": null, "clicksPerNumber": null, "numbersBackwards": false }],
    "tools": [{ "id": "uuid", "name": "WDT" }],
    "problems": [{ "id": "uuid", "name": "Channeling" }],
    "processes": [{ "id": "uuid", "name": "Washed" }],
    "drinks": [{ "id": "uuid", "name": "Latte" }],
    "guests": [{ "id": "uuid", "name": "Sam" }]
  }
}
```

- **`brews`:** the matching brews, oldest first. Each field is the log's
  own (§6), renamed without the `actual` prefix. In addition:
  - `methodId`: the brewer's method (§3e).
  - `styleId` and `brewsLike`: the style it was brewed as (§5e; the log's
    own `style`, §6, kept when the recipe changes). Extraction yield
    needs `brewsLike`.
  - `grindSetting`: the stored number, so the total clicks on a dial with
    turns. `lookups.grinders` carries each grinder's dial fields
    (`grinders.md` §3b, "Dial style"), so a client can write it. An old
    setting the dial can't read ("Changing the dial") is `null`.
  - `drinkServingSize` and `drinkServingUnit`: the drink's default size
    (§5c), used when the brew didn't record its own.
  - `forMe`, `guestIds` and `unnamedGuests`: who it was for (§6, "Who
    it's for"; guests, §2d).
  - `quickTastes`: easy mode's one-tap verdicts (§6), such as
    `["too_weak"]`; `null` with none.
  - `servings`: a cold brew batch's servings, oldest first, as
    `{ guestId, forGuest, concentrateGrams }` (§6c, "Who drank it");
    empty for any other brew.
  - `flavors`: the coffee's flavors picked on the wheel (§6), by label, for
    Your Year in Coffee's top flavors (recaps.md §11c) and Insights → Beans.
    Flavors by bean is a chart card: a bar chart of one bean's 10 most
    picked labels (a Bean picker switches beans; it starts on the bean with
    the most picks), counted as the number of matching brews that picked
    each one, using the page's filters. Its table lists every bean's labels.
  - `experimentId`, `experimentOption`: for an experiment's cup ticked to
    count as a brew too (`experimentCountsAsBrew`), the experiment (§6d;
    `null` once deleted) and its option; else both `null`.
  - **Left out:** steeping brews (`steeping: true`). They aren't finished.
    Experiment cups not ticked to count (§6d): those are in
    `experimentCups` instead.
- **`experimentCups`:** the experiment cups left out of `brews`, oldest
  first, with the same filters and dates: `id`, `timestamp`,
  `utcOffsetMinutes`, `userId`, `experimentId` (`null` once the experiment
  is deleted: its cups stay apart). Only recaps count them.
- **`beans`:** every bean in the workspace, archived ones included, whatever
  the filters are. Bean totals (stock, spend) cover all of them.
  - `freezes`: the bean's freeze periods, oldest first (§4).
  - `photoCount`: how many photos the bean has (§4c).
- **`lookups`:** names for every id the rows use. A brewer also has its
  typed `groundsRetention` (§3) and `measured`: its latest 20 brews with a
  water weight and a measured yield, newest first, whatever the filters,
  for the retention it's learned from (as the brew page works it out). A recipe also has its
  finish window (§5); a brew's own window (rapid cold, §6) wins over it; and
  `createdAt`, for a recap's new recipes (`recaps.md`). Archived and hidden ones
  are included, so history keeps its names; `guests` too (named by `guestIds`
and servings).
- **Errors:** `400` an invalid query (a bad date, `from` after `to`, or an
  id that isn't a UUID); `404` the caller isn't a member.

## How the client counts

Recorded here because the numbers aren't stored anywhere:

- **Volume drunk**, per brew, comes from the first of these that exists:
  1. a drink's serving size: the brew's own, else the drink's default;
  2. the measured yield;
  3. the estimated yield: water + ice − retention × dose, where retention
     is the brewer's grounds retention (typed on the brewer, else the median
     of its `measured` brews), else the bean's roast-level figure
     (`frontend/src/lib/scale.ts`). So a pressed brew (OXO, AeroPress) isn't
     counted about 1 g per g of coffee short.

  A brew served diluted (`dilutionRatio`, served 1 : ratio) counts the
  diluted volume, yield × (1 + ratio). 1 g counts as 1 ml. Totals that
  include an estimate are shown with "≈".
- **Who drank it** (`frontend/src/lib/shares.ts`, backlog 67): each brew
  splits among its drinkers. A batch with servings splits by the
  concentrate poured to each (a serving not for a guest is whoever logged
  it's), logged servings only: what wasn't logged goes to no one in
  particular, so one glass logged for Sam makes the batch all Sam's; any other brew splits equally among whoever it was for, you
  (`forMe`) and each named or unnamed guest. Whoever logged the brew is
  "you": with Only mine off, every member's share together.
  - **Volume brewed** is every brew's whole volume. **Volume drunk** (the
    tile, the Brews chart, Explore) and **caffeine** count your share only;
    Caffeine/Brew divides by the brews you had a share of.
  - **Brewed for guests:** the guests' share of the volume, and how many
    brews had one. The Brews tab's **Who drank it** chart gives each
    drinker's brews, volume and caffeine.
  - Brews, ratings, best brew and coffee used stay whole, with whoever
    logged it.
- **Grinder retention** (`frontend/src/lib/grinderRetention.ts`), beans in
  minus grounds out: each grinder's average counts the brews with a grinder
  and both weights, where grounds out isn't above beans in. Each brew counts
  once, whatever its dose, and the percentage is the average of the brews'
  percentages. Brews keeping 0.2, 0.3 and 0.4 g show as 0.3 g (3). Hidden with
  `brew.grinderWeights`.
- **Grind settings in charts** (`frontend/src/lib/grindChart.ts`): points are
  spaced by the stored number. For a dial with turns the axis and tooltips use
  the dial's style, "2.42", with axis labels on whole clicks only, and an
  average is rounded to a whole click. The chart's table adds the clicks,
  "2.42 (162 clicks)", because Add to chat sends that table to the AI. Where
  several grinders share a chart and their dials differ, the axis shows the
  stored numbers and each point's tooltip uses its own grinder's style.
- **Coffee used:** the sum of `doseGrams`. Logging a brew doesn't change a
  bean's stock (§6).
- **Caffeine** (`frontend/src/lib/caffeine.ts`), also shown on a brew's
  journal entry, is an estimate, always shown with "≈":
  mg = dose (g) × 1000 × the bean's caffeine share × share extracted.
  - Caffeine share by species: arabica 1.2%, robusta 2.2%, liberica 1.2%,
    excelsa 1.1%, eugenioides 0.6%. A blend counts each species equally;
    no species counts as arabica.
  - Decaf: × 0.03.
  - Share extracted: 0.8 for espresso (the brew with no `waterGrams`), else
    0.9.
  - A brew counts its whole dose times your share of it ("Who drank it"
    below), on the day it's logged: a batch's servings split it but don't
    say how much of it was drunk, or when.
  - Caffeine/Day divides the total by the calendar days in the period, quiet
    days included: from the period's start (the first brew when open) to its
    end, never past today.
- **Beans available:** beans that aren't archived and have stock left, by
  freeze state:
  - frozen: a freeze is still open;
  - thawed: frozen before, none open now;
  - fresh: never frozen.
- **Money spent:** bean prices added up per currency, never converted. A
  bean counts on its `purchaseDate`, else on the date it was added.
- **Country:** a blend's list ("Colombia, Ethiopia") counts toward each
  country.
- **How your coffee tasted** (the Brews tab, `brews.tastes`): how many of the
  page's brews have each quick taste (`quickTastes`), most first. A brew with
  two counts once under each. In normal mode the chart is left out while the
  period has no quick tastes.
- **Easy mode** (`preferences.easyMode`, auth.md §1): Insights has no Explore,
  Experiments, Prep or Grinders tab, and a link to one opens the Overview. The
  Overview leaves out the charts added from those tabs (Explore charts
  included) and the **Grinders used** and **Prep tools used** tiles. The chart
  **Finish time against the window** is left out everywhere. The chat's chart
  picker offers the same charts. This is only what the client draws: the saved
  charts and layout (§11b) stay as they are, so normal mode looks as before.
- **Weeks:** charts grouped by week start on the person's `weekStartsOn`
  (Settings → Recaps, auth.md §1; Monday by default), the same weeks as a
  recap (recaps.md §11c).

## 11b. Added charts

A person keeps charts on the Insights tabs: an Explore view on any tab, or a
built-in chart on the Overview, and lays out each tab: the charts' order, and
which built-in ones are hidden. Both are each person's own, per workspace,
stored on their membership (`workspace_members.insight_charts`,
`insight_layout`). It goes when
they leave the workspace. A workspace backup carries each member's charts
and layout in its `members` block, and a restore applies only the
restorer's, pointing an Explore chart at the restored copy of its grinder
(`docs/api/backup.md` §2b).

### `GET /api/workspaces/:workspaceId/stats/charts`

- **Auth Required:** `true` (any member, viewers included)
- **Success (`200 OK`):** `{ "charts": [...], "layout": {...} }`: the
  charts in the order they were added (`[]` when none), and the layout
  (`{}` when every tab is as built; see `PUT .../layout`).

### `PUT /api/workspaces/:workspaceId/stats/charts`

- **Auth Required:** `true` (any member, viewers included: it's their own
  layout)
- **Body:** `{ "charts": [...] }`, the whole list. It replaces the old one.

```json
{
  "charts": [
    { "id": "uuid", "kind": "explore", "tab": "brews", "x": "tds", "y": "rating", "color": "process", "grinder": "uuid" },
    { "id": "uuid", "kind": "chart", "tab": "overview", "chart": "brews.rating" }
  ]
}
```

- `kind: "explore"`: `tab` is one of `overview`, `brews`, `beans`,
  `methods`, `recipes`, `tools`, `grinders`. `x`, `y`, `color` are Explore
  field keys (letters only, up to 40). `grinder` is the grinder a grind
  setting is compared on. The server doesn't check the keys against
  Explore's list: the client owns that list and leaves out a chart whose
  field it doesn't know or the workspace hides.
- `kind: "chart"`: a built-in chart (`<tab>.<chart>`, e.g. `beans.spend`),
  only on `overview`, each chart once.
- At most 50 charts, each `id` (a UUID, made by the client) once. Unknown
  keys are refused.
- **Success (`200 OK`):** `{ "charts": [...] }` as saved.
- **Errors:** `400` for a bad list, `404` outside the workspace.

### `PUT /api/workspaces/:workspaceId/stats/layout`

- **Auth Required:** `true` (any member, viewers included)
- **Body:** `{ "layout": {...} }`, every tab's layout. It replaces the old one.

```json
{
  "layout": {
    "brews": { "order": ["brews.rating", "pin:uuid", "brews.total"], "hidden": ["brews.problems"] },
    "overview": { "order": ["tile.rating", "tile.brews", "beans.spend", "brews.rating"], "hidden": ["tile.photos"], "tilesBelow": true }
  }
}
```

- Keys are tabs (`overview`, `brews`, `beans`, `methods`, `recipes`,
  `tools`, `grinders`), each with optional `order` and `hidden`, at most 100
  ids each, each id once. A tab left out is as built.
- An id is a built-in chart's (`brews.rating`), an Overview tile's
  (`tile.brews`, `tile.coffee`, …) or an added chart's (`pin:<its id>`).
  Only built-in ids (charts and tiles) go in `hidden`: an added chart is
  removed instead (`PUT .../charts`). On the Overview, a pinned built-in
  chart is taken off rather than hidden.
- `tilesBelow` (the Overview's): `true` puts the tiles under the charts.
  The tiles and the charts are ordered within their own groups; one `order`
  list holds both.
- `order` is the order shown. Charts it doesn't name (new ones, say) follow
  in their usual order: a tab's template order, or on the Overview the order
  they were added. Ids for charts not on the page are kept and ignored.
- **Success (`200 OK`):** `{ "layout": {...} }` as saved.
- **Errors:** `400` for a bad layout, `404` outside the workspace.
