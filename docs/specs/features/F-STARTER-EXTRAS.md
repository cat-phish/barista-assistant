# F-STARTER-EXTRAS: Starter data extras: named recipes, water and drink categories

Status: Approved
Milestone: none

Backlog: B-093 (extends F-SETUP, B-004).

## Context

First-time setup (F-SETUP, `POST /api/workspaces/:workspaceId/setup` in
`docs/api/workspaces.md`) adds your brewers, a grinder and one generic
starter recipe per brewer. This feature adds:

- six well-known **named recipes**, credited to their authors in the
  recipe name, listed under their brewer on the brewers step;
- an **extras step** with two starter water profiles and three drink
  categories.

Everything still ships in the same bundled file
(`backend/src/starter/starter.json`) and installs through the same list
import (`backend/src/listImport.ts`), so there is one validation and
matching path. A named recipe is an ordinary recipe: no new field, so no
migration, field registry entry, backup column or AI-context change.

## Behavior

Named recipes
- STARTER-EXTRAS-1: The bundled file holds six named recipes:
  | Brewer | Recipe |
  | --- | --- |
  | V60 | Tetsu Kasuya's 4:6 method |
  | V60 | James Hoffmann's Ultimate V60 |
  | French press | James Hoffmann's French press |
  | AeroPress | James Hoffmann's AeroPress |
  | AeroPress | Tim Wendelboe's AeroPress |
  | V60 | Scott Rao's V60 |
- STARTER-EXTRAS-2: The author's credit is part of the recipe name, in the
  form `<method name> (<author>), <dose> g to <water> g`. Example:
  "4:6 method (Tetsu Kasuya), 20 g to 300 g". There is no separate
  credit or source field.
- STARTER-EXTRAS-3: A named recipe copies only parameters from the
  author's own published version: dose, water, temperature, pour amounts
  and times. Step labels are our own words. The file holds no photos,
  logos, links, or text copied from the authors' posts or videos.
- STARTER-EXTRAS-4: No name, step or note says or implies "official" or
  "endorsed".
- STARTER-EXTRAS-5: On the brewers step, each named recipe is listed under
  its brewer, next to that brewer's generic starter recipe, as a checkbox,
  unticked by default.
- STARTER-EXTRAS-6: Ticking a named recipe also ticks its brewer.
  Unticking the brewer unticks its named recipes.
- STARTER-EXTRAS-7: A named recipe's grind follows SETUP-5: the grinder's
  starting point for its method when one was given, else blank.

Extras step
- STARTER-EXTRAS-8: A new **Extras** step sits between the grinder step
  and the review step. Every item on it is unticked by default. Skip works
  here as on every other step (SETUP-7).
- STARTER-EXTRAS-9: Water profiles offered: **Third Wave Water** and
  **SCA target water**. Values are checked against each one's published
  source. The SCA standard gives a range, so the SCA profile stores its
  target values and its `notes` says they are the target values of the
  SCA range.
- STARTER-EXTRAS-10: A starter water profile is never made the workspace
  default water.
- STARTER-EXTRAS-11: Drink categories offered: **Espresso drinks**,
  **Filter**, **Iced**. New categories are added after any existing
  categories (`position` after the current highest).
- STARTER-EXTRAS-12: The review step lists the ticked named recipes, water
  profiles and drink categories along with the brewers, recipes and
  grinder it lists today (SETUP-4).

Reruns and matching
- STARTER-EXTRAS-13: Settings → Data → **Add starter equipment and
  recipes** (SETUP-10) shows the named recipes and extras on every run,
  not only the first.
- STARTER-EXTRAS-14: Anything already in the workspace by name is reused,
  not duplicated: recipes by name and brewer (as today), water profiles
  and drink categories by name. A reused item keeps its current values.
- STARTER-EXTRAS-15: A ticked named recipe whose brewer already exists is
  added to that brewer (existing rule: a missing recipe for an existing
  brewer is added).
- STARTER-EXTRAS-16: A failed install changes nothing (one transaction,
  SETUP-13), extras included.

## Interfaces

- Bundled file `backend/src/starter/starter.json` gains:
  - the six named recipes in `recipes` (with their steps);
  - a `water_profiles` list;
  - a `drink_categories` list.
- Route `POST /api/workspaces/:workspaceId/setup` body gains three optional
  arrays, each holding exact names from the bundled file (unknown name =
  `400`):
  ```json
  {
    "brewers": ["V60"],
    "namedRecipes": ["4:6 method (Tetsu Kasuya), 20 g to 300 g"],
    "waterProfiles": ["Third Wave Water"],
    "drinkCategories": ["Filter", "Iced"]
  }
  ```
  A named recipe whose brewer is missing from `brewers` is accepted and
  its brewer added with it (the backend does not rely on the frontend's
  auto-tick). Missing arrays count as empty, so older clients keep
  working.
- A way for the frontend to read the named recipes and extras offered
  (names, brewer, short summary): reuse however `SetupView.vue` reads the
  brewer list today; add an endpoint only if it has none.
- Frontend: `SetupView.vue` gains the named recipe checkboxes and the
  Extras step.
- Docs: `docs/api/workspaces.md` (setup body), `docs/api/backup.md`
  "Starter equipment and recipes", F-SETUP Extensibility pointer.

## Examples

Fresh workspace. The person ticks AeroPress, then ticks "AeroPress (Tim
Wendelboe)" and, on Extras, Third Wave Water and Filter. Result: brewer
AeroPress; recipes "AeroPress standard" and the Wendelboe recipe; water
profile Third Wave Water (not default); drink category Filter at the end
of the list.

Rerun on a workspace that already has V60, a water profile named "Third
Wave Water" with the person's own values, and categories "Coffee" and
"Tea". The person ticks the 4:6 recipe, Third Wave Water and Iced. Result:
the 4:6 recipe is added to the existing V60; the existing Third Wave Water
keeps its values; Iced is added after Tea.

## Extensibility

- Keep the steps data-driven from the bundled file: adding a named recipe
  or an extra later is a content change in `starter.json`, not a code
  change.
- Starter drinks, notes and menu entries (Non-goals) would be more lists
  in the same file and step.

## Security & safety

- The route accepts only names present in the bundled file for the new
  arrays. No free text reaches the import from them.
- The install still goes through list import validation and size limits
  (`backup.md` SEC-61), owner only, one transaction.
- Licensing: parameters only, own wording, no media or links, no
  "official"/"endorsed" wording (STARTER-EXTRAS-3, -4). Each recipe is
  checked against the author's own published version when written into
  the file.

## Non-goals

- Starter drinks (latte, flat white): each needs ingredients first.
- Notes with example calculators.
- Menu entries: these need drinks first.
- A recipe `source` or credit field.
- Making a starter water profile the default.

## Open questions

- None from the grill. Implementation detail to confirm while writing the
  file: the exact recipe names (dose and water for each author's
  version), and the published values for both water profiles.

## Tasks

- [ ] Content: write the six named recipes and two water profiles into
  `starter.json`, each checked against its published source (record the
  source URL in the PR description, not in the file).
- [ ] Backend: accept `namedRecipes`, `waterProfiles`, `drinkCategories` in
  the setup route; build the file subset; category `position` after
  existing; tests for fresh install, rerun reuse, and unknown names.
- [ ] Frontend: named recipe checkboxes under each brewer (auto-tick the
  brewer), Extras step, review list.
- [ ] Docs: `docs/api/workspaces.md`, `docs/api/backup.md`, F-SETUP
  Extensibility.
