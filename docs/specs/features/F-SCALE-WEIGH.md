# F-SCALE-WEIGH: Guided yield weighing

Status: Approved
Milestone: none

Backlog: none (more scale brands are B-105).

Changes F-BT-SCALE once built: BT-SCALE-19 (Use weight), BT-SCALE-24 and 25
(the weight filled in at Finish & Save).

## Context

Weighing a filter brew's yield takes several steps: clear the scale, tare, put
the vessel back, wait, tap Use weight. It is easy to miss one. The user's Bookoo
also picks up movement through the floor, so the weight at the moment of a tap
can be off, and a filter yield doesn't need 0.1 g.

This feature adds a **Weigh** button that walks through those steps. It also
makes every weight the scale fills in wait for a steady reading, rounded to what
the field needs. F-PREP-WEIGH uses the same steady reading.

Terms (`docs/glossary.md`): **Weigh**, **Use weight**. **Vessel** is the carafe
or mug a yield is weighed in (`docs/api/vessels.md` §3g). **Directly** is the
choice under Weighed for no vessel.

## Behavior

Steady weight
- SCALE-WEIGH-1: Every weight the app fills in from the scale is a **steady**
  one: the readings over the last 1 second differ by no more than the tolerance
  of the box. The value is the middle reading (the median) of that second, then
  rounded.

  | Box | Rounded to | Tolerance |
  | --- | --- | --- |
  | Water, and the yield of any brew that isn't an espresso | 1 g | 0.5 g |
  | Beans in, Grounds out, Dose, espresso shot weight, On the scale (Do inventory and Weigh…) | 0.1 g | 0.3 g |

- SCALE-WEIGH-2: The second starts again after a tare or a lost connection. Old
  readings never count towards it.
- SCALE-WEIGH-3: With a vessel chosen, a filter yield is rounded after the
  vessel is subtracted, so the yield is a whole number even if the vessel's
  weight isn't. Example: 544.3 g on the scale and a 312.4 g vessel give a yield
  of 232 g, and the Total weight box says 544.4.
- SCALE-WEIGH-4: Tapping **Use weight** fills the box at once if the weight is
  already steady. Otherwise the button says "Waiting for a steady weight…" and
  the box fills as soon as it is. After 5 seconds without one, it says "The
  weight isn't steady. Try again, or type it." and the box keeps its value.
- SCALE-WEIGH-5: Use weight stays on all the boxes it has today (BT-SCALE-17),
  also beside Weigh. Typing in the box while it waits cancels the wait.
- SCALE-WEIGH-6: The highest steady weight filled in at Finish & Save uses the
  same rule: Water to 1 g with the 0.5 g tolerance, an espresso's shot weight to
  0.1 g with the 0.3 g tolerance. When it applies doesn't change (BT-SCALE-27).

The Weigh button
- SCALE-WEIGH-7: **Weigh** shows beside the yield of a filter brew, in Quick
  entry and in the log form after a brew, while a scale is connected. It doesn't
  show for espresso, or when editing a journal entry.
- SCALE-WEIGH-8: Tapping it opens the steps under the yield box, one prompt at a
  time, with **Cancel**. The prompts are read out by screen readers. The box
  keeps its value until a new steady weight arrives.
- SCALE-WEIGH-9: The first prompt is always "Take everything off the scale". It
  moves on when the weight has fallen by more than 20 g and is steady, or when
  **It's empty** is tapped. That button is there because the app can't tell an
  already cleared scale from the weight alone.

With a vessel chosen
- SCALE-WEIGH-10: After the first prompt, the app tares. The next prompt is "Put
  the <vessel> back with the coffee in it", for example "Put the Range server
  back with the coffee in it".
- SCALE-WEIGH-11: The first steady weight above the vessel's own weight fills in
  the total, and the yield shows as "Yield 232 g". The prompts end there.

Weighed Directly
- SCALE-WEIGH-12: After the first prompt, the next one is "Put an empty vessel
  on". Once a steady weight above 2 g is on the scale, the app tares and says
  "Pour the coffee in".
- SCALE-WEIGH-13: The box then follows the latest steady weight above 0.5 g until
  the person moves on. A pause while pouring looks steady, so the first steady
  weight isn't taken as the final one.

