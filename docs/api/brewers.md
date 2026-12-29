# 3. Brewers

> Part of the API spec. Conventions, auth rules and the section index are in
> [README.md](README.md); a bare `§N` refers to that index.

What makes the coffee: a V60, a French press, an AeroPress, an OXO Rapid
Brewer, an espresso machine, a moka pot. Recipes (§5) belong to a brewer from
their workspace's list. How a cup is brewed (pour over, a soup shot, moka) is
the recipe's `style` (§5).

- **Brew method** (`methodId`): one of the workspace's methods (§3e), how
  brewers are grouped (brewers have no category; categories are for drinks,
  §5d). Its behaviour is the brewer's **`kind`** (one of `METHOD_KINDS`),
  which changes how the app works. It decides the recipe fields, steps and timer, and which
  drinks the brewer can make (a drink needs a method, §5c).

  | `kind` | Examples | Recipe fields (§5) |
  |---|---|---|
  | `filter` | V60, Chemex, French press, AeroPress, OXO Rapid Brewer | dose + water, estimated yield, steps with pours |
  | `espresso` | Linea Mini, Gaggia Classic | dose + target yield (no water), shot time and first-drop windows |
  | `stovetop` | Moka pot, ibrik | as filter |
  | `other` | Siphon, anything else | as filter |

  A custom method (Siphon, Turkish…) behaves like one of these (§3e).

New workspaces start with no brewers; owners add their own in first-time setup
(§2) or under Bar setup. Milk drinks like a latte are drinks (§5c):
they need espresso, so any espresso brewer can make them; The Atlas needs
filter coffee, so any filter brewer (a V60, a French press, an OXO) can.

**Espresso capabilities** describe who controls each part of the shot, so the
shot timer notes what the machine can't do and the AI knows what can be
adjusted. Other kinds keep `none`.

| Field | Values (default `none`) |
|---|---|
| `preinfusion` | `none`, `automatic` (the machine does it), `manual` (paddle, lever or button) — `PREINFUSION_MODES` |
| `flowControl`, `pressureControl` | `none`, `manual` (paddle, lever, needle valve), `programmable` (profiles) — `PROFILE_CONTROLS` |

**Brewing and the menu:** when brewing, "What are you making?" lists the
methods that have active brewers; picking one asks for the brewer, then its
recipe. The public menu shows a brewer's plain brew only where the menu
builder (§7b) places it, under the item's name (e.g. "Espresso" for a Linea
Mini).

**Finish offset** (`finishOffsetSec`, optional, nullable, whole seconds −60 to
60): for a brewer whose brew ends while your hands are still busy, such as
pressing an OXO until the hiss. The timer takes it off the time when Finish &
Save is tapped, never going back past the last mark or below 0. A negative
offset adds the seconds instead, for someone who taps early. A recipe can set its own (§5).
`null` = none. The log form says how much came off (or was added) and can undo it until the
brew is saved; the time as tapped isn't stored.

**Start trigger** (`startTrigger`, optional, nullable): what starts the timer's
clock when a Bluetooth scale is connected.

| Value | The clock starts when |
|---|---|
| `null` | the device's own setting decides (Settings → Brew setup → Start on first pour) |
| `button` | Start is tapped |
| `pour` | the weight goes above 2 g |
| `lift` | the weight goes below −20 g (the brewer is lifted off the scale) |
| `either` | whichever of the two comes first |

Any other value is a `400`. A recipe can set its own (§5). Every brewer kind
accepts it, because a brewer can change kind, but only filter brews use it.
How the timer behaves: `docs/timer_architecture.md` §4. Not sent to the AI.

**Grounds retention** (`groundsRetention`, optional, nullable, g per g of
coffee, 0.3–3.5 with ≤ 2 decimals): how much water the spent grounds keep,
for the brew page's and recipe form's yield estimate (`water − retention ×
dose`). A pressed brewer (OXO, AeroPress) squeezes most of it out and keeps
about 1 g/g; a drip cone keeps 2 or more. `null` = learned: the median of
the measured brews with this brewer (any bean or recipe), and the roast-level
default until there are some. The brewer form shows the learned figure and
can save it. Where it sits among the other sources: `docs/features.md`,
"Yield estimate". Not sent to the AI.

