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
