# F-GRIND-DIAL: Grind settings for grinders that count in turns

Status: Implemented
Milestone: none

Backlog: B-005.

Follows ADR-001 (`docs/adr/001-grind-settings-as-total-clicks.md`). F-GRINDER-DATA and
F-USUAL-GRIND build on this spec.

## Context

A grind setting is one number, the number on the grinder's dial. Some grinders count in
turns instead. A 1Zpresso setting of "2.1.0" means 2 turns, 1 number and 0 clicks, which
isn't a decimal. A Kingrinder K6 setting of "2.42" means 2 turns and 42 clicks, but the
app reads it as the decimal 2.42.

A grinder now gets a dial style. For the styles with turns, the app stores the total
clicks from zero and converts it to and from the dial's way of writing.

Terms (`docs/glossary.md`): **dial style**. In this spec, a **dial with turns** is a
grinder with either of the two styles that count turns, and its **total clicks** is the
stored number.

## Behavior

The dial's setup
- GRIND-DIAL-1: The grinder form has a **Dial style** choice: **Plain number** (the default
  for new and existing grinders), **Turns and clicks**, or **Turns, numbers and clicks**.
- GRIND-DIAL-2: Turns and clicks asks for **Clicks per turn** (a whole number, 2–1000).
- GRIND-DIAL-3: Turns, numbers and clicks asks for **Numbers per turn** (2–100) and **Clicks
  per number** (1–100). Both are typed. The app never assumes 10 numbers. It shows the
  result: "30 clicks per turn".
- GRIND-DIAL-4: That style also has a checkbox, **Numbers run backwards within a turn**, for
  dials like the 1Zpresso JX where 1.9 is finer than 1.5.
- GRIND-DIAL-5: Under these boxes the form shows a few settings from fine to coarse as this
  dial writes them, so a wrong number or a missed checkbox is easy to see. Example: "1.0.0,
  1.0.1, 1.0.2, 1.9.0, 1.9.1".

Reading and writing a setting
- GRIND-DIAL-6: On a dial with turns, the stored setting is the total clicks from zero, a
  whole number. A higher number is always coarser.
- GRIND-DIAL-7: Turns and clicks: total = turns × clicks per turn + clicks. K6 (60 per turn):
  "2.42" is 2 × 60 + 42 = 162.
- GRIND-DIAL-8: Turns, numbers and clicks: total = turns × clicks per turn + number × clicks
  per number + clicks. With 10 numbers of 3 clicks, "2.5.0" is 60 + 15 = 75.
- GRIND-DIAL-9: With numbers running backwards, 0 is still the start of the turn, and any
  other number counts as (numbers per turn − number). The last part always counts clicks
  toward coarser. On the JX, "1.9.0" is 30 + 1 × 3 = 33 and "1.9.1" is 34.
- GRIND-DIAL-10: Every place that shows a grind setting writes it in the grinder's dial
  style: brew setup, the log form, the Journal and its rows, recipes, starting points, the
  grinder's range, suggestions, the coffee's history, experiments, AI chat's proposal cards
  and Insights. All parts are always shown: "1.9.0", not "1.9".
- GRIND-DIAL-11: Every place that takes a setting reads the dial's style. A comma works like
  a dot, since some phones only offer a comma: "2,1,0" is "2.1.0". Parts left off at the end
  are 0: "2" is 2 turns.
- GRIND-DIAL-12: Each part is read as a whole number, so on a K6 "2.4" is 2 turns and 4 clicks,
  not 40. While typing, a line under the box says what was read: "2 turns, 4 clicks".
- GRIND-DIAL-13: A part that is too high is an error naming the limit: "Clicks go from 0 to
  59" or "Numbers go from 0 to 9". Too many parts is an error too.
- GRIND-DIAL-14: The −/+ buttons move a dial with turns by 1 click. The **Step size** box is
  hidden for these dials, and a step is 1 click.
- GRIND-DIAL-15: A change is always in clicks: **Usual adjustment** on a dial with turns is
  typed as "3 clicks".
- GRIND-DIAL-16: In charts, the axis is spaced by total clicks and its labels are in the dial's
  style.
- GRIND-DIAL-17: A plain number grinder works exactly as it does today.

