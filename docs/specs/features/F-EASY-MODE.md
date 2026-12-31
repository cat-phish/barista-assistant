# F-EASY-MODE: Easy mode

Status: Implemented
Milestone: none

Backlog: B-115.

Also adds "who it's for" to normal mode's quick rating and Quick entry (EASY-MODE-49, 50).

Uses the Finish step of `docs/timer_architecture.md` §3 and the reminders in
`docs/api/notifications.md` §1b. Uses BT-SCALE-27 (when the scale's weight is
filled in at Finish).

## Context

Some people only want to follow a recipe. After a brew, the app shows them a long
log form, which gets in their way.

Easy mode is a personal setting. The Brew page shows only the main choices, Finish
saves the brew by itself, and a short page asks how it tasted. Recipes, AI
suggestions and scaling the batch keep working.

Terms (`docs/glossary.md`): **easy mode**, **quick taste**. Easy mode is not a role
or a permission, and it is not Quick entry, which asks for chosen fields one at a
time.

## Behavior

The setting
- EASY-MODE-1: Settings → Preferences has an **Easy mode** switch, off by default.
  It is saved with the person's preferences, so it follows them to every device and
  workspace.
- EASY-MODE-2: Nobody can set it for someone else. An owner sees no control for it
  on a member.
- EASY-MODE-3: With Easy mode on, a second setting shows under it: **Measure
  espresso by** weight (default) or volume.
- EASY-MODE-4: Turning Easy mode on or off never changes or deletes a brew, except
  for the conversion in EASY-MODE-37, which has to be ticked.
- EASY-MODE-5: A brew that is already running when the setting changes on another
  device finishes in the mode it started in.
- EASY-MODE-6: The app's navigation is the same in both modes. Bar setup and
  Insights stay.

Brew setup
- EASY-MODE-7: Setup shows the bean, what you're making with its drink, the brewer,
  the recipe, the size and the grinder. One card below holds the batch size slider,
  the dose, the water (espresso: the shot), the temperature and the grind.
- EASY-MODE-8: For filter, that card keeps the **Yield ≈** box in fl oz or ml.
  Typing 12 fl oz scales the dose and water, as today.
- EASY-MODE-9: Everything else on setup is folded under **More options**, closed
  each time setup opens: ratio, prep, the finish window, the steep window and
  place, RPM, Beans in / Grounds out, and Suggest's extra controls (Compare with,
  "Up to", the note, and Preview what's sent). (Amended 2026-12-31: **Also
  suggest** is left out because easy mode doesn't show alternatives, see
  EASY-MODE-12.)
- EASY-MODE-10: Folded values still count. A recipe's default prep is ticked and
  saved with the brew although the list is closed.
- EASY-MODE-11: If a value under More options stops the brew from starting, for
  example a finish window that ends before it begins, More options opens and shows
  the error.
- EASY-MODE-12: Suggest shows only its main pick, with **Use these values**. The
  other routes and alternatives aren't shown. The request to the AI is the same as
  in normal mode. Without a model, Suggest is hidden (CLAUDE.md rule 14).
- EASY-MODE-13: **Only mine** stays beside the suggestions and starts on (CLAUDE.md
  rule 13).
- EASY-MODE-14: Fields the workspace hides under Settings → Fields stay hidden, under
  More options too.
- EASY-MODE-15: With **Measure espresso by** set to volume, the shot is shown and
  typed in ml on setup and as the timer's target. 1 ml counts as 1 g, so 36 ml is
  saved as 36 g. The box has the hint "Measure without the crema". A connected
  scale's live weight stays in grams.
- EASY-MODE-16: A brew can't start until the amounts that saving needs are valid:
  the dose, and the water (espresso: the shot). So Finish always has a brew it can
  save.
  (Amended 2026-12-30: a mistyped optional value doesn't stop the start or the save,
  see EASY-MODE-52 and 53.)
- EASY-MODE-52: A mistyped temperature, grind, RPM, beans in or grounds out shows its
  error beside its box on setup. It doesn't stop the brew from starting. More options
  stays open while a box in it has an error.

Finish
- EASY-MODE-17: **Finish** on the timer saves the brew at once, without a rating. It
  holds the values from setup, the time (with the finish offset taken off, as
  today), the timer's marks and any weights taken in prep steps. The log form and
  Quick entry don't open.
- EASY-MODE-18: Espresso's shot weight is the scale's weight when BT-SCALE-27 gives
  one, else the target from setup.
- EASY-MODE-19: For filter, the water is the scale's weight when BT-SCALE-27 gives
  one, else the target from setup. The yield is left blank unless the scale
  measured it. It is never filled with an estimate.
