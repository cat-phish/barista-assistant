# F-USUAL-GRIND: Usual grind adjustment, learned per method

Status: Implemented
Milestone: none

Backlog: B-006.

Needs F-GRIND-DIAL, which gives changes in clicks. Doesn't need F-GRINDER-DATA.

## Context

A grinder has one typed **Usual adjustment**: how far you usually move the dial between brews.
The AI sizes its grind changes by it. One number may not fit both espresso and filter, and many
people don't know their own habit well enough to type it.

The app can work it out from the brews already logged, for each method.

## Behavior

Learning it
- USUAL-GRIND-1: The app looks at a person's own brews on one grinder with the same bean and the
  same recipe, in the order they were brewed. The same bean means the same coffee (roaster and
  name), whichever bag it came from. Each pair of neighbours with different grind
  settings is one **grind change**. Its size is the difference, whichever way it went.
- USUAL-GRIND-2: Changes are collected per method (filter, espresso, stovetop, other) over all
  beans and recipes. A pair with the same setting isn't a change.
- USUAL-GRIND-3: From 5 changes on, the usual move for that method is the middle one (the
  median), rounded to a whole click on a dial with turns. On a Plain number grinder it is
  rounded to the step size, or to 0.01 without one. It is never less than one step.
- USUAL-GRIND-4: Brews without a recipe or a grind setting, brews still steeping, experiment cups
  kept apart, and old settings that couldn't be read (GRIND-DIAL-24) are left out as if they
  weren't there.

Showing it
- USUAL-GRIND-5: The grinder's page shows a line under **Usual adjustment** for each method that
  has one: "You usually move about 3 clicks for filter". A Plain number grinder leaves out the
  unit: "You usually move about 0.5 for espresso".
- USUAL-GRIND-6: With fewer than 5 changes for a method, nothing is shown for it. There is no new
  box to fill in.
- USUAL-GRIND-7: Each person sees the figure from their own brews.
- USUAL-GRIND-8: If the figures can't be loaded, the lines are left out and the rest of the page
  works.

The AI
- USUAL-GRIND-9: For an analysis or a suggestion, the grinder's usual adjustment is the typed one.
  Without a typed one, it is the learned figure for the brew's method, from the brews of the
  person it is for.
- USUAL-GRIND-10: A typed Usual adjustment always wins, for every method. The learned lines still
  show on the page.
- USUAL-GRIND-11: Both are under the "Grinder details" switch in Settings → AI. With it off,
  neither is sent.

## Interfaces

- **`GET …/grinders/:grinderId/usual-moves`** (any member): `{ "usualMoves": [ { "method":
  "filter", "move": 3, "changes": 8 } ] }` for the caller's own brews. Only methods with at least
  5 changes are listed. `404` when the grinder isn't in this workspace.
- **AI input** (`docs/api/llm-contract.md` §9, §9b): no new field. The learned figure goes in the
  grinder's `usualAdjustment`, so its prompt section and its place under `grinderDetails` stay.
- **Shared code:** the calculation is one function in `shared/src/`, used by the backend and the
  worker.
- Nothing is stored. No migration or backup change.

## Examples

- Filter on a K6, same coffee and recipe, two bags, brewed at 162, 158, 158, 161: two changes, of 4 and 3
  clicks.
- Five changes of 2, 3, 3, 4 and 10 clicks: the usual move is 3. The one big jump doesn't matter.
- Typed 2, learned 3 for filter: the AI gets 2, and the page shows both.

## Extensibility

- The learned figure could later set the size of the −/+ buttons.

## Security & safety

- The route reads only the caller's own brews and takes no user id.
- The worker uses the brews of the person the analysis or suggestion is for, not everyone's.

## Non-goals

- A typed adjustment for each method.
- Learning which direction someone moves, or how much for a given taste.
- Using the learned figure for the steps of an experiment, which keep using the typed one, else
  one step.
- Sending it with AI chats and recaps.

## Open questions

None.

Settled 2026-12-29: the same bean covers every bag of that coffee (USUAL-GRIND-1).

Decided while drafting; say so if one is wrong:

- It is learned from the person's own brews, since the line says "You usually move"
  (USUAL-GRIND-7).
- All of a person's brews count, however old.

## Tasks

- [x] The shared function, with tests for the examples above and for brews that are left out.
- [x] The route and the lines on the grinder's page (USUAL-GRIND-5 to 8).
- [x] The AI's input (USUAL-GRIND-9 to 11), with tests that a typed value wins and that the switch
  drops both.
- [x] In the PR that changes each part: `docs/api/grinders.md` §3b, `docs/api/llm-contract.md` §9,
  `docs/features.md`, and `docs/testing-checklist.md` when it goes to `testing`.
