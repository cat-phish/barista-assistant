# Testing checklist

What's on `testing` and still needs trying on the test server before it
goes to `main` (CLAUDE.md rule 11).

- **On each push of `testing`:** add a section at the bottom, headed with
  the date and the `dev` commit range, with one `- [ ]` item per
  user-visible change, written as what to try (where to go, what to do,
  what should happen). Backend-only or docs-only changes need no item.
- **While testing:** tick an item (`- [x]`) once it works. If it doesn't,
  leave it unticked with a note under it; the fix's own push adds a
  "retest" item.
- **Before merging `testing` into `main`:** every item in the sections
  being merged is ticked. After the merge, delete those sections (git
  history keeps them).

<!-- Sections go below, oldest first. -->

## 2026-12-01: `5f2d83c..edceb31` (recent features only)

The security work and older changes on `testing` aren't listed.

- [ ] Experiments tab: create one from a template, run it with a baseline
      and variations, blind-taste, finish, and see results across
      finished runs. Experiment cups stay out of the Journal's brews and
      recaps count them apart.
- [ ] Experiments with an AI model set: the AI parts work; with no model
      they're hidden.
- [ ] Suggest parameters: best match, bean history and Only mine; the
      ratio advice says which way to move for more or less body.
- [ ] Repeat a brew: only your own brews; Pick a brew filters by recipe
      and brewer; a repeat restores the brew's targets, not what was
      poured.
- [ ] Default vessel: set on a recipe and a brewer; a new brew picks
      repeat > recipe > brewer > remembered.
- [ ] Insights: Add to chat on chart cards gathers them in a tray across
      tabs, and they attach to a chat.
- [ ] Settings → AI: a different model, key and provider per feature
      (analysis, suggest, chat, writing, label, web), workspace and server.
- [ ] Recipe form and timer: step kettle setting, pour style and rate,
      notes before and after; the recipe header goes once the brew starts.
- [ ] Brew page on a phone: vertical swipes over the scale slider scroll
      the page.
- [ ] Weekly recaps: after changing the week start, the old week's summary
      shows until this week's is written.