- EASY-MODE-20: The brew is saved as made for the person themselves, unless it repeats a brew
  that was for guests, which copies them as today (Settings → Brew setup, off by default
  since 2026-12-30). It gets the water profile a new brew
  starts on.
- EASY-MODE-21: If saving fails or gets no answer within 15 seconds, the page says
  "Not saved yet" with the reason and **Try again**. The brew and anything already
  picked on the page are kept while the page is open, and leaving asks first, as
  abandoning a brew does.
- EASY-MODE-22: Try again never saves the same brew twice, also when the first try
  reached the server and only its answer was lost.
- EASY-MODE-53: If one of those values is still mistyped at Finish, the brew is saved
  without it. The page after saving says which value wasn't saved, what was typed and
  what was wrong with it, with an **Edit entry** link to the brew's edit form. The same
  goes for a brew saved without the timer.

Without the timer
- EASY-MODE-45: Setup keeps its second button, **Log a brew without the timer** (for a cold brew,
  **Log a finished one**). In easy mode it opens the short rating page, never the log form.
- EASY-MODE-46: The page then has one extra box, **Time** (for a cold brew, the steep time),
  since no timer measured it. It starts empty and has to be filled in. Stars and quick tastes
  are optional.
- EASY-MODE-47: Nothing is saved until **Done**, which saves the brew with the values from setup.
  In place of Not now and Undo, the page has **Back to setup**, which keeps the choices.
  EASY-MODE-21 and 22 apply when saving fails. If something was changed before **Try again**,
  also by going back to setup, the saved brew has the changed values, not those of the first
  try. (Added 2026-12-30: a repeated save alone keeps the first values, see Interfaces.)

The rating page
- EASY-MODE-23: After saving, a short page shows the stars, the quick taste buttons, who
  it's for, **Done**, **Not now** and **Undo**. Nothing else is asked.
- EASY-MODE-24: The quick tastes are **Just right** and four pairs of opposites:

  | Too much | Too little |
  | --- | --- |
  | Too sour / acidic | Not acidic enough |
  | Too bitter | Not bitter enough |
  | Too sweet | Not sweet enough |
  | Too strong | Too weak |

  Each pair works like a switch: picking one side clears the other, and tapping a picked one
  clears it. One side of each pair can be picked. Just right clears all four pairs, and
  picking any of them clears Just right.
- EASY-MODE-48: **Who it's for** is one folded line, "For you", or the names a repeat copied.
  Opening it gives the same choices as the log form: me, the workspace's guests and other
  guests. It is hidden when Settings → Fields hides it.
- EASY-MODE-25: For a drink with ingredients, such as a latte, the stars rate the
  finished drink (`drinkRating`). For plain coffee they are the brew's `rating`.
  They are the same ratings as in normal mode, in the workspace's whole or half
  steps.
- EASY-MODE-26: Done saves the stars, the quick tastes and who it's for, and shows the usual
  "Brew saved" page, with the AI suggestion when there is a model. Any one of the three is
  enough. Done is off while nothing has been picked or changed. Not now goes to
  the same page without saving either.
- EASY-MODE-27: If Done fails, the picks stay on the page with the error, and Done
  can be tapped again.
- EASY-MODE-28: Undo deletes the brew, returns its beans to stock and goes back to
  setup with the same choices. It doesn't ask first. It is offered only on this
  page, not when the brew is opened later.
- EASY-MODE-29: If Undo fails, the page says so and the brew stays saved.

Rating later
- EASY-MODE-30: At Finish, a rating reminder is queued if the person's **Rate later**
  default is on and they have a working notification service. It is skipped if the
  brew has stars or a quick taste by then. A brew saved for a guest asks for none, as
  on the log form, and adding a guest to a saved brew cancels it. (Amended 2026-12-30.)
- EASY-MODE-31: Opening an unrated brew of your own from the reminder or the Journal
  shows this rating form in place of "Rate this brew", with Done only.
- EASY-MODE-32: A brew with quick tastes but no stars still counts as unrated in the
  Journal's filter and for automatic analysis.

Who it's for, in normal mode
- EASY-MODE-49: The **Rate this brew** form on a journal entry, where the rating reminder leads,
  also has Who it's for, showing what was saved. It can be changed and saved without giving a
  rating. The brew then still counts as unrated.
- EASY-MODE-50: **Who it's for** can be added to Quick entry's list of fields (Settings → Brew
  setup → Quick entry), and to a brewer's or recipe's own list. It is off until someone adds it.
  Its step starts on "me", or on who a repeat copied. Ticking **For a guest** there, or on any
  other form, starts on one unnamed guest without "me".