Ending
- SCALE-WEIGH-14: Once a weight has been filled in, **Weigh again** starts over
  from the first prompt. In Quick entry the dialog's **Next** (or **Save brew**
  on the last step) moves on. The log form has no Next, so it shows **Done**.
- SCALE-WEIGH-15: Cancel, Done, Next, Back, Full form, saving, typing in the box
  and changing the vessel all end the steps. What has been filled in stays.

When something goes wrong
- SCALE-WEIGH-16: If a tare fails (BT-SCALE-16), the existing message shows, the
  steps end and the box keeps its value. Weigh starts over.
- SCALE-WEIGH-17: If the connection drops, the scale bar says so, the steps end
  and the box keeps its value. The steps don't carry on by themselves when the
  scale is back, because it may have been switched off and lost its zero.
- SCALE-WEIGH-18: If something is on the scale but no reading is steady within
  10 seconds, a line says "The weight isn't settling. Keep the scale still, or
  type the weight." The app keeps waiting. The prompts have no other time limit,
  because they wait for a person.
- SCALE-WEIGH-19: Typing a weight always works, whatever the scale does.

## Interfaces

No API, database, backup or AI change. Weights are saved in the same fields as
today.

Under `frontend/src/`:

- `lib/btScale/steady.ts`: one steady-weight function that takes the tolerance
  and returns the median, or nothing. `steadyPeak` uses it too, in place of its
  own fixed 0.3 g and lowest reading.
- `stores/scale.ts`: offers the current steady weight for a tolerance, counting
  every accepted packet.
- `UseWeightButton.vue`: takes the box's rounding (1 g or 0.1 g) and waits.
- A new component for the Weigh steps, used by `QuickEntryDialog.vue` and
  `BrewFields.vue`. Which prompt comes next is a plain function over readings, so
  it can be tested without a scale.

## Examples

- Range server, 312.4 g saved weight. Weigh → "Take everything off the scale".
  The weight falls from 544 to 0 g and settles, the app tares → "Put the Range
  server back with the coffee in it". It settles at 544.3 g → Total weight 544.4,
  "Yield 232 g".
- The scale is already clear: tap It's empty, and the app tares and moves on.
- Directly. A mug goes on and the app tares. The person pours 120 g, pauses, and
  pours on to 231.7 g: the box says 120, then 232. Next.
- Readings of 14.9, 15.0, 15.0, 15.1 over a second: Use weight on Beans in fills
  in 15. Readings from 14.8 to 15.2 (0.4 g apart) are not steady for that box,
  but would be for Water.
- The yield box says 220 and the scale drops out before the last prompt: the box
  still says 220.

## Extensibility

- F-PREP-WEIGH uses the steady weight for its boxes.
- Another field that takes a weight picks its rounding from SCALE-WEIGH-1.

## Security & safety

- Nothing new is sent to the server or logged.
- The only command sent is the existing tare.
- A scale fault never blocks saving: every message leaves the box editable and
  its value as it was.

## Non-goals

- Recognising a vessel by its weight.
- A guided flow for espresso, whose shot weight is filled in at Finish & Save.
- A tolerance that grows with the weight. The user turned this down: a 232 g
  yield wobbles by only 0.1 to 0.3 g.

## Open questions

None.

Decided while drafting; say so if one is wrong:

- Do inventory and Weigh… keep 0.1 g and get the 0.3 g tolerance (SCALE-WEIGH-1).
- Water and yield of stovetop and other brews are rounded like filter's. Weigh
  itself is for filter brews only.
- Use weight gives up after 5 seconds (SCALE-WEIGH-4).
- The log form ends the steps with **Done** (SCALE-WEIGH-14).

To tune on the real scale, not blocking: the 0.5 g tolerance.

## Tasks

- [ ] Steady weight with a tolerance and the median, Use weight and Finish &
  Save, with unit tests (SCALE-WEIGH-1 to 6).
- [ ] The Weigh steps in Quick entry and the log form, with tests for both
  paths and each failure (SCALE-WEIGH-7 to 19).
- [ ] In the PR that changes each part: `docs/timer_architecture.md` §4,
  `docs/glossary.md` (Weigh, Use weight, From scale), and the changed behaviors
  in F-BT-SCALE.
- [ ] Add to `docs/testing-checklist.md` when it goes to `testing`: the 0.5 g and
  0.3 g steadiness, with the floor movement the Bookoo picks up.
