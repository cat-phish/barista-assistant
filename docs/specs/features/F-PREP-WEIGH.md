# F-PREP-WEIGH: Weighing in prep steps and average grinder retention

Status: Implemented
Milestone: none

Backlog: none. B-108 (Grounds out in Quick entry doesn't set the dose) is the
same rule and is fixed first or in the same cycle. B-109 is the timer's height
on a phone.

Depends on F-SCALE-WEIGH (the steady weight) and F-SCALE-START (Skip all).

## Context

Beans in and Grounds out are typed on brew setup, before the timer page. In
practice the beans are weighed and ground during the prep steps, on the timer
page. This feature lets a prep step record those two weights where the work
happens.

With more brews recording both weights, Insights can show how much coffee each
grinder keeps on average, and whether that depends on the grind setting.

The timer page's header also gets the water and the ratio, so the brew can be
checked at a glance before Start.

Terms (`docs/glossary.md`): **grinder retention** is beans in minus grounds
out. It is not **grounds retention**, the water the spent coffee holds.

## Behavior

Recipe form
- PREP-WEIGH-1: A prep step has a **Records** dropdown: Nothing, Beans in or
  Grounds out. Nothing is the default. It is an option on the `prep` step type,
  not a new type, and other step types don't have it.
- PREP-WEIGH-2: Beans in and Grounds out can each be used once per recipe. The
  form says "Only one step can record Beans in" (or Grounds out) on the second
  one and doesn't save.

Timer page
- PREP-WEIGH-3: The card of a prep step that records a weight has a box for it,
  and the live weight when a scale is connected. It is the same value as the box
  on brew setup, so what was entered there is already in it.
- PREP-WEIGH-4: Once the scale has read within 0.5 g of zero on this card, the
  box follows the latest steady weight above 0.5 g (the 0.1 g boxes of
  SCALE-WEIGH-1). The person tares their cup, adds the coffee, and the weight
  fills in. Lifting the cup off doesn't change the box.
- PREP-WEIGH-5: Typing in the box stops it following the scale. Clearing the box
  starts it again. Without a scale, the weight is typed.
- PREP-WEIGH-6: **Done** keeps the value and moves on. Until then nothing outside
  the card changes. An empty box is allowed, and clears the weight.
  (Added 2026-12-28: a countdown on this step beeps at 0 but doesn't move on, so
  there is time to weigh. Done does.)
- PREP-WEIGH-7: A value that isn't a valid weight, or Grounds out above Beans in,
  shows the log form's existing message, and Done doesn't move on. Skip all still
  works. (Added 2026-12-28: a Beans in card isn't compared with Grounds out from
  setup when a later step records Grounds out, because that weight is about to
  be replaced.)
- PREP-WEIGH-8: A Beans in card shows the planned dose to aim for: "14.8 / 15 g".
- PREP-WEIGH-9: A Grounds out card shows "Grinder retention 0.3 g (1.6%)" once
  both weights are there.
- PREP-WEIGH-10: Done on Grounds out sets the dose, as on brew setup: the water
  stays, the ratio changes and the pour targets don't move.
- PREP-WEIGH-11: Skip all (SCALE-START-20) leaves both weights as setup left
  them. The brew saves normally.
- PREP-WEIGH-12: If the connection drops, the card keeps its box and its value,
  and the weight can be typed. After it is back, the scale has to read zero again
  before the box follows it.
- PREP-WEIGH-13: With **Beans in / grounds out** hidden in Settings → Fields,
  these steps look like any other prep step: no box and no retention.
- PREP-WEIGH-14: A long cold brew has no timer page, so its steps only show in
  the checklist, without boxes. Its weights are entered on setup.

Timer header, before Start
- PREP-WEIGH-15: The header shows the recipe, then the bean on its own line, then
  the amounts:

  | Brew | Amounts line |
  | --- | --- |
  | Filter, stovetop, other | "15 g → 250 g · 1:16.7" |
  | Flash chilled | "15 g → 150 g + 100 g ice · 1:16.7" (the ratio counts the ice) |
  | Espresso | "18 g → 36 g · 1:2" |

  They are this brew's amounts, not the recipe's, and change when Grounds out
  sets the dose. An amount the brew doesn't have is left out, with its ratio.
- PREP-WEIGH-16: Before Start, the timer page is no taller at 390×844 than it was
  before this feature, for a step that records nothing. A long recipe or bean
  name stays on one line and is cut off with "…".

Insights
- PREP-WEIGH-17: Insights → Grinders has a **Grinder retention** card: a bar per
  grinder with its average in grams, and the number of brews in brackets. The
  table view adds the average percentage of the beans in.
- PREP-WEIGH-18: Only brews with a grinder and both weights count, and only when
  Grounds out isn't above Beans in. Each brew counts once, whatever its dose. The
  percentage is the average of the brews' percentages.
- PREP-WEIGH-19: A **Grind setting against retention** scatter has one series per
  grinder, for the three most used, like "Grind setting against rating". It needs
  a grind setting as well.
- PREP-WEIGH-20: Both cards are hidden with `brew.grinderWeights` hidden, and the
  scatter also with `brew.grind` hidden. With no brews that count, a card says
  so, like the others.
- PREP-WEIGH-21: Explore has **Grinder retention (g)** as a number, hidden with
  `brew.grinderWeights`.

## Interfaces

- **Database:** a nullable `records` varchar(20) on `recipe_steps` (migration):
  `beans_in`, `grounds_out`, or `null` for Nothing. Update `docs/schema.md`.
- **API:** `records` on each recipe step (`docs/api/recipes.md` §5). `400` for
  another value, on a step that isn't `prep`, or for the same value on two steps.
- **Fields:** `recipe.stepRecords` in `frontend/src/lib/fields.ts` (rule 6).
- **Backups:** part of workspace backups, list exports, duplicates and variants.
  New and optional, so the backup version stays the same.
- **AI:** not sent. A brew already sends its beans in, grounds out and retention.
  `RecipeCopy` is only read for the AI, so it leaves `records` out too.
- **Stats:** each brew row gets `beanWeightInGrams` and `groundWeightOutGrams`,
  both nullable (`shared/src/statsRows.ts`, `docs/api/stats.md` §11).
- **Frontend:** `lib/grinderRetention.ts` already works out grams, percent and
  the text; the card and both charts use it. The dose is set through the brew
  page's existing `setupGroundOut` (`setGroundOut` in `lib/brewDraft.ts`).
- **Recaps:** no recap figure changes, so rule 15 doesn't apply.

Brew logs don't change: they already store both weights.

## Examples

- Planned dose 15 g. Prep 1 records Beans in, Prep 2 records Grounds out. The cup
  is tared, beans go in and settle: "14.8 / 15 g", box 14.8, Done. After grinding,
  the grounds settle at 14.5 g: "Grinder retention 0.3 g (2%)". Done sets the dose
  to 14.5, and the header says "14.5 g → 250 g · 1:17.2".
- Setup already had Beans in 15.0: the card opens with 15 in the box. The scale
  reads 312 g with a cup on it: the box stays at 15, because the scale hasn't
  read zero yet.
- Three brews on one grinder keep 0.2, 0.3 and 0.4 g: the card shows 0.3 g (3). A
  fourth brew with only Beans in doesn't count.
- A recipe with two prep steps that record Beans in: `400`.

## Extensibility

- A prep step could record another weight later, as one more value of `records`.

## Security & safety

- `records` is checked against the fixed list on the server.
- The two new stats fields belong to brews the caller can already see
  (`docs/api/stats.md`), so nobody sees more than before.
- Weights from the scale only fill a box. Nothing is saved until Save brew.

## Non-goals

- Changing the pours to fit the ground weight. The user adjusts the recipe later
  from what Insights shows.
- A new step type for weighing.
- Boxes in the long cold brew checklist.

## Open questions

None.

Settled 2026-12-28: the AI doesn't get a step's `records`.

Decided while drafting; say so if one is wrong:

- With Beans in / grounds out hidden, the step stays as a plain prep step
  (PREP-WEIGH-13).
- Skip all is the way past a value that isn't valid (PREP-WEIGH-7).
- The average is per brew, not weighted by dose (PREP-WEIGH-18).

## Tasks

`BrewView.vue`, `BrewTimer.vue`, `RecipeFormView.vue`, `lib/steps.ts` and
`backend/src/routes/recipes.ts` are at their limit in `.loc-baseline.json`, so
move code out of them in the PR that adds to them.

- [x] Fix B-108 first, on its own.
- [x] `records`: migration, API, recipe form and backups, with tests
  (PREP-WEIGH-1, 2).
- [x] The prep card's box and live weight (PREP-WEIGH-3 to 14), after F-SCALE-WEIGH
  and F-SCALE-START's prep changes.
- [x] The timer header, measured at 390×844 before and after (PREP-WEIGH-15, 16).
- [x] Stats rows, both charts and Explore (PREP-WEIGH-17 to 21).
- [x] In the PR that changes each part: `docs/timer_architecture.md` §3,
  `docs/features.md`, and `docs/testing-checklist.md` when it goes to `testing`.