- EASY-MODE-51: Both are hidden when Settings → Fields hides Who it's for. Choosing nobody shows
  the log form's error and doesn't save.

Cold brew
- EASY-MODE-33: **Start steep** works as today. A steeping brew's journal entry, which
  the steep reminder links to, shows **It's ready** in place of Finish. It saves the
  time since the start as the steep time and opens the rating page. No yield is
  asked for. If saving fails, the brew stays steeping and the page says so.
- EASY-MODE-34: On that page, Undo sets the brew back to steeping instead of deleting
  it. The steep time is at most 7 days, the longest a brew can hold.

Insights
- EASY-MODE-35: In easy mode, Insights has the tabs Overview, Brews, Beans, Methods,
  Recipes, Recap and Chat, and keeps Your Year in Coffee. It hides Explore,
  Experiments, Prep and Grinders, the charts those tabs put on the Overview, and
  the chart "Finish time against the window". Hiding never writes to the person's
  saved chart layout, so normal mode looks as it did before.
- EASY-MODE-36: The Brews tab has a chart **How your coffee tasted**: how many brews
  got each quick taste in the period, following the page's filters and Only mine.
  It shows in both modes. In normal mode it is left out while the period has no
  quick tastes.

Turning it off
- EASY-MODE-37: Turning Easy mode off opens a dialog if the person has brews with quick
  tastes. It offers **Convert my quick tastes to scores**, unticked, and says how
  many brews would change. Without the tick, the switch just turns off.
- EASY-MODE-38: The conversion fills these taste scores (1–5):

  | Quick taste | Score |
  | --- | --- |
  | Too sour / acidic | acidity 4 |
  | Not acidic enough | acidity 2 |
  | Too bitter | bitterness 4 |
  | Not bitter enough | bitterness 2 |
  | Too sweet | sweetness 4 |
  | Not sweet enough | sweetness 2 |
  | Too weak | body 2 |
  | Too strong | body 4 |
  | Just right | none |

- EASY-MODE-39: It fills only blank scores and keeps the quick tastes. It covers the
  person's own brews in every workspace where they can still log brews.
- EASY-MODE-40: The dialog says "These scores are estimates. Later you can't tell them
  apart from scores you typed." With the box ticked, the action button is red and
  needs **I understand** (CLAUDE.md rule 7).
- EASY-MODE-41: The switch and the conversion are saved together. If it fails, neither
  has changed and the dialog says so.

Quick tastes elsewhere
- EASY-MODE-42: A brew's quick tastes show in its journal details in both modes. Normal
  mode's forms have no control for them, and editing a brew there keeps them.
- EASY-MODE-43: The AI gets them as words ("too sour / acidic") wherever it gets a
  brew's tasting notes. They are always sent, with no switch under Settings → AI
  (CLAUDE.md rule 9).
- EASY-MODE-44: Experiments aren't part of easy mode. An experiment opened by its link
  still works, and a cup started from it uses the normal setup and log form.

## Interfaces

- **Preferences** (`docs/api/auth.md` §1): `easyMode` (boolean, default `false`) and
  `easyEspressoBy` (`weight` | `volume`, default `weight`).
- **Brew logs** (`docs/api/brew-logs.md` §6): `quickTastes`, a list of `just_right`,
  `too_sour`, `not_sour_enough`, `too_bitter`, `not_bitter_enough`, `too_sweet`,
  `not_sweet_enough`, `too_weak`, `too_strong`, each once. `[]` is stored as `null`. A list with `just_right` and another, or with both
  sides of a pair, is a `400`. New nullable column `brew_logs.quick_tastes`.
- **Saving once** (`docs/api/brew-logs.md` §6): creating a brew may send its `id`, a UUID the app
  made up. Sending the same brew again gives back the one already saved, and nothing happens twice
  (EASY-MODE-22). The saved brew keeps its values: a change goes through `PATCH`. (Amended 2026-12-30: `PATCH`
  doesn't take the brew's target window, so if that changed before a retry (EASY-MODE-47), the app
  deletes the brew and saves it again under the same `id`.) An `id` that
  belongs to someone else's brew, or to a brew in another workspace, is a `409` that doesn't say
  whose it is.
- **Quick entry** (`docs/api/auth.md` §1): a new `QUICK_KEYS` value, `forWho`, not in the default
  list. Who it's for uses the brew log's `forMe`, `guestIds` and `unnamedGuests`, which exist.
- **Conversion**: `GET /api/auth/me/quick-tastes` answers how many of the caller's brews
  have quick tastes and how many the conversion would change.
  `POST /api/auth/me/easy-mode/off` with `{ "convert": true | false }` turns the
  setting off and converts in one transaction.