Changing the dial of a grinder with history
- GRIND-DIAL-18: A grinder has history when a brew, a recipe, a starting point, a range or an
  experiment holds a setting for it. Without history, any dial change just saves. Typical
  settings (F-GRINDER-DATA) count too (added 2026-12-30).
- GRIND-DIAL-19: Switching between Turns and clicks and Turns, numbers and clicks, with the
  same clicks per turn, changes only how settings are shown. It saves without a dialog. In
  Turns and clicks the clicks count toward coarser, so the JX's 1.9.0 shows as 1.03.
- GRIND-DIAL-20: Any other change to the dial style, the clicks per turn, the clicks per
  number, the numbers per turn or the backwards checkbox opens a dialog. It offers:
  - **Read old settings as turns and clicks** (or "as turns, numbers and clicks"): each
    setting is taken as the old dial wrote it and read again on the new one. 2.42 on a plain
    K6 becomes 162.
  - **They're already total clicks:** the numbers stay. 162 is now shown as 2.42.
- GRIND-DIAL-21: The dialog shows up to five of the grinder's own settings before and after
  for the choice picked, and how many brews, recipes and starting points it covers.
- GRIND-DIAL-22: Going back to Plain number offers only "Keep the total clicks": 2.42 is then
  shown as 162. The dialog shows that before saving.
- GRIND-DIAL-23: The choice is applied to everything at once or not at all: the grinder's
  brews, recipe settings, starting points, range, typical settings (F-GRINDER-DATA),
  experiments' base settings, saved suggestions, and the settings on AI chats' proposal cards.
- GRIND-DIAL-24: When the old dial is a plain number, a setting that can't be read, such as 2.75 on a dial with 60 clicks per turn,
  is listed in the dialog with its brew or recipe and left alone. Afterwards it shows as "2.75
  (old setting)" and isn't used for charts, last settings, suggestions or the AI. Editing the
  brew or recipe fixes it. A whole number that can't be read, such as 200 (it would be 200
  turns), refuses the change as in GRIND-DIAL-39: left alone, it would look like a normal 3.20.
- GRIND-DIAL-39: When the old dial already has turns, "Read old settings" is refused if any setting
  can't exist on the new dial. Example: 2.45 when going from 60 to 40 clicks per turn. Nothing
  changes, and the dialog lists the brews, recipes or starting points to fix first. Leaving them
  alone would be wrong here: 2.45 is stored as 165, which looks like a normal setting on the new
  dial. Such a setting on a saved suggestion or a chat's proposal card is emptied instead, since
  nobody can edit those, and the dialog says how many.
- GRIND-DIAL-40: "Read old settings" is also refused when both ends of a range or typical setting
  would become the same setting, and the dialog lists both ends. Example: 2.04 to 2.4 with "4
  clicks" chosen is 124 to 124 (added 2026-12-30).
- GRIND-DIAL-41: With "Read old settings", the dialog lists every setting that comes out above 10
  turns, with its brew or recipe and its value before and after. Example: an old 162 on a K6
  becomes 162 turns, saved as 9720 clicks, when it was probably total clicks already. It is a
  warning and doesn't refuse the change (added 2026-12-30).
- GRIND-DIAL-42: A setting corrected in the same edit as the dial replaces the old one, so the
  dialog doesn't count, list or refuse the old one (added 2026-12-30).
- GRIND-DIAL-25: A typed Usual adjustment can't be converted, since it is a distance and not
  a setting. The dialog shows the old value and asks for it in clicks. It can be left empty.
- GRIND-DIAL-26: A choice that rewrites settings follows Recalibrate's permission rule
  (GRINDER-DATA-37): owners always, baristas only when every brew it covers is their own. Every
  experiment counts here, also a finished one, since this rewrites those too. A
  barista who may not is told that an owner has to do it.
- GRIND-DIAL-33: Some old settings can be read two ways. "2.4" and "2.40" were stored as the same
  number, so on a K6 it can mean 2 turns and 4 clicks or 2 turns and 40 clicks. This happens when
  a dial has more than 10 clicks per turn (or 10 numbers per turn) and the old setting has one
  decimal. If the grinder has such settings, the dialog asks once, with one of them as the
  example: "Your old 2.4 means: 2 turns, 40 clicks / 2 turns, 4 clicks". It starts on 40, and the
  answer applies to all of them. Dials with 10 numbers per turn, like the JX, never get this
  question.
