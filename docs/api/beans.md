# 4. Beans

> Part of the API spec. Conventions, auth rules and the section index are in
> [README.md](README.md); a bare `§N` refers to that index.

## `GET /api/workspaces/:workspaceId/beans`

- **Auth Required:** `true` (any member)
- **Success (`200 OK`):** `{ "beans": [ { ...bean } ] }`, sorted by
  `roasterName`, then `beanName`. Each bean has every column in `beans`, plus
  `freezePeriods` (oldest first):
  ```json
  "freezePeriods": [
    { "id": "uuid", "frozenOn": "2026-10-03", "thawedOn": "2026-10-10" },
    { "id": "uuid", "frozenOn": "2026-10-15", "thawedOn": null }
  ]
  ```
  Every endpoint that returns a bean includes `freezePeriods` and `frozen`
  (boolean): `true` while a period is open (`thawedOn: null`). `frozen` is
  worked out from the periods, not stored, so the two always agree; clients
  read it instead of looking at the order of the periods. It also includes
  `photos`, cover first (`[{ id, width, height }]`, `bean-photos.md` §4c).

  The list includes resting and archived beans: `archivedAt` is when the
  bean was archived, or `null` while it's not; `restingUntil` is set while
  it rests (see **Resting** below). `createdAt` is when it was added
  (beans from before migration 0031 have that migration's time). Clients
  show active, resting and archived beans apart (the **Active**, **Resting**
  and **Archived** tabs), and leave archived ones out of the brew picker;
  past brews and the AI keep them.

**Resting:** a bean that's aging before it's ready to brew, e.g. a fresh
roast. Freezing stops aging, so a frozen bean is always active.
- `restingUntil` (`YYYY-MM-DD` or `null`): the day it's ready; `null` = not
  resting. It doesn't become active by itself: someone makes it active
  (`PATCH` `restingUntil: null`), or freezes it (`POST …/freeze`), which
  also ends the rest. From that day its reminders go out
  (`notifications.md` §1b, "Resting beans").
- `restInBrewPicker` (boolean): offered in the brew picker while resting,
  marked **Resting until …**, for viewers whose `restingInBrewPickerDefault`
  (`auth.md` §1) is on; otherwise left out of it until it's active.
  Left out on `POST`, the adder's `restingInBrewPickerDefault`
  (`auth.md` §1) for a resting bean, else `false`.
- Read-only: `restingBy`, who set the current ready day (they get the
  reminders; `null` when not resting or once they're deleted), and
  `restLastRemindedOn`, the local day the last reminder went (`null` until
  the first).
- Rules: an archived bean can't rest (`400`), nor a frozen one (`409`, thaw
  it first); archiving ends a rest. A new `restingUntil` makes the editor
  `restingBy` and starts the reminders over; sending the day it already has
  changes nothing.
- A home roast (§4f) adds its bean resting until its local roast date +
  the roast's rest days, unless that's not after today or it's added as
  active.
- On the public menu (§7) a resting bean shows like an active one.

**Stock** (frontend): the Active and Resting tabs show one row for every
bean not archived: **Stock** (the total of `inventoryWeightGrams`), split
into **Ready** (active, with the frozen part in brackets after a ❄,
shown when there is one) and **Resting**. With
home roasting on and the viewer's `showGreenStock` (`auth.md` §1),
**Green** adds the `weightLeftGrams` of green coffees not archived
(`green-coffees.md`).

  The bean form suggests roaster, coffee, producer and supplier names from
  this list, archived beans included (no separate names endpoint).

**Effective roast age** (days), computed by clients and the worker, as of
calendar date `D`:
`(D − roastDate) − Σ days frozen between roastDate and D`, where a period
counts from `frozenOn` up to `thawedOn` (or `D` while still frozen). So the
age stops while frozen and resumes after thawing. Without a `roastDate` there
is no age.

## `POST /api/workspaces/:workspaceId/beans`

- **Auth Required:** `true` (role `owner` or `barista`)
- **Body:**
  ```json
  {
    "roasterName": "Onyx Coffee Lab",
    "beanName": "Southern Weather",
    "processId": "uuid",
    "roastDate": "2026-10-01",
    "inventoryWeightGrams": 250,
    "showOnPublicMenu": true,
    "roastType": "filter",
    "detailedRoastLevel": "city",
    "blendType": "single_origin",
    "decaf": false,
    "website": "https://onyxcoffeelab.com/products/southern-weather",
    "priceAmount": 21.5,
    "priceCurrency": "USD",
    "bagWeightGrams": 283,
    "notes": "Sweet and round. Roaster suggests 1:16.",
    "flavorProfile": "Milk chocolate, plum, cane sugar",
    "originArea": "south_america",
    "country": "Colombia",
    "region": "Huila",
    "altitudeMasl": 1950,
    "varieties": ["Pink Bourbon", "Caturra"],
    "species": ["arabica"],
    "roastWeightLossPercent": 14.5,
    "producer": "Finca El Paraíso",
    "purchaseDate": "2026-10-05",
    "greenSupplier": "Covoya",
    "batchNumber": "3",
    "rating": 4,
    "review": "Juicy on the V60, thin as espresso."
  }
  ```
  `roasterName` and `beanName` are required (trimmed, 1–255 chars).
  `processId` (one of the workspace's processes, §4b, hidden ones included;
  `400` for any other id), `roastLevel` (one of
  `ROAST_LEVELS`: `light`, `medium_light`, `medium`, `medium_dark`, `dark`;
  see `detailedRoastLevel` below) and `roastDate` (ISO date or datetime) are
  optional and nullable. `inventoryWeightGrams` is an integer ≥ 0 (default `0`); brews use it up (§6, "Bean stock").
  `showOnPublicMenu` defaults to `true`.

  `containerId` is an optional workspace container UUID (see §3i). Omit it
  on create to use the workspace's `new` or `resting` default, depending on
  whether the bean starts resting. Send `null` for no container. An archived
  container can stay on an existing bean. New assignments require an active
  container in the same workspace. On PATCH, omission keeps the current value
  and `null` clears it. Settings → Fields can hide the picker (`bean.container`).

  `lastCountedAt` (ISO datetime or `null`) is read-only: when the bean was
  last weighed or marked Matches (see **Inventory count** below). Editing
  `inventoryWeightGrams` by hand doesn't change it.
  **Next bag** uses the same creation defaults. The container has no carry-over box.

  Optional details, all nullable except `decaf`:
  - `roastType`: what it was roasted for, one of `ROAST_TYPES` (`filter`,
    `espresso`, `omni`); `null` = unknown.
  - `detailedRoastLevel`: one of `DETAILED_ROAST_LEVELS`, lightest to
    darkest: `cinnamon`, `american`, `new_england`, `half_city`,
    `modern_light`, `city`, `city_plus`, `full_city`, `full_city_plus`,
    `italian`, `vienna`, `french`. Each implies a `roastLevel`
    (`DETAILED_ROAST_TO_LEVEL` in `docs/schema.md`), which the API sets:
    - a detailed level sets `roastLevel` from the mapping; a `roastLevel`
      sent with it that doesn't match is a `400`;
    - clearing a stored `detailedRoastLevel` (sending `null`) clears
      `roastLevel` too, unless the same body sends one; a `null` for a bean
      that has no detailed level leaves `roastLevel` as it is;
    - `roastLevel` can be set on its own only while the bean has no
      detailed level (older beans and clients).
  - `blendType`: one of `BLEND_TYPES` (`single_origin`, `blend`, `other`).
  - `decaf`: boolean, default `false`.
  - `website`: an `http` or `https` URL, ≤500 chars (blank becomes `null`).
  - `priceAmount` (> 0, ≤2 decimals) and `priceCurrency` (ISO 4217 code,
    3 letters, uppercased): the price of one bag, both or neither. On `PATCH`
    the rule applies to the bean after the change.
  - `bagWeightGrams`: integer 1–100000. With a price, clients show a price
    per gram; it isn't stored.
  - `notes`: free text, ≤2000 chars.
  - `flavorProfile`: the roaster's tasting notes, free text, ≤500 chars.
  - `originArea`: where it was grown, one of `ORIGIN_AREAS` (`africa`,
    `arabia`, `central_america`, `south_america`, `asia`, `pacific`).
    `central_america` includes Mexico and the Caribbean.
  - `country`: free text, ≤100 chars; a blend may list several. Clients
    may suggest countries and fill in `originArea` from them; the API
    doesn't check that the two agree.
  - `region` (the growing area within the country, e.g. `Yirgacheffe`) and
    `producer` (farm, co-op or washing station): free text, ≤255 chars each.
  - `altitudeMasl`: integer 0–9000, metres above sea level. Clients show it
    in feet when the person prefers (docs/api/auth.md §1 preferences); it's
    always stored in metres.
  - `varieties`: the coffee's varieties (cultivars) as the roaster names
    them, a list of 1–20 names, each trimmed and 1–100 chars
    (`["SL28", "SL34"]`, `["Pink Bourbon"]`). Each is kept once, ignoring
    case (the first spelling wins). Clients suggest common varieties and the
    workspace's own while typing, and rewrite a known variety written another
    way ("SL-28", "Ruiru-11") to the suggested spelling when it's added
    (client only; the API stores what it's sent).
  - `species`: a list of `COFFEE_SPECIES` (`arabica`, `robusta`, `liberica`,
    `excelsa`, `eugenioides`); a blend may have several. Stored once each,
    in that order.
  - For both, `[]` is stored (and returned) as `null`, "not stated". A copy
    of a bean keeps them; they're in the beans CSV ("Varieties", "Species",
    comma-separated) and on the public menu as the `variety` detail.
  - `roastWeightLossPercent`: the green weight lost in roasting, in %:
    above 0, at most 40, one decimal place (`14.5`). How developed the
    roast is (about 11–13% light, 14–16% medium, 17%+ dark). It belongs to
    one bag's roast, so copying a bean leaves it out. In the beans CSV as
    "Roast loss (%)"; not on the public menu.
  - `purchaseDate`: `YYYY-MM-DD`, at most one day after the server's date.
  - `greenSupplier`: who sold the green coffee, free text, ≤255 chars.
  - `batchNumber`: which roast of this coffee, free text, ≤50 chars (`"3"`,
    `"R-12"`). Home roasters roast a little at a time and log each batch as
    its own bean. Clients show it after the bean's name ("· Batch 3"), and
    copying a bean suggests the next whole number. The beans table has a **Batch**
    column, sorted with numbers by value (3 before 12). Not on the public menu.
  - `rating`: the bean overall, 0.5–5 in steps of 0.5 (as a brew's,
    `docs/api/brew-logs.md` §6).
  - `review`: what the coffee was like overall, ≤2000 chars (`notes` hold the
    facts: "Roaster suggests 1:16"). Not on the public menu, and not sent to
    the brew analysis or Suggest parameters.
- **Success (`201 Created`):** `{ "bean": { ...bean } }`
- **Errors:** `400` invalid body, a price without its currency (or the
  reverse), or a `roastLevel` that contradicts the detailed level; `403`
  viewer.

  > **Frontend (batch add):** with the workspace's `batchAddBeans` on
  > (`workspaces.md` §2), Add bean has **Add several batches**: the same
  > form, with a **Carry over** box by each field (and on Photos), starting
  > from `beanCarryOver`. **Next batch** saves the bean (this `POST`, then
  > its photos) and starts the next with the ticked fields kept, the rest
  > blank and the batch number moved on; the ticks stay as set. **Done**
  > saves the last one; once some are saved, **Finish** leaves without
  > saving the one open.

## `PATCH /api/workspaces/:workspaceId/beans/:beanId`

- **Auth Required:** `true` (role `owner` or `barista`)
- **Body:** any non-empty subset of the `POST` fields, with the same rules.
  Unknown fields are rejected. `processId`, `roastLevel`, `roastDate` and every
  optional detail except `decaf` can be set to `null`.

  Also `"archived": true | false`, like a grinder's `archived` (§3b). `true`
  sets `archivedAt` to now (unchanged if already archived); `false` restores
  the bean. It can go with other fields, e.g.
  `{ "archived": true, "rating": 4 }` when a bean is rated as it's archived.
  Archived beans leave the public menu (§7). `archived: true` ends a rest
  (**Resting** above).

  > **Frontend (Resting):** an active, unfrozen bean has **Rest…** (the
  > ready day and the brew picker box); a resting one has **Make active…**,
  > which asks **Make active** or **Freeze and make active** (`POST …/freeze`).
  > The bean form has a **Resting** box with the same two fields. The
  > state dialogs prefill the container from Settings → Defaults when
  > available. For **Freeze and make active**, the Make active dialog uses
  > its displayed choice. Saving a state dialog leaves stock unchanged.

  > **Frontend (rating prompt):** archiving a bean with no `rating` first asks
  > for one (stars, **Rate and archive** or **Skip rating**) and offers the
  > Review, with **Suggest with AI** (`analysis.md` §8e), saved either way.
  > Archived beans that are still unrated are listed on the Archived tab with
  > a **Rate** button until they're rated.
- **Success (`200 OK`):** `{ "bean": { ...bean } }`
- **Errors:** `400` invalid or empty body, or resting an archived bean;
  `403` viewer; `404` bean not in this workspace; `409` resting a frozen
  bean.

## `GET /api/workspaces/:workspaceId/beans/:beanId/brew-summary`

How this bag's brews went, for the hint where a bean is rated and the
brewers offered for a review draft (`analysis.md` §8e).

- **Auth Required:** `true` (any member)
- **Success (`200 OK`):**
  ```json
  {
    "brewCount": 14,
    "ratedCount": 12,
    "averageRating": 3.83,
    "brewers": [{ "id": "uuid", "name": "V60", "brewCount": 9 }]
  }
  ```
  Brews still steeping aren't counted. `averageRating` is the coffee's own
  `rating` (not `drinkRating`), to 2 decimals, `null` with nothing rated.
  `brewers`, by name, are those used, archived ones too; a brew with no
  brewer counts towards `brewCount` only.
- **Errors:** `404` not a bean in this workspace.

## `DELETE /api/workspaces/:workspaceId/beans/:beanId`

The schema cascades a bean's deletion to its `brew_logs` and their
`llm_analyses`, so deleting a bean with history needs explicit confirmation.

- **Auth Required:** `true` (role `owner` or `barista`)
- **Query:** `?deleteBrewLogs=true` confirms that the bean's brew logs (and
  their analyses) should be deleted with it. Without it, a bean that has brew
  logs is not deleted.
