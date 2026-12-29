# F-SCALE-START: Scale status and start trigger

Status: Approved
Milestone: none

Backlog: none (moving on by weight is B-106, reconnecting after a restart is
B-088, the timer's height on a phone is B-109).

Changes F-BT-SCALE once built: BT-SCALE-4, 10 and 11 in part, and BT-SCALE-31
to 33 as a whole.

## Context

Daily use of the Bluetooth scale showed three problems:

- The scale bar shows a red warning whenever the scale is switched off, even
  when nobody is brewing.
- Tare quietly arms the clock when "Start on first pour" is on, so a tare can
  lead to a start nobody asked for.
- On the OXO Rapid Brewer the user often lifts the brewer off the vessel, pours
  the first half slowly at an angle, then sets it down and finishes the pour.
  The clock can't start from that lift.

This feature makes the status calmer, gives waiting for the pour its own
button, and lets each brewer and recipe choose what starts the clock. It also
stops Start from skipping prep steps by accident.

Terms (`docs/glossary.md`): **start trigger**, **scale bar**. **Waiting** means
the app has tared the scale and will start the clock by itself. **Lifted** means
the brewer is off the scale.

## Behavior

Status while the scale is off
- SCALE-START-1: When the connection drops, the scale bar says "Reconnecting…"
  for the first 8 seconds, then a grey "Waiting for scale…" until the scale is
  back. Neither is red or announced as an alert. **Connect** stays available the
  whole time. When the app tries again doesn't change (BT-SCALE-10).
- SCALE-START-2: The advice to check that the scale and Bluetooth are on is
  grey. It shows only while the bar says "Waiting for scale…" and the brew clock
  is running.
- SCALE-START-3: The messages for a failed Connect tap (BT-SCALE-9) and a failed
  tare (BT-SCALE-16) stay as they are.

Brewing with the scale off
- SCALE-START-4: If the scale isn't connected when the clock starts, the timer
  looks as it does without a scale: no "– / 150 g", and after Finish & Save no
  greyed-out **Use weight** buttons. This includes a scale the app is still
  trying to reconnect to.
- SCALE-START-5: If the scale comes back during that brew, its weight shows from
  then on.
- SCALE-START-6: If the scale was connected when the clock started and drops out
  later, the timer keeps the weight's place with "–", as today (BT-SCALE-11).

Choosing the start trigger
- SCALE-START-7: A brewer and a recipe each have a **Start trigger**:

  | Choice | The clock starts when | Stored as |
  | --- | --- | --- |
  | Use default | the next level decides | `null` |
  | Start button | Start is tapped | `button` |
  | Weight rises | the weight goes above 2 g (a pour) | `pour` |
  | Weight drops | the weight goes below −20 g (the brewer is lifted) | `lift` |
  | Either | whichever of the two comes first | `either` |

- SCALE-START-8: The recipe's choice wins, then its brewer's, then this device's
  setting, the same order as `finishOffsetSec`. Example: the recipe says "Use
  default" and the brewer says "Weight drops", so a lift starts the clock
  whatever the device's setting is.
- SCALE-START-9: Settings → Brew setup → Bluetooth scale keeps its **Start on
  first pour** switch, saved per device and off by default. On means "Weight
  rises" and off means "Start button". Its text says that it is the default for
  brewers and recipes that don't choose their own, and that it doesn't turn
  their choices on or off.
- SCALE-START-10: Only filter brews use a trigger. Every other brew type starts
  with the Start button. The two forms show the field for filter brewers only,
  and the recipe form hides it for long cold brews, which have no timer.

The main button
- SCALE-START-11: When the brew's trigger isn't "Start button", a scale is
  connected, and no prep steps are left (SCALE-START-19), the button says what the
  app will wait for:

  | Trigger | Button | Line under the clock while waiting |
  | --- | --- | --- |
  | Weight rises | **Tare & wait for first pour** | "Waiting for the first pour: it starts the clock." |
  | Weight drops | **Tare & wait for lift** | "Waiting for the lift: it starts the clock." |
  | Either | **Tare & wait to start** | "Waiting for a pour or a lift: it starts the clock." |

  In every other case it is today's **Start brew** or **Start shot**, with the
  start delay.
- SCALE-START-12: Tapping it tares the scale. Once the weight is within 0.5 g of
  zero, the app is waiting: the line under the clock says so, the screen stays
  awake, and the button reads **Start now**.
- SCALE-START-13: While waiting, the clock starts by itself at the first reading
  that meets the trigger. It skips the start delay, with no beep or vibration.
- SCALE-START-14: **Start now** starts the clock at once, also without the delay.
- SCALE-START-15: Tare only tares. The scale bar's **Tare** stays on the timer
  page and never leads to an automatic start. Tapping it while waiting zeroes the
  scale and ends the waiting, so the button is back to SCALE-START-11.
- SCALE-START-16: If the tare fails (not at zero after 2 seconds, BT-SCALE-16),
  the existing message shows and the button becomes a plain **Start brew**. It
  stays that way on this timer page until a later Tare in the bar works.
- SCALE-START-17: If the connection drops while taring or waiting, the waiting
  ends and the button is **Start brew**. When the scale is back, the button is
  as in SCALE-START-11 again; it never goes back to waiting by itself.
- SCALE-START-18: Waiting has no time limit, because the person decides when to
  pour. Start now, Tare, Cancel brew and leaving the page end it.

Prep steps
- SCALE-START-19: On every brew type, the clock can't start while prep steps are
  left. The main button is greyed out and counts them: "Prep 2/5 done".
- SCALE-START-20: **Skip all** sits beside it on the same row. It marks the
  remaining prep steps as skipped, stops a prep countdown that is running, and
  brings back the main button. Nothing about prep steps is saved, as today.
- SCALE-START-21: Without prep steps, neither the count nor Skip all shows.

Lifting the brewer
- SCALE-START-22: In a brew with the trigger "Weight drops" or "Either", the
  brewer counts as lifted from when the weight falls more than 20 g below the
  last steady weight, until it is back within 20 g of that weight or above it.
  This holds from the start of the clock to Finish & Save, so later lifts count.
- SCALE-START-23: While lifted, the timer shows "Lifted" in place of the weight
  and g/s. Once the brewer is set down, the real weight shows, with what was
  poured in the air.
- SCALE-START-24: There is no step type for lifting. A pour step's existing
  "Before" note can say "Lift the brewer" or "Set it down".
- SCALE-START-25: The weight filled in at Finish & Save (BT-SCALE-24, 25) works
  as before. A lift doesn't restart the highest steady weight.

## Interfaces

- **Database:** a nullable `start_trigger` varchar(20) on `brewers` and on
  `recipes` (one migration), with the values in SCALE-START-7. Existing rows are
  `null`, so nothing starts differently until someone chooses. Update
  `docs/schema.md`.
- **API:** `startTrigger` (optional, nullable) on `POST` and `PATCH` of both, and
  in both responses. Any other value is a `400`. It is accepted for every brewer
  kind, because a brewer can change kind; only filter brews use it. Update
  `docs/api/brewers.md` §3 and `docs/api/recipes.md` §5.
- **Fields:** `recipe.startTrigger` in `frontend/src/lib/fields.ts` with a
  `show()` in the recipe form (rule 6). Brewer fields aren't in that list.
- **Backups:** the columns go in workspace backups and list exports. They are
  new and optional, so the backup version stays the same. Duplicates and
  variants of a recipe copy the field.
- **AI:** not sent, like the finish offset, so it isn't in `RecipeCopy`.
- **Device setting:** the storage key stays `barista.btScaleFirstPour`.
- **Frontend:** the choice between recipe, brewer and device belongs in a small
  function beside `finishOffsetFor`. Pour and lift detection go in
  `lib/btScale/steady.ts`. `stores/scale.ts` no longer arms from `tare()`.

## Examples

- Recipe "Use default", brewer "Use default", device switch on, scale connected:
  the button reads "Tare & wait for first pour". Tap it, the scale reads 0.0 g,
  the button reads "Start now". The weight reaches 2.1 g: the clock starts.
- OXO recipe with "Either": the button reads "Tare & wait to start". After the
  tare the brewer is lifted and the scale
  reads −412 g: the clock starts and the timer shows "Lifted". 125 g is poured in
  the air and the brewer is set down: the timer shows 125 g.
- Five prep steps, two done: the button is greyed out with "Prep 2/5 done". Skip all, with the
  trigger "Weight rises": the button is "Tare & wait for first pour".
- The scale is switched off before Start: "Reconnecting…" for 8 seconds, then
  "Waiting for scale…". The button is "Start brew", and the timer shows no weight.
- The scale is in its automatic mode: the tare message shows, and the button is
  "Start brew".

## Extensibility

- Moving to the next step by weight, or when the brewer is set down (B-106), can
  use the same pour and lift detection.
- Another trigger is one more value in the column, with no migration.

## Security & safety

- `startTrigger` is checked against the fixed list on the server. Only owners and
  baristas can change it, as with the forms' other fields.
- The scale never blocks a brew: there is always a button that starts the clock
  by hand once prep is done or skipped.
- A start by weight needs a tap on the main button first, so moving things on
  the scale never starts a clock by surprise.

## Non-goals

- Moving to the next step by weight, or when the brewer is set down (B-106).
- Reconnecting without a tap after the app restarts (B-088).
- A step type for lifting.

## Open questions

None.

Settled 2026-12-28: the button's label changes with the trigger (SCALE-START-11).

Decided while drafting; say so if one is wrong:

- "Lifted" shows only in brews whose trigger includes a lift (SCALE-START-22). In
  other brews a lifted brewer shows a negative weight, as today.
- After a failed tare, a later Tare in the bar that works brings the waiting
  button back (SCALE-START-16).

To tune on the real scale, not blocking: the 20 g lift threshold.

## Tasks

`BrewView.vue`, `BrewTimer.vue`, `RecipeFormView.vue`, `shared/src/schema.ts`,
`frontend/src/api/types.ts` and `backend/src/routes/recipes.ts` are at their limit
in `.loc-baseline.json`, so move code out of them in the PR that adds to them.

- [ ] Status and brewing with the scale off, with store and `ScaleBar` tests
  (SCALE-START-1 to 6).
- [ ] Prep steps block Start, and Skip all (SCALE-START-19 to 21).
- [ ] The `startTrigger` column, API, both forms and the Settings text
  (SCALE-START-7 to 10).
- [ ] The main button, waiting and lifting, with unit tests for pour and lift
  detection (SCALE-START-11 to 18, 22 to 25).
- [ ] In the PR that changes each part: `docs/timer_architecture.md` §3 and §4,
  `docs/glossary.md` (Start trigger is no longer planned), and the changed
  behaviors in F-BT-SCALE.
- [ ] Add to `docs/testing-checklist.md` when it goes to `testing`: the 20 g lift
  threshold with the OXO.