- GRIND-DIAL-34: "Read old settings" needs a red button and the **I understand** checkbox
  (CLAUDE.md rule 7). "They're already total clicks" doesn't, since it rewrites nothing.
- GRIND-DIAL-27: Text the AI wrote earlier keeps its old numbers.

The AI
- GRIND-DIAL-28: The AI gets total clicks, with a note that this grinder's settings are clicks
  from zero. A plain number grinder's input doesn't change.
- GRIND-DIAL-29: In analyses, suggestions and summaries, its text talks only in changes for these
  grinders: "4 clicks finer". It never
  writes a setting in the dial's style. Where it returns a setting as a value, the app shows
  that value in the dial's style.
- GRIND-DIAL-30: A value the AI returns for a dial with turns is rounded to a whole click.
- GRIND-DIAL-35: In an AI chat, a setting is shown both ways: "1.9.1 (34 clicks)". The AI writes only
  the total clicks and the grinder's name in an agreed form, and the app's own code adds the dial's
  style. The AI doing the sum itself would be easy to get wrong, most of all on a dial that runs
  backwards.
- GRIND-DIAL-36: If the form is broken, or the grinder isn't known, the reply shows "34 clicks"
  without the dial's style. It never shows a guess or the raw form.
- GRIND-DIAL-37: The conversion is done once, when the reply is saved, so an old chat keeps what it
  said if the dial's setup changes later. While a reply is still being written, it may show only
  the clicks.
- GRIND-DIAL-38: In a chat, the AI also gets the dial's setup, to read a setting the person types,
  such as "I'm at 1.9.1". It repeats the setting in its reply, so a misreading is easy to see.
  This setup goes under the "Grinder details" switch.

Backups and import
- GRIND-DIAL-31: Backups carry the dial's setup. A backup from before this feature restores
  its grinders as Plain number.
- GRIND-DIAL-32: Importing lists matches grinders by name. If the file's grinder and the one
  here don't both store total clicks, or both a plain number, nothing is imported and the
  message says which grinder it is: "K6 counts in turns here but not in the file. Give both
  the same dial style first."

## Interfaces

- **Grinder** (`docs/api/grinders.md` §3b, `docs/schema.md` §5b), new fields:
  - `dialStyle`: `plain` (default), `turns` or `numbers`;
  - `clicksPerTurn`: whole number or `null`. For `numbers` it must equal `numbersPerTurn` ×
    `clicksPerNumber`;
  - `numbersPerTurn`, `clicksPerNumber`: whole numbers or `null`;
  - `numbersBackwards`: boolean, default `false`, only with `numbers`.
- **`PATCH …/grinders/:grinderId`**: a dial change that needs the dialog also needs
  `oldSettings`: `read` or `totals`. Without it the answer is `409` with `code:
  "dial_needs_choice"`. `403` when GRIND-DIAL-26 refuses. `409` with `code: "dial_unreadable"` and
  the list when GRIND-DIAL-39 or 40 refuses. With `read`, `oneDecimal` answers GRIND-DIAL-33: `tens`
  (default, 2.4 is 40 clicks) or `units` (4 clicks).
- **`POST …/grinders/:grinderId/dial-preview`**: takes the new dial, `oldSettings` and the
  settings changed in the same edit, changes nothing, and answers the counts, up to five examples, what can't be read, whether the "2.4"
  question applies, what comes out above 10 turns, and whether the caller may apply it.
- **Every response with a grind setting** also carries that grinder's dial fields, so a client
  can write the setting without a second request.
- **Validation:** on a dial with turns, `actualGrindSetting`, recipe settings, starting points
  and the range must be whole numbers from 0 to 9999, else `400`. The columns stay
  `decimal(6,2)`.
- **Shared code:** one file in `shared/src/` reads and writes the dial's style. The frontend,
  the backend's conversion and the worker's lookup all use it.
- **AI** (`docs/api/llm-contract.md` §9): the grinder's `settingUnit` (`clicks from zero`), in
  the "Always sent" list, and a prompt section for GRIND-DIAL-29.
- **AI chat** (`docs/api/chat.md`, `docs/api/llm-contract.md` §9e): the agreed form is
  `[[grind 34 | 1Zpresso JX]]`. The worker replaces it when it saves the reply, and the client hides
  it while the reply streams.
