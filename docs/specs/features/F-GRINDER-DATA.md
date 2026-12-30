# F-GRINDER-DATA: Typical grinder settings from the web, Recalibrate and New burrs

Status: Implemented
Milestone: none

Backlog: B-116 (also covers "typical settings for well-known grinders", once part of B-010).

Needs F-GRIND-DIAL for the dial styles and total clicks. Uses the web lookup built for bean
labels (`docs/api/bean-label.md` §4d, `docs/api/llm-contract.md` §9c).

## Context

When a recipe has no brews and no starting point on a grinder, a suggestion has to leave the
grind blank. Manufacturers and coffee sites publish typical ranges for many grinders, so the
app can look them up.

Two grinders of the same model can still differ, because their zero points do. So the app
learns how far this grinder sits from the typical settings. When someone moves the zero point
themselves, **Recalibrate** shifts the saved settings to match.

Terms (`docs/glossary.md`): **typical settings**, **calibration offset**, **recalibrate**.
Typical settings are not Starting points, which are your own settings.

## Behavior

Looking a grinder up
- GRINDER-DATA-1: A saved grinder's page has a **Look up this grinder** button for owners and
  baristas. It shows only when the workspace has a model (CLAUDE.md rule 14) and **Web
  lookups** is on. It never runs by itself, and the app never prompts for it.
- GRINDER-DATA-2: Settings → AI has one **Web lookups** switch for bean labels and grinders,
  off by default. It replaces the bean label's own switch and keeps its saved value. How much
  of each page a search reads is one setting for both, too.
- GRINDER-DATA-3: Only the grinder's name, burr type and burr size are sent. Notes, brews and
  settings are not.
- GRINDER-DATA-4: A lookup counts as 5 toward the daily AI limit, like the bean's.
- GRINDER-DATA-5: The lookup brings back **specs** for boxes that are blank: dial style with its
  clicks and numbers, range, step size, burr type and burr size. The dial
  style counts as blank while it is Plain number, the default. A box that has a value is left
  alone.
- GRINDER-DATA-6: It also brings back **typical settings**: a from–to range per brew method.
- GRINDER-DATA-7: Each result shows its value, a link to the page it came from, and **Use**. Use
  fills it in on the form, and saving the grinder saves it. Nothing else is filled in or saved.
- GRINDER-DATA-8: A result counts only if its page is one the search really visited, checked as
  for bean labels. Others are dropped. The pages looked at are listed under the results.
- GRINDER-DATA-9: Published settings count from zero with numbers running forwards. The app,
  not the AI, turns them into total clicks before showing them in the grinder's dial style.
  1Zpresso's 2.3 is 69 clicks and shows as 2.7.0 on the user's JX.
- GRINDER-DATA-10: A range that can't be converted is shown as published, without Use, and says
  what is missing: "Set the clicks per turn first." It gets its Use button as soon as the form
  has them.
- GRINDER-DATA-11: Using a dial style on a grinder with history goes through F-GRIND-DIAL's
  dialog when the grinder is saved.

When a lookup goes wrong
- GRINDER-DATA-12: While it runs, the button says "Looking it up…" and the form can still be
  edited. After 120 seconds without an answer it stops with "This took too long. Try again."
- GRINDER-DATA-13: If the provider or model can't search the web, or the search fails, a message
  says which of the two it was, in the bean lookup's words. The form isn't changed.
- GRINDER-DATA-14: A search that works but finds nothing usable says "Nothing found for this
  grinder. You can type its settings yourself.", with the pages it looked at.
- GRINDER-DATA-15: Leaving the page drops the results. They aren't stored.

Typical settings
- GRINDER-DATA-16: Typical settings are their own list on the grinder's page, apart from Starting
  points. Each row has a method, optionally one of its styles, a from and a to. Rows can be
  added, changed and removed by hand, without a lookup and without a model.
- GRINDER-DATA-17: From is lower than to, both are written in the dial's style, and each method
  and style is there once. A row from the web keeps its link until its numbers are changed.
- GRINDER-DATA-18: A recipe uses the row for its style, else the row for its method. Cold styles
  (cold brew, Kyoto drip, rapid cold) use only a row of their own, since they are ground
  differently from hot filter coffee.
- GRINDER-DATA-19: The app never warns that a setting is unusual.

Suggestions
- GRINDER-DATA-20: Suggest gets the typical range only when the recipe has no brews and no
  starting point on that grinder, which is today's `grindUnknown`. The code decides this, not
  the prompt.
- GRINDER-DATA-21: With a range, the suggestion can give a grind inside it. A grind outside it is
  dropped, as one off the dial is today. Without a range the grind stays blank, as today.
- GRINDER-DATA-22: The range sent is shifted by the calibration offset and kept within the dial's
  range and at 0 or above.
- GRINDER-DATA-23: Typical settings and the offset belong to the "Grinder details" switch under
  Settings → AI. With it off, neither is sent and the grind stays blank.