**Default vessel** (`defaultVesselId`, optional, nullable): a vessel (§3g) in
this workspace, archived allowed; `400` "defaultVesselId: not a vessel in
this workspace". Deleting the vessel sets it back to `null`.
What a new brew is weighed in, highest first: a repeated brew's vessel
(when Repeat brews keeps it, `repeatKeeps` `vessel`, even if that brew was
weighed directly), the recipe's `defaultVesselId` (§5), the brewer's, the
vessel last used (when Brew setup remembers it), else directly. Archived
vessels are skipped.

Archiving works like grinders (§3b): archived brewers leave the pickers, and
past brews keep showing them. `createdAt` (read-only) is when the brewer was added.

**Brewer object:**

```json
{
  "id": "uuid",
  "name": "Linea Mini",
  "kind": "espresso",
  "notes": "18 g VST basket",
  "preinfusion": "manual",
  "flowControl": "manual",
  "pressureControl": "none",
  "finishOffsetSec": null,
  "startTrigger": null,
  "groundsRetention": null,
  "defaultVesselId": null,
  "archivedAt": null,
  "createdAt": "2026-10-18T09:00:00.000Z"
}
```

## `GET /api/workspaces/:workspaceId/brewers`

- **Auth Required:** `true` (any member)
- **Success (`200 OK`):** `{ "brewers": [ { ...brewer } ] }`: active first,
  then archived, each by `name`.

## `POST /api/workspaces/:workspaceId/brewers`

- **Auth Required:** `true` (role `owner` or `barista`)
- **Body:** `{ "name": "Chemex", "methodId": "uuid" }` (`name` trimmed,
  1–100 chars). `methodId`: one of the workspace's methods (§3e); the
  brewer's `kind` is its behaviour. Older clients may send `kind` instead
  (that kind's built-in method; default `filter`); a `kind` sent with a
  `methodId` must match its behaviour (`400`). Optional: `notes`
  (≤ 255), `finishOffsetSec`, `startTrigger`, `groundsRetention` and `defaultVesselId` (default `null`) and the capabilities
  (default `none`). Blank text becomes `null`.
  Unknown fields are rejected, including the removed `categoryId`,
  `menuName`, `description` and `showOnPublicMenu`.
- **Success (`201 Created`):** `{ "brewer": { ...brewer } }`
- **Errors:** `400` invalid body; `403`
  viewer; `409` a brewer with that name already exists in this workspace
  (case-insensitive).

## `PATCH /api/workspaces/:workspaceId/brewers/:brewerId`

Recipes and brew logs reference it by ID, so a rename shows up everywhere at once.

- **Auth Required:** `true` (role `owner` or `barista`)
- **Body:** any non-empty subset of the `POST` fields (same rules), plus
  `archived` (`true` archives it, keeping the first archive date; `false`
  restores it).
- **Success (`200 OK`):** `{ "brewer": { ...brewer } }`
- **Errors:** `400` invalid or empty body; `403` viewer; `404` not in this workspace; `409` another brewer
  already has that name (case-insensitive; changing only the case is
  allowed), or the kind would change while recipes use it (recipe fields
  differ by kind), with body `{ "error": "...", "recipeCount": 2 }`.

## `GET /api/workspaces/:workspaceId/brewers/:brewerId/usage`

What deleting it would take with it (see README, "Deleting").

- **Auth Required:** `true` (any member)
- **Success (`200 OK`):** `{ "recipeCount": 2, "brewLogCount": 5, "menuItemCount": 1 }`: its recipes (deleted with it), the brews made with it or with those recipes (unlinked from both), and the menu items that show it (removed).
- **Errors:** `404` not in this workspace.

## `DELETE /api/workspaces/:workspaceId/brewers/:brewerId`

Deletes the brewer **and its recipes** (with their steps and grind starting
points). Brews made with it or with those recipes are kept, with `brewerId`
and `recipeId` set to `null`; drinks lose those recipes as their default;
menu items that show the brewer are removed. Clients warn first, from
`/usage`. Drinks don't tie up a brewer (they need a kind, not a device).

- **Auth Required:** `true` (role `owner` or `barista`)
- **Success (`204 No Content`)**
- **Errors:** `403` viewer; `404` not in this workspace.
