# F-STEP-TEMPS: Step temperatures that follow the target

Status: Implemented
Milestone: none

Backlog: none.

Stands alone. It changes the most stored data of the five specs drafted on
2026-12-28, so it is the riskiest.

## Context

A recipe's steps can have their own **Pour temp** and **Set kettle to**. Whether
they move with the water temp is one checkbox for the whole recipe
(`stepTempsFollowBrew`), and a second one on brew setup. So a recipe can't have a
bloom that is always 6 degrees cooler and a last pour that is always 80 °C.
Changing the recipe's own target temp doesn't move the steps at all.

This feature lets each temperature say for itself whether it follows the target,
by how it is typed. It also takes Pour temp off steps that don't pour.

Terms (`docs/glossary.md`): **step temp offset**. The **target** is the recipe's
`targetTempC`. A step temp is **fixed** (86 °C) or **following** (6 degrees below
the target).

## Behavior

Typing a step temperature
- STEP-TEMPS-1: In **Pour temp** and **Set kettle to**, a number without a sign is
  a fixed temperature: `86` is always 86 °C. A number with a sign is an offset
  from the target: `-6` is 6 degrees below it, `+2` is 2 above. Both `-` and `−`
  work. `+0` and `-0` follow the target exactly. There is no checkbox.
- STEP-TEMPS-2: The box keeps showing the offset, as "−6", "+2" or "+0". Under it
  a line shows the result: "= 86 °C" with a target of 92 °C. Changing the target
  to 89 °C changes the line to "= 83 °C". A fixed temperature has no line.
- STEP-TEMPS-3: An offset needs a target temp. Without one, the step says "Enter
  the recipe's water temp first" and the recipe doesn't save. The same goes for
  clearing the target while steps follow it. A cold brew style has no water temp
  field, so there the step says "This style has no water temp: enter a temperature
  without + or −" (added 2026-12-29). If the target's field is hidden in
  Settings → Fields, it shows while a step has an offset.
- STEP-TEMPS-4: A resulting temperature stays within 0 to 100 °C, but the offset
  is kept as typed. Example: +5 with a target of 98 °C gives 100 °C; with the
  target back at 92 °C it gives 97 °C.
- STEP-TEMPS-5: For someone using °F, the offset is in °F degrees and is stored in
  °C. Reopening the recipe shows the same number they typed.
- STEP-TEMPS-6: The on-screen keyboard for both boxes has a minus sign, so they
  don't use `inputmode="decimal"`. The finish offset box already works this way.
- STEP-TEMPS-7: Anything else, such as `*0.93`, is refused with the existing
  message for a wrong temperature.

Brewing
- STEP-TEMPS-8: The timer and the long cold brew checklist always show real
  temperatures, never offsets.
- STEP-TEMPS-9: Following temperatures also move with the water temp set for one
  brew. Fixed ones don't. The recipe doesn't change. Example: target 92 °C, bloom
  −6, last pour 80. Brewed at 94 °C: bloom 88 °C, last pour 80 °C. This includes a
  prep step's kettle setting, which the old checkbox left alone (added 2026-12-29).
- STEP-TEMPS-10: The batch size never changes temperatures.
- STEP-TEMPS-11: The recipe form's "Step temps follow the brew's water temp" and
  brew setup's "Step temps follow" checkboxes are gone, with their entries in
  Settings → Fields. Setup keeps its hint "Step temps +2 °C", for recipes with
  following steps.

Existing recipes
- STEP-TEMPS-12: Nothing brews differently after the update. In a recipe with the
  checkbox on and a target temp, each step's pour temp and kettle setting becomes
  its difference from the target. Example: target 94, bloom 85 becomes −9; a step
  at 94 becomes +0. In every other recipe they stay fixed.
- STEP-TEMPS-13: The recipe form has a link, **Make step temps follow the
  target**, that turns the recipe's fixed pour temps and kettle settings into
  offsets. It shows only while there is a target temp and at least one fixed step
  temperature. Nothing is saved until Save recipe.

