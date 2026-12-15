# F-SETUP: First-time setup: your equipment and starter recipes

Status: Approved
Milestone: none

Backlog: B-004 (extras are B-093).

## Context

A new workspace starts nearly empty: the default brewers, prep tools and
brew problems, and nothing else. This feature adds a short, skippable
wizard right after creating a workspace. You tick your brewers, name your
grinder, and get one generic starter recipe per listed brewer you ticked.
It replaces seeding `DEFAULT_BREWERS`.

The brewer list and starter recipes ship as a bundled file in the list-export
format and install through the list import (`backend/src/listImport.ts`,
`docs/api/backup.md` "By list"), so there is one validation and matching path.

## Behavior

- SETUP-1: After a workspace is created, the owner is sent to `/setup`
  (proposed route). Restoring a backup as a new workspace does not show it.
- SETUP-2: Step 1, brewers. A fixed list of checkboxes (V60, Kalita Wave,
  Chemex, AeroPress, French press, Moka pot, espresso machine; final list in
  Open questions). The person can also add a brewer by name and method
  (`brewer_methods`).
- SETUP-3: Step 2, grinder. A name (required to continue unless skipped) and
  an optional starting grind setting per method of the ticked brewers
  (`docs/api/grinders.md` §3b grind starting points).
- SETUP-4: Step 3, review. Lists the starter recipes that will be added (one
  per ticked listed brewer). The person confirms. The wizard then ends on the
  Brew page.
- SETUP-5: A starter recipe uses a generic plain name and the steps and
  numbers in the starter file. Its grind is the grinder's starting point for
  its method when one was given, else blank.
- SETUP-6: A brewer added by name gets no starter recipe.
- SETUP-7: **Skip** is available on every step. Skipping adds no brewers and
  no recipes. Workspace creation no longer seeds `DEFAULT_BREWERS`.
- SETUP-8: Still seeded at creation, as today: prep tools
  (`DEFAULT_PREP_TOOLS`), brew problems (`DEFAULT_BREW_PROBLEMS`), bean
  processes, recipe styles and brewer methods.
- SETUP-9: Install uses the list import with the bundled file, filtered to
  the ticked brewers and their recipes, plus the grinder and its starting
  points. Name matching skips what already exists.
- SETUP-10: Settings → Data → **Add starter equipment and recipes** (owners
  only, like list import) runs the same wizard again.
- SETUP-11: Installed entries are ordinary entries, not marked as examples.
- SETUP-12: Existing workspaces are untouched.
- SETUP-13: A failed install (validation, network) shows the error, changes
  nothing, and lets the person retry or skip.

## Interfaces

- Bundled file: `backend/src/starter/starter.json` (path proposed), list-export
  format, `"scope": "lists"`, lists `brewers` and `recipes`.
- Route (proposed): `POST /api/workspaces/:workspaceId/setup` with body
  `{ brewers: string[], customBrewers: {name, methodId}[], grinder?: {name,
  startingPoints: {methodId, setting}[]} }`; the backend builds the file
  subset and calls the list import. Owner only. Documented in
  `docs/api/workspaces.md` and `docs/api/backup.md`.
- Frontend: `SetupView.vue` at `/setup`; link from Settings → Data.
- Code change: remove `DEFAULT_BREWERS` seeding in
  `backend/src/routes/workspaces.ts`; tests that expect default brewers on a
  new workspace need updating.

## Examples

Ticked V60 and AeroPress, grinder "Comandante C40" with V60 = 21 clicks:
adds brewers V60 and AeroPress, grinder with one starting point, recipes
"V60, 15 g to 250 g" (grind 21) and "AeroPress standard" (grind blank).

Draft starter recipes (**for the user to check**):

| Brewer | Recipe name | Dose / water | Steps |
| --- | --- | --- | --- |
| V60 | V60, 15 g to 250 g | 15 g, 250 g, ~93 °C | Rinse filter; bloom 45 g for 40 s; pour to 250 g by 1:45; drawdown by ~3:00 |
| Kalita Wave | Kalita Wave, 16 g to 260 g | 16 g, 260 g, ~93 °C | Rinse; bloom 48 g for 30 s; pour to 260 g in 3 pulses; finish by ~3:30 |
| Chemex | Chemex, 30 g to 500 g | 30 g, 500 g, ~94 °C | Rinse thick filter; bloom 60 g for 45 s; pour to 500 g by 2:30; finish by ~4:30 |
| AeroPress | AeroPress standard | 15 g, 230 g, ~90 °C | Rinse; add water to 230 g; stir 10 s; steep to 2:00; press 30 s |
| French press | French press, 30 g to 500 g | 30 g, 500 g, ~95 °C | Add water; steep 4:00; break crust and skim; wait 5 min; plunge gently |
| Moka pot | Moka pot standard | basket full, hot water to valve | Fill base with hot water below valve; fill basket, level; medium heat; stop when it sputters; cool base |
| Espresso machine | Espresso 1:2 | 18 g in, 36 g out, ~93 °C | Purge; dose and tamp level; pull 25–30 s to 36 g |

## Extensibility

- B-093 adds named recipes and an extras step to the same bundled file and
  wizard. Keep the wizard steps data-driven from the bundled file.

## Security & safety

- The setup route is owner-only and checks the workspace; it accepts only
  names of brewers present in the bundled file plus validated custom ones
  (same limits as the brewer API).
- The install goes through the existing list import validation and size
  limits (`backup.md` SEC-61); no new parser.
- No secrets or user data in the bundled file.

## Non-goals

- Well-known named recipes (the 4:6 method etc.), with attribution (B-093).
- An extras step: water profiles, drink categories, notes, menu entries.
- A catalog of known grinders with typical settings (B-010).

## Open questions

- **Exact brewer list and each starter recipe's steps/numbers:** the table
  above is a draft; please check and correct.
- **Rerun:** a ticked brewer that already exists by name: does its starter
  recipe still get added if that recipe is missing? Proposed: yes, matched
  per item by name.
- **Where it lives:** own route `/setup` after Create, reached from Settings →
  Data on rerun. OK?
- Grinder step: is the grinder name required to continue, or optional with
  its own Skip?

## Tasks

- [ ] Draft and verify the bundled starter file.
- [ ] Backend: stop seeding `DEFAULT_BREWERS`; setup route using list import;
  update tests that rely on default brewers.
- [ ] Frontend: `SetupView.vue` wizard, redirect after create, Settings →
  Data rerun entry.
- [ ] Docs: `docs/api/workspaces.md`, `docs/api/backup.md`, glossary.
