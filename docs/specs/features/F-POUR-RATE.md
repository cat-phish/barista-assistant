# F-POUR-RATE: Pour rate and the live readout

Status: Implemented
Milestone: none

Backlog: none (moving on by weight is B-106, the timer's height on a phone is
B-109).

Uses "Lifted" from F-SCALE-START. Changes F-BT-SCALE: BT-SCALE-4 (the
colour setting's name), 21 and 22.

## Context

A pour step can have a target rate in g/s, but it has to be typed, so most steps
have none. The live weight and flow are small and change in tenths, so while
pouring it is easier to look at the scale than at the app.

This feature works the target rate out from the step, colours the live rate
against it, and makes the live numbers big enough to follow while pouring.

Terms (`docs/glossary.md`): **pour rate**. It is not an espresso step's flow. A
**worked-out rate** is the step's added grams divided by its time.

## Behavior

The target rate
- POUR-RATE-1: On a bloom or pour step, an empty **Pour rate** box means the rate
  is worked out: the grams the step adds, divided by its time. The recipe form
  shows it in grey in the box: "≈ 3.3" for +100 g in 0:30. There is no checkbox.
- POUR-RATE-2: A typed rate wins over the worked-out one when it is the same or
  faster, for example for pulse pours with pauses. The worked-out rate is the
  slowest that gets the water in on time, so a slower typed rate can't work. The
  form then says "Too slow: +100 g in 0:30 needs at least 3.3 g/s" under the box.
  It is a warning, and the recipe still saves. The two are compared rounded to 0.1.
- POUR-RATE-3: A worked-out rate of 2 g/s or slower, rounded to 0.1, sets no
  target. A line under the box says "Looks like this time includes waiting". A
  slow pour on purpose gets a typed rate.
- POUR-RATE-4: A step without a time, with a time of 0:00, or that adds no water
  has no worked-out rate and no line. A step that waits for a tap uses its guide
  time.
- POUR-RATE-5: On a brew, the worked-out rate uses that brew's grams and times, so
  it follows the batch size. A typed one doesn't change, unless the brew needs a
  faster one to finish in time: the target is then the worked-out rate. Whether
  the time includes waiting (POUR-RATE-3) is decided from the recipe's own
  numbers, so a half batch doesn't lose its target and a double batch doesn't give
  a bloom one.
- POUR-RATE-6: The bloom step type is called **Bloom pour** wherever its name
  shows. The stored value stays `bloom`. Under its time the form says "Just the
  pour. Add a Wait step for the rest of the bloom." Other types keep their names.

The live rate's colour
- POUR-RATE-7: While a filter brew runs with a scale connected, the live rate is
  the average of the scale's flow over the last second, never below 0.
- POUR-RATE-8: On a step with a target rate, the live rate is coloured by how far
  it is from the target, too fast or too slow alike:

  | Difference | Colour |
  | --- | --- |
  | up to 20% | green |
  | over 20%, up to 40% | yellow |
  | over 40% | red |

  It is worked out from the unrounded rates.
- POUR-RATE-9: The rate has no colour when nothing is being poured (below 0.5 g/s),
  once the step's weight is reached, while the brewer is lifted (SCALE-START-22),
  and on steps without a target rate. A pulse pour therefore has none in its
  pauses.
- POUR-RATE-10: One setting covers both colours. "Colour the weight near the
  target" is renamed **Colour the weight and pour rate**, and keeps its saved
  value. The weight's colours stay: yellow near the target, red over it
  (BT-SCALE-22), worked out from the weight as shown.
  (Amended 2026-12-29: worked out in whole grams for all but espresso, although the
  weight shows tenths, so 150.1 of 150 g isn't red.)
- POUR-RATE-11: The numbers always show, so colour is never the only signal.

Precision
- POUR-RATE-12: While brewing, the timer shows whole grams, and rates in steps of
  0.5 g/s, the target rate too: "142 / 150 g · 4.5 / 3.5 g/s". Espresso keeps
  tenths for both. There is no setting for it. The scale bar and the prep cards
  keep tenths.
  (Amended 2026-12-29: the live weight shows tenths in every brew again,
  "142.3 / 150 g". Targets stay in whole grams and rates in steps of 0.5 g/s.)
- POUR-RATE-13: Rounding is for the screen only. The weight filled in at Finish &
  Save isn't affected.

The bigger readout
- POUR-RATE-14: On a filter step with a pour-to weight, while a scale is
  connected, the live numbers are the biggest text on the card and the instruction
  is a line under them:

  ```
  Step 3 of 6 · Second pour
  142 / 150 g                0:12
  4.5 / 3.5 g/s              left
  Pour to 150 g (+100) at 89 °C
  ```

  Without a target rate the second line is "4.5 g/s".
  (Amended 2026-12-29: the first line is "142.3 / 150 g", and a step's note before
  goes under the numbers, above the instruction, POUR-RATE-21.)
- POUR-RATE-15: The numbers are larger still on a tablet, including the user's
  Galaxy Tab A held upright.
- POUR-RATE-16: While lifted, "Lifted" takes the place of both numbers. While the
  scale is reconnecting during a brew, the weight shows as "–" and the rate goes.
  The card's height stays the same in both cases.
- POUR-RATE-17: Steps without a pour, espresso, and brews without a scale keep
  today's layout.
  (Amended 2026-12-29: of the steps without a pour, only those before the first
  pour, POUR-RATE-20.)
- POUR-RATE-18: Without a scale, a typed rate shows as today ("~3 g/s"), raised
  if the batch needs it (POUR-RATE-5), and a
  worked-out one doesn't show, so no step gets an extra line. With the bigger
  readout, a typed rate shows only there, and its own row keeps just the pour
  style.
- POUR-RATE-19: At 390×844, no pour step's page is taller than before this
  feature, with or without a scale.
  (Amended 2026-12-28: "Bloom pour" is longer than "Bloom" and wrapped the
  Previous line for a bloom of 100 g or more. So on the Previous and Up next lines
  the first pour leaves out its "(+100)", which equals its pour-to.)
- POUR-RATE-20: Once a filter brew with a scale has had a pour, every later step
  without a pour-to weight, and "All steps done", keep the bigger readout with the
  latest pour's target: "148.9 / 150 g". The next pour brings its own. You can then
  finish a pour that runs a second or two late. The rate has no target and no
  colour on these steps. (Added 2026-12-29.)
- POUR-RATE-21: The weight stays in the same place from step to step. On a filter
  brew with a scale, the Previous card is always one line and cuts longer text off
  with "…". (Added 2026-12-29.)

## Interfaces

No API, database, backup or AI change. The worked-out rate isn't stored and isn't
sent to the AI, which already gets each step's grams and time. The setting's
storage key stays `barista.btScaleColour`.

Under `frontend/src/`:

- `lib/steps.ts` is at its size limit, so the worked-out rate, its 2 g/s limit and
  the colour go in a small file of their own, as plain functions.
- `lib/btScale/steady.ts` or a file beside it: the one-second average, counting
  every accepted packet.
- `TimerWeight.vue`: the numbers in both sizes.
- `BrewTimer.vue`: the card's layout. It needs to know, per step, whether the
  recipe's own numbers give a target (POUR-RATE-5), since it only gets the brew's
  scaled steps.

## Examples

- +100 g in 0:30 → "≈ 3.3" in the form. On the timer the target shows as 3.5 g/s.
- Bloom +45 g in 0:40 → 1.1 g/s: no target, "Looks like this time includes
  waiting". Split into 0:12 of pouring and a Wait step: "≈ 3.8".
- Target 3.3 g/s: 2.7 to 3.9 is green, 2.0 to 4.6 is yellow, slower or faster is
  red. A live 3.9 shows as 4.0.
- Pulse pour of +100 g in 0:30 with 5 g/s typed: the target is 5. In a double
  batch, +200 g in the same 0:30 needs 6.7 g/s, so the target is 6.7.
- Half batch of +100 g in 0:30 with fixed times: the target is 1.7 g/s and still
  applies.
- Paused in a pulse pour: 0 g/s without a colour. At 150 of 150 g: no colour on
  the rate.

## Extensibility

- If whole grams or 0.5 g/s steps turn out wrong for filter, the precision can
  become a setting. The user wants to try it first.

## Security & safety

- Nothing new is stored or sent.
- A missing or odd reading never blocks the brew: the timer, its buttons and the
  instruction don't depend on the scale.

## Non-goals

- Colouring espresso flow steps.
- A target rate that adapts to the time left in the step.
- Moving on by weight (B-106).
- A setting for the precision.

## Open questions

None.

Decided while drafting; say so if one is wrong:

- Whether a time includes waiting is judged on the recipe's own numbers, not the
  scaled ones (POUR-RATE-5).
- "Nothing is being poured" means below 0.5 g/s (POUR-RATE-9).
- Stovetop and other brews show the same whole grams as filter, but no colour on
  the rate.
- With **Pour style and rate** hidden in Settings → Fields, the timer still uses
  the worked-out rate. The colour setting turns the colours off.

To judge by eye, not blocking: the sizes, the 20% and 40% limits, and the
precision.

## Tasks

- [x] The worked-out rate in the recipe form, and Bloom pour (POUR-RATE-1 to 6),
  with unit tests on the starter recipes: every step at 2.0 g/s or slower gets no
  target, every one at 3.1 or faster does.
- [x] The live rate, its colour, the setting's name and the precision (POUR-RATE-7
  to 13).
- [x] The bigger readout, after F-SCALE-START's "Lifted" (POUR-RATE-14 to 19).
  Measure the page at 390×844 before and after, and look up the tablet's width in
  CSS pixels before choosing the size step.
- [x] In the PR that changes each part: `docs/timer_architecture.md` §3 and §4,
  `docs/api/recipes.md` §5 (Pour rate), `docs/glossary.md`, and the changed
  behaviors in F-BT-SCALE.
- [x] Add to `docs/testing-checklist.md` when it goes to `testing`:
  - Live numbers: are whole grams and 0.5 g/s steps right for filter, or is a
    setting needed? (The user asked for this one by name.)
  - The bigger readout: how it looks and reads on the brewing tablet and on a
    phone.
  - Rate colours: do 20% and 40% feel right, and does the colour flicker?