Pour temp only where water is poured
- STEP-TEMPS-14: Wait, swirl, stir, press and the espresso soak have no Pour temp.
  Bloom, pour, Other and the other espresso steps keep it. **Set kettle to** stays
  on every filter step, prep included.
- STEP-TEMPS-15: An existing pour temp on one of those steps moves to Set kettle
  to when that is empty, and is removed otherwise. On an espresso recipe, which
  has no kettle setting, it is removed. This happens before STEP-TEMPS-12, so a
  moved temperature follows if the recipe's temps did.
- STEP-TEMPS-16: Changing a step's type in the form to one without a Pour temp
  hides the box and leaves its value out on saving.

Backups
- STEP-TEMPS-17: Restoring or importing an older file does the same as
  STEP-TEMPS-12 and 15.

Past brews
- STEP-TEMPS-18: A brew keeps `stepTempShiftC`, the difference between its water
  temp and the recipe's target. For a new brew it applies to the following
  temperatures only, and is `null` when the recipe has none or the difference is
  0.
- STEP-TEMPS-19: A brew logged before this change reads as it did: its shift
  applies to every step temperature. The app can tell by its recipe copy, which
  still has `stepTempsFollowBrew`, or by having no copy at all.
- STEP-TEMPS-20: Repeating a brew uses the current recipe's fixed and following
  temperatures with the repeated water temp.

What the AI gets
- STEP-TEMPS-21: The AI gets real temperatures, never offsets: this brew's for an
  analysis, the recipe's at its target for a suggestion or a chat. A following one
  is marked, so the AI knows it moves with the water temp.
- STEP-TEMPS-22: The marks belong to the `temp` switch in Settings → AI, and are
  left out with it or with `recipeSteps`, like `stepTempsFollowBrew` today.
- STEP-TEMPS-23: The AI's recipe proposals give real temperatures. When a
  proposal opens in the form, a temperature whose matching step followed before
  keeps following: its offset is the proposed temperature minus the target after
  the proposal. Others are fixed. If the proposal removes the target temp, all of
  them are fixed.
- STEP-TEMPS-24: A proposal's pour temp on a step that doesn't pour is treated as
  in STEP-TEMPS-15, also in chats from before this change.

## Interfaces

- **Database:** two nullable `decimal(5,2)` columns on `recipe_steps`,
  `temp_offset_c` and `kettle_offset_c`. Two decimals, because 6 °F is 3.33 °C and
  has to come back as 6. `recipes.step_temps_follow_brew` is dropped. Update
  `docs/schema.md`.
- **Migration order:** add the columns, move pour temps (STEP-TEMPS-15), convert
  (STEP-TEMPS-12), drop the old column. A converted temperature's fixed column
  becomes `null`.
- **API** (`docs/api/recipes.md` §5): steps get `tempOffsetC` and `kettleOffsetC`,
  −100 to 100. `400` for:
  - an offset together with its fixed value (`targetTempC`, `kettleSetC`);
  - an offset when the recipe has no `targetTempC` after the request, also when a
    `PATCH` clears it;
  - `targetTempC` or `tempOffsetC` on a step type without a pour temp, and
    `kettleOffsetC` on an espresso recipe;
  - `stepTempsFollowBrew` in a `PATCH`, now an unknown field. So an app still open
    on the old version can't save over a recipe's offsets; it gets this error until
    it is reloaded. `POST` ignores unknown fields, so a recipe added from such an
    app has fixed temperatures.
- **Shared rule:** one function in `shared/src/brew.ts` turns steps and a water
  temp into real temperatures, rounded to 0.1 °C and kept within 0 to 100. It
  replaces `shiftStepTemps`, except for the old brews in STEP-TEMPS-19. The
  frontend's copy in `lib/scale.ts` follows the same tests.
- **Backups:** the backup version goes up twice: to 8 when pour temps move
  (STEP-TEMPS-15) and to 9 with the offsets, because a restore refuses a
  file with a column that no longer exists. A backup made between the two
  restores correctly. The upgrade steps go in
  `backend/src/backupUpgrades.ts`. `RecipeCopy` steps get the two offsets, and its
  `stepTempsFollowBrew` becomes optional, so old copies still pass the check. The
  starter file needs no edit: none of its steps has a temperature.