- **Success (`204 No Content`)**; its photo files go too (§4c).
- **Errors:** `403` viewer; `404` bean not in this workspace; `409` the bean
  has brew logs and `deleteBrewLogs=true` was not passed, with body
  `{ "error": "...", "brewLogCount": 12 }`.

> **Frontend requirement (confirm before deleting brew history):** call
> `DELETE` without the query first. On `409`, show a confirmation dialog using
> `brewLogCount`, e.g. *"Deleting this bean will also permanently delete its
> 12 brew logs and their AI suggestions. Consider archiving it instead."*,
> with actions **Cancel**, **Archive instead** (`PATCH` `archived: true`; for
> a bean that's already archived, **Hide instead**, `showOnPublicMenu: false`)
> and **Delete everything** (retry with `?deleteBrewLogs=true`). Never send `deleteBrewLogs=true`
> without the user confirming that dialog.

## `POST /api/workspaces/:workspaceId/beans/:beanId/freeze`

Starts a freeze period. A frozen bean is active, so this ends a rest
(**Resting** above).

- **Auth Required:** `true` (role `owner` or `barista`)
- **Body:** `{ "date": "2026-10-15" }` (optional; defaults to the server's
  current date). Clients should send the user's local date. Include
  `containerId` to change the container in the same write. Omit it to
  keep the current container or send `null` to clear it.
- **Rules:** the date can't be before the bean's `roastDate`, before the
  previous period's `thawedOn`, or more than one day after the server's
  current date (allowing for time zones).
- **Success (`200 OK`):** `{ "bean": { ...bean } }`
- **Errors:** `400` invalid date, container, or rule broken; `403` viewer; `404` bean not
  in this workspace; `409` already frozen.

## `POST /api/workspaces/:workspaceId/beans/:beanId/thaw`

Ends the open freeze period.

- **Auth Required:** `true` (role `owner` or `barista`)
- **Body:** `{ "date": "2026-10-20" }` (optional, same as freeze)
- **Rules:** the date can't be before that period's `frozenOn`, or more than
  one day after the server's current date.
- **Success (`200 OK`):** `{ "bean": { ...bean } }`
- **Errors:** `400` invalid date, container, or rule broken; `403` viewer; `404` bean not
  in this workspace; `409` not frozen.

## `PATCH /api/workspaces/:workspaceId/beans/:beanId/freezes/latest`

Corrects the latest freeze period: the open one, else the one thawed last
(periods never overlap). Ages everywhere, including the AI's, are worked out
from the periods, so a correction applies to past brews too.

- **Auth Required:** `true` (role `owner` or `barista`)
- **Body:** `{ "frozenOn"?: "2026-10-03", "thawedOn"?: "2026-10-10" | null }`
  (at least one). `thawedOn: null` un-thaws: the bean is frozen again from
  the same period.
- **Rules:** `frozenOn` can't be before the roast date or the previous
  period's `thawedOn`; `thawedOn` can't be before `frozenOn`; neither can be
  more than one day after the server's current date.
- **Success (`200 OK`):** `{ "bean": { ...bean } }`
- **Errors:** `400` invalid body or rule broken; `403` viewer; `404` bean not
  in this workspace, or it has no freeze periods.

## `DELETE /api/workspaces/:workspaceId/beans/:beanId/freezes/latest`

Deletes the latest freeze period (e.g. a freeze recorded by mistake); its
days count toward the roast age again. The period before it, if any, becomes
the latest.

- **Auth Required:** `true` (role `owner` or `barista`)
- **Success (`200 OK`):** `{ "bean": { ...bean } }`
- **Errors:** `403` viewer; `404` bean not in this workspace, or no periods.

## `POST /api/workspaces/:workspaceId/inventory`

**Inventory count** (F-INVENTORY): sets beans' stock from a scale reading.
The Do inventory page sends every weighed or Matches row when you press
**Finish**. The **List** and **One at a time** views share the same round and
retain entries when you switch. **Weigh** on one bean sends one row. The
round lives on the page until Finish, and the request leaves out skipped beans.

- **Auth Required:** `true` (role `owner` or `barista`)
- **Body:**
  ```json
  { "counts": [
    { "beanId": "uuid", "grossGrams": 1000.5 },
    { "beanId": "uuid", "containerId": "uuid", "grossGrams": 640 },
    { "beanId": "uuid", "matches": true }
  ] }
  ```
  1–1000 rows, each bean at most once. Each row has exactly one of
  `grossGrams` (the scale reading: ≥ 0, < 100000, at most 2 decimals) or
  `matches: true` (stock is right). `containerId` is optional: omitted keeps
  the bean's container, `null` clears it, a UUID moves the bean into that
  container (same rules as the bean's `containerId`: a new pick must be an
  active container of this workspace).
- **Rules:** net = round(`grossGrams` − container `weightGrams`) to whole
  grams; with no container, net = round(`grossGrams`). A weighed row sets
  `inventoryWeightGrams` to net; a Matches row leaves it. Both set
  `lastCountedAt` to now and save the row's container. Net < 0 refuses the
  request. All or nothing: if any row fails, no bean changes. Two members
  counting the same bean: the last request wins. A brew logged later still
  uses up stock (§6, "Bean stock") and leaves `lastCountedAt` alone.
- **Success (`200 OK`):** `{ "beans": [ { ...bean } ] }`, the counted beans.
- **Errors:** `400` invalid body, a bean or container not in this workspace,
  or net < 0 (`counts.N.grossGrams: lighter than its container (386 g)`,
  where N is the row's index); `403` viewer.