- **Stats rows** (`docs/api/stats.md`): `quickTastes`, for the chart.
- **AI** (`docs/api/llm-contract.md` §9): `quickTastes` in the "Always sent" list, the
  prompt section about tasting, and a new prompt version.
- **Reminder** (`docs/api/notifications.md` §1b): the skip in EASY-MODE-30. The job and
  its link stay.
- **Backups** (`docs/api/backup.md`): the new column is in the workspace backup. The two
  preferences go with the account settings file.

## Examples

- V60, 15 g to 250 g at 93 °C, no scale. Finish at 2:50 saves dose 15, water 250, time
  2:50 and no yield. Tapping four stars, Too weak and Done adds `rating: 4` and
  `quickTastes: ["too_weak"]`.
- Latte with an 18 g dose and a 36 g target. The connected scale read 37.2 g at Finish:
  the shot is saved as 37.2 g. Four stars are the `drinkRating`.
- Espresso by volume: 36 ml typed is saved as 36 g.
- Grind typed as "2o": the brew is saved with no grind, and the page says the grind "2o"
  wasn't saved, with **Edit entry**.
- Cold brew started Saturday 8:00. It's ready on Sunday 0:30 saves a steep of 16:30:00.
- Converting a brew with Too sour and Too strong, and a typed body of 3: acidity becomes
  4, body stays 3.

## Extensibility

- Another quick taste, or a pair such as clarity, is one more key, with its label, its words for the AI and its row
  in the conversion table.

## Security & safety

- The conversion and the counts cover only the caller's own brews. They take no user id.
- Undo uses the normal delete, so its permission check applies.
- A brew is never lost without a message: see EASY-MODE-21 and EASY-MODE-27.

## Non-goals

- Volume as a new kind of recipe target. Filter setup already takes a yield in fl oz or
  ml.
- Quick taste buttons in normal mode.
- Quick tastes in the recaps' figures or in Your Year in Coffee.
- An owner setting easy mode for members.
- A list of steeping brews on the Brew page. It's ready is on the journal entry.

## Open questions

None.

Settled 2026-12-29: a brew logged without the timer uses the short page too, not the log form
(EASY-MODE-45); quick tastes are pairs of opposites (EASY-MODE-24); who it's for is on the
rating page, normal mode's quick rating and, if added, Quick entry (EASY-MODE-48 to 50). A retried
save is recognised by the brew's own `id`, sent by the app (EASY-MODE-22).

Decided while drafting; say so if one is wrong:

- Without the timer, the time has to be typed, since a brew can't be saved without one
  (EASY-MODE-46).
- Clarity, which normal mode also scores, has no quick taste pair (EASY-MODE-24).
- Undo on a cold brew goes back to steeping, because deleting would lose a batch that took
  a day (EASY-MODE-34).
- The stars alone decide whether a brew is rated. A quick taste only stops the reminder
  (EASY-MODE-30, 32).
- After Done comes the usual "Brew saved" page (EASY-MODE-26).
- Besides what was agreed for More options, the ratio, the steep window and place, and
  Suggest's note and preview go there too (EASY-MODE-9).
- The cards above setup (Repeat a brew, In the fridge, recap banners) stay in easy mode.
- The new chart is on the Brews tab (EASY-MODE-36).

## Tasks

`BrewView.vue` and `JournalEntryView.vue` are large, so new parts go in files of their
own. Check `.loc-baseline.json` before adding to either.

- [x] `quickTastes`: migration, API, backup, journal details, AI context and prompt
  (EASY-MODE-24, 25, 42, 43).
- [x] The preferences and the simpler setup (EASY-MODE-1 to 16).
- [x] Finish, the rating page, Undo, the reminder and brews without the timer (EASY-MODE-17 to 32,
  45 to 48), with tests for a failed save and a retry after a lost answer.
- [x] Who it's for on normal mode's quick rating and in Quick entry (EASY-MODE-49 to 51). It doesn't
  need easy mode, so it can go first.
- [x] Cold brew (EASY-MODE-33, 34).
- [x] Insights (EASY-MODE-35, 36), with a test that the saved layout isn't written.
- [x] Turning it off and the conversion (EASY-MODE-37 to 41).
- [x] In the PR that adds the rating form: an exception in AGENTS.md rule 17, saying the
  quick taste buttons are only on easy mode's rating form.
- [x] In the PR that adds the conversion: "Major action" in `docs/glossary.md`.
- [x] In the PR that changes each part: the API files named above, `docs/schema.md`,
  `docs/timer_architecture.md` §3, `docs/features.md`, and `docs/testing-checklist.md` when
  it goes to `testing`.