- **Settings → Fields:** `recipe.stepTempsFollowBrew` and `brew.stepTempsFollow`
  are removed, the second also from `REPEAT_FOR_FIELD`. A workspace that had one
  hidden keeps an unused key, which does nothing. The offsets use the existing
  `recipe.stepTemp` and `recipe.stepKettleSet`.
- **AI:** steps get `tempFollows` and `kettleFollows`, sent only when true. The
  `stepTemps` prompt text explains them in place of `stepTempsFollowBrew`. Update
  `docs/api/llm-contract.md` §9 and `worker/tests/aiDetails.test.ts` (rule 9), and
  `docs/api/chat.md` §12 for proposals.

## Examples

| Target | Typed | Shown on the timer | Brewed at 94 °C instead |
| --- | --- | --- | --- |
| 92 °C | `-6` | 86 °C | 88 °C |
| 92 °C | `86` | 86 °C | 86 °C |
| 92 °C | `+0` | 92 °C | 94 °C |
| 98 °C | `+5` | 100 °C | 99 °C |
| none | `-6` | the form asks for the water temp | |

- °F: target 198 °F (stored as 92.2 °C), `-6` is stored as −3.33 °C, the line says
  "= 192 °F", and the box still says −6 after a reload.
- Migration, checkbox on, target 94: bloom 85, wait with pour temp 90 and no
  kettle setting, pour 93 → bloom −9, wait Set kettle to −4, pour −1.
- Migration, checkbox off, swirl with pour temp 90 and kettle 92 → pour temp
  removed, kettle stays 92.
- A chat proposes a target of 90 °C and a bloom of 85 °C for a recipe whose bloom
  was −6: the form shows −5, "= 85 °C".

## Extensibility

- Another temperature on a step would get its own offset column and use the same
  function.

## Security & safety

- Offsets are checked on the server like every other number in a recipe.
- The migration rewrites stored recipes and drops a column, so it can't be undone
  by going back to an older version. Make a workspace backup before updating the
  server. The testing checklist entry says so.
- An imported file goes through the same checks after its upgrade, so an offset
  without a target or beside a fixed value is refused.

## Non-goals

- Formulas or multiplying. `* 0.93` gives a different temperature in °C than in
  °F.
- Offsets from another step's temperature.
- Choosing per brew whether steps follow.

## Open questions

None.

Decided while drafting; say so if one is wrong:

- An offset of 0 is written "+0", so "same as the target, and follows it" can be
  told apart from a fixed temperature (STEP-TEMPS-1).
- Setup keeps the "Step temps +2 °C" hint without its checkbox (STEP-TEMPS-11).
- A past brew that moved a recipe's temps with setup's checkbox, while the recipe's
  own was off, doesn't move them when repeated (STEP-TEMPS-20).

## Tasks

`RecipeFormView.vue`, `BrewView.vue`, `lib/steps.ts`, `shared/src/schema.ts`,
`backend/src/backup.ts`, `backend/src/routes/recipes.ts`, `worker/src/context.ts`,
`worker/src/prompt.ts` and `frontend/src/api/types.ts` are at their limit in
`.loc-baseline.json`, so move code out of them in the PR that adds to them.

- [x] Pour temp only on steps that pour: form, API, migration, older backups, and
  proposals (STEP-TEMPS-14 to 16, 24, and 17 in part).
- [x] The shared function, with tests for limits, °F and old brews (STEP-TEMPS-4,
  5, 18, 19).
- [x] Offsets as one change, because dropping the checkbox touches every part:
  migration, API, backups, recipe copies, form, brew page, timer and the worker's
  context (STEP-TEMPS-1 to 13, 17, 20 to 22). Test the migration on recipes with
  the checkbox on, off, and on without a target.
- [x] Proposals (STEP-TEMPS-23).
- [x] In the PR that changes each part: `docs/timer_architecture.md` §3,
  `docs/api/brew-logs.md` §6, `docs/api/backup.md` §2b, `docs/glossary.md`, and
  `docs/testing-checklist.md` when it goes to `testing`.