- **CSV export**: "Grind setting" stays the stored number, so a spreadsheet can sort it and
  doesn't turn "2.10" into 2.1.

## Examples

The user's 1Zpresso JX (10 numbers per turn, 3 clicks per number, backwards), fine to coarse:

| Dial | Total clicks |
| --- | --- |
| 1.0.0 | 30 |
| 1.0.1 | 31 |
| 1.9.0 | 33 |
| 1.9.1 | 34 |
| 1.9.2 | 35 |
| 1.8.0 | 36 |
| 1.5.0 | 45 |
| 1.1.0 | 57 |
| 2.0.0 | 60 |
| 2.9.0 | 63 |

- 1Zpresso's chart counts numbers forwards from zero, so its 2.3 is 69 clicks. The user's dial
  shows that as 2.7.0.
- 1Zpresso J-Ultra and K-Ultra: 10 numbers of 10 clicks. "2.1.0" is 210.
- 1Zpresso JX-Pro S: 10 numbers of 4 clicks. "2.1.0" is 84.
- Clicks per turn typed as 50 by mistake, then corrected to 60: "Read old settings" takes a
  stored 142 as the 2.42 it was shown as and stores 162.

## Extensibility

- Another way of writing the same clicks is a new dial style in the shared file. The stored
  number doesn't change.

## Security & safety

- The conversion runs in one transaction on the workspace's own grinder. A failure changes
  nothing.
- The server works out the permission again when the change is applied, not only for the
  preview.
- The preview comes first, because a wrong choice rewrites every setting.

## Non-goals

- A plain number grinder where a higher number is finer.
- Half clicks, or a stepless dial written in turns.
- Filling in the clicks per turn from the grinder's name. F-GRINDER-DATA can look them up.
- Dial styles in the first-time setup. A grinder added there starts as Plain number.

## Open questions

None.

Settled 2026-12-29: rewriting old settings needs the red button and "I understand"
(GRIND-DIAL-34); chats show the dial's style too, worked out by the app (GRIND-DIAL-35).
Settled while planning the cycle, 2026-12-29: a change between two dials with turns is refused
while a setting can't exist on the new one (GRIND-DIAL-39), and chat proposal cards are converted
too (GRIND-DIAL-23).
Confirmed by the user, 2026-12-30: a whole old number that can't be
read refuses the change (GRIND-DIAL-24), and one on a suggestion or chat card is emptied
(GRIND-DIAL-39).

Decided while drafting; say so if one is wrong:

- The person converting the grinder says what an old "2.4" means, since the app can't know
  (GRIND-DIAL-33).
- All parts are always shown, so the JX shows "1.9.0". Typing "1.9" works (GRIND-DIAL-10, 11).
- Experiments' base settings and saved suggestions are converted too, as they would otherwise
  show wrong numbers (GRIND-DIAL-23).
- An import between a plain number and a dial with turns is refused, not converted
  (GRIND-DIAL-32).
- The AI is always told the unit, also with "Grinder details" switched off, since the settings
  themselves are always sent (GRIND-DIAL-28).

## Tasks

- [x] The shared file that reads and writes settings, with tests for every row in Examples and
  a round trip over every click of the K6, JX, J-Ultra and JX-Pro S.
- [x] The grinder's fields: migration, API, form, backup and import (GRIND-DIAL-1 to 5, 31, 32).
- [x] Reading and showing the dial's style everywhere (GRIND-DIAL-6 to 17). Search the code for
  every use of a grind setting first.
- [x] The dialog and conversion (GRIND-DIAL-18 to 27, 33, 34, 39), with tests for a setting that can't be
  read, a barista with someone else's brews, and a failure halfway.
- [x] In the PR that adds the dialog: "Major action" in `docs/glossary.md`.
- [x] The AI's input and prompt (GRIND-DIAL-28 to 30), with a new prompt version.
- [x] AI chat (GRIND-DIAL-35 to 38), with tests for a broken form, an unknown grinder and a backwards
  dial.
- [x] In the PR that changes each part: `docs/schema.md`, `docs/api/grinders.md` §3b,
  `docs/api/brew-logs.md` §6, `docs/api/recipes.md` §5, `docs/api/llm-contract.md` §9,
  `docs/glossary.md`, `docs/features.md`, and `docs/testing-checklist.md` when it goes to
  `testing`. The checklist should include trying it on the user's JX.