The calibration offset
- GRINDER-DATA-24: Once a typical row has 3 brews rated 4 or more, its offset is the middle
  (median) of their settings minus the middle of the row's range. Range 60–90 and settings of
  78, 81 and 84 clicks: 81 − 75 = 6 clicks coarser.
- GRINDER-DATA-25: A brew's rating here is its `rating`, or its `drinkRating` when it has no
  `rating`. Every member's brews on the grinder count. Brews still steeping and experiment cups
  kept apart don't.
- GRINDER-DATA-26: The grinder's page shows it in words: "Your grinder runs about 6 clicks coarser
  than typical, from 3 well-rated brews by everyone in this workspace."
- GRINDER-DATA-27: It shifts the typical ranges of methods not brewed yet. With offsets for
  several rows, the middle one is used. A row that has its own offset uses that one.
- GRINDER-DATA-28: The offset can be typed over or turned off on the grinder's page. A typed one
  is used for every row. **Use the learned one** goes back. Beside these controls the page says
  "This changes suggestions for everyone in this workspace who uses this grinder."
- GRINDER-DATA-29: The learned offset is worked out from the brews each time and isn't stored, so
  editing, deleting or recalibrating brews keeps it right.

Recalibrate
- GRINDER-DATA-30: **Recalibrate** on the grinder's page asks for **+** or **−** and then an
  amount, in clicks or in the dial's own numbers for a Plain number grinder. Zero isn't
  allowed.
- GRINDER-DATA-31: The dialog says what it does with the person's own numbers: "An old setting of
  20 is now 17", up to five of the grinder's settings before and after, and how many brews
  change. It also says "This changes the saved settings for everyone in this workspace", and how
  many of the brews were made by other people.
- GRINDER-DATA-32: It covers all of the grinder's brews, or those in a date range. Both days
  count. A brew's day is its own local day, else the workspace's (CLAUDE.md rule 16).
- GRINDER-DATA-33: **Also update recipes and starting points** is ticked by default. It covers all
  of them whatever the date range, and the base settings of open experiments.
- GRINDER-DATA-34: Typical settings and the dial's range never change, because they count from the
  true zero. A learned offset is worked out again. A typed offset stays, and the dialog says
  so: "Your typed offset stays at +6. Check that it's still right."
- GRINDER-DATA-35: If any setting would go below 0 or above 9999, nothing changes and the brews,
  recipes or starting points in the way are listed. So the opposite change on the same range
  undoes it exactly.
- GRINDER-DATA-36: It needs a red button and the **I understand** checkbox (CLAUDE.md rule 7).
- GRINDER-DATA-37: Owners can always do it. A barista can only when every brew and
  every experiment it changes is their own. A finished experiment is never changed, and an open one
  only with **Also update recipes and starting points** ticked. Otherwise the dialog says that an
  owner has to do it (changed 2026-12-30).
- GRINDER-DATA-38: All changes are saved together or not at all. Old settings that couldn't be
  read (GRIND-DIAL-24) are left alone.

New burrs
- GRINDER-DATA-39: New burrs are a new grinder entry, so the AI, charts and suggestions treat the
  two as different grinders. A grinder has no list of burrs.
- GRINDER-DATA-40: **New burrs** on the grinder's page asks for the burrs' name and suggests a name
  for the entry, "DF64 (SSP MP)", which can be changed. A name already in use is an error on
  that box.
- GRINDER-DATA-41: The new entry gets the dial's setup, range, step size, stepped or stepless,
  power, speed range and the methods it can't grind for. The dialog asks for the burr type and
  size, starting on the old ones.
- GRINDER-DATA-42: Brews, recipe settings, starting points, typical settings, the usual
  adjustment, the notes and the offset stay with the old entry.
- GRINDER-DATA-43: **Archive the old entry** is a checkbox in the dialog, ticked at first. It can
  be restored like any archived grinder.
- GRINDER-DATA-44: There is no separate Duplicate button for grinders.

## Interfaces

- **Workspace settings** (`docs/api/workspaces.md` §2): `labelWebLookup` and `labelWebContext` keep
  their names and values, and now cover grinders too. A grinder lookup doesn't need
  `readLabels`.
- **Grinder** (`docs/api/grinders.md` §3b), new fields:
  - `typicalSettings`: up to 20 `{ method, style, from, to, url }`, with the rules for `method`
    and `style` from `startingPoints`. `url` is an http(s) address of at most 1000 characters, or `null`. `[]` is stored as
    `null`;
  - `offsetMode`: `learned` (default), `typed` or `off`;
  - `offsetValue`: a number, only with `typed`. Positive is coarser. Whole clicks on a dial with
    turns. A typed one from a plain number goes back to `learned` when the dial gets turns, since
    it isn't in clicks (added 2026-12-30).
- **`GET …/grinders/:grinderId/offset`**: the learned offset, per row and in all, with its brew
  counts.
- **`POST …/grinders/:grinderId/lookup`** (owner or barista): no body. Success: `{ "specs": …,
  "typical": [ … ], "sources": [ … ], "error": null }`, where every value has a `url`. Errors as
  in `POST …/bean-label/web`: `403` viewer or Web lookups off, `429` `ai_busy` or `ai_limit`,
  `502`, `503`, `504`. Each range also has the `published` parts. `from` and `to` are `null`
  when they can't be converted on the saved dial, so the form can do it later (added 2026-12-30).
- **The AI's answer** gives a published setting in parts: turns, numbers and clicks, or total
  clicks, or the number on the dial. The worker converts it with F-GRIND-DIAL's shared file.
- **`POST …/grinders/:grinderId/recalibrate`**: `{ "shift": -3, "from": null, "to": null,
  "includeRecipes": true, "dryRun": true }`. `dryRun` changes nothing and answers the counts,
  the examples, what is in the way and whether the caller may do it. `409` with the list when
  GRINDER-DATA-35 stops it, `403` for GRINDER-DATA-37. Every field is required (2026-12-30).
- **`POST …/grinders/:grinderId/new-burrs`**: `{ "name", "burrType", "burrSizeMm",
  "archiveOld" }`. `409` when the name is taken. Every field is required (2026-12-30).
- **Suggestions** (`docs/api/llm-contract.md` §9b): `typicalGrind: { from, to }` in the input in
  place of `grindUnknown`, a line in the prompt about it, and a new prompt version. It goes under
  `grinderDetails`.
- **Backups**: the new columns are in the workspace backup.

## Examples

- C40, Plain number, no brews. The lookup finds "pour over 22–28 clicks" and "espresso 8–12
  clicks", each with its link. Use on the first one adds the row filter 22–28.
- A V60 recipe that was never brewed on that C40, offset +2: the suggestion gets 24–30. It answers
  26, which is kept. An answer of 35 would be dropped.
- Recalibrate −3 on a grinder with settings 20, 18 and 2: nothing changes, and the brew at 2 is
  listed.
- Recalibrate −3 from 1 to 31 December, then +3 for the same days: every setting is back where it
  was.

## Extensibility

- A new spec to look up is one more field in the answer, with its check and its form box.

## Security & safety

- Web pages are outside text. Only values of the expected type and size are kept, links must be
  http(s) and open in a new tab, and nothing is saved without the person's tap.
- A lookup starts only from the button, so nothing is sent to a search without someone asking.
- The permission for Recalibrate is worked out again when it runs, in the same transaction as the
  change.

## Non-goals

- Shipping a list of grinders and their settings with the app.
- Looking grinders up automatically or for all grinders at once.
- Warning about unusual settings.
- Correcting for new burrs with Recalibrate, or a list of burrs inside a grinder.
- Updating recipes when a starting point changes (B-010).
- An undo button for Recalibrate. The opposite change does it.

## Open questions

None.

Settled 2026-12-29: every member's well-rated brews teach the offset, and the app says that
changing it affects everyone (GRINDER-DATA-25, 28). The same notice was added to Recalibrate
(GRINDER-DATA-31).

Decided while drafting; say so if one is wrong:

- Use fills the form, and the grinder's Save stores it, as on the bean form (GRINDER-DATA-7).
- Typical settings can be per style, like Starting points, so that cold brew and pour over can
  differ (GRINDER-DATA-16, 18).
- A grind outside the typical range is dropped (GRINDER-DATA-21).
- A row with its own offset uses it instead of the middle of all (GRINDER-DATA-27).
- Recalibrate also covers the base settings of open experiments, and not those of finished ones
  (GRINDER-DATA-33).
- A typed offset isn't shifted by Recalibrate (GRINDER-DATA-34).

## Tasks

- [x] Recalibrate (GRINDER-DATA-30 to 38), with tests for the exact undo, a date range in a time
  zone far from UTC, a setting below zero, and a barista with someone else's brew.
- [x] New burrs (GRINDER-DATA-39 to 44).
- [x] Typical settings by hand (GRINDER-DATA-16 to 19): migration, API, form and backup.
- [x] The offset (GRINDER-DATA-24 to 29).
- [x] Suggestions (GRINDER-DATA-20 to 23), with tests that the range is never sent when the recipe
  has a brew or starting point on the grinder, or with Grinder details off.
- [x] The lookup and the shared setting (GRINDER-DATA-1 to 15), with tests for no answer, an empty
  answer, a link to a page that wasn't visited, and published settings without clicks per turn.
- [x] In the PR that adds Recalibrate: "Major action" in `docs/glossary.md`.
- [x] In the PR that changes each part: `docs/schema.md`, the API files named above,
  `docs/api/bean-label.md` §4d, `docs/glossary.md`, `docs/features.md`, and
  `docs/testing-checklist.md` when it goes to `testing`.
