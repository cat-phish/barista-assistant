# F-WHATS-NEW: What's new after a release

Status: Verified
Milestone: none

Backlog: B-089 (versioned Docker image tags are B-098).

## Context

People don't see new features unless they're told. After the app updates
to a new release, this feature shows each person a short list of what
changed, once, on a card they can dismiss, plus a Settings page to read it
all again.

Releases become semver versions with this feature. The notes are a
hand-approved file in `@barista/shared` that the frontend bundles. Whether
a person has seen an entry is stored per person on the server, so it
syncs across devices.

Terms:
- **Release** = a merge of `testing` into `main`, tagged with its version.
  A plain `testing` push is not a release.
- **Version** = a semver label such as `0.1.0`. It is also the entry id.
- **Notes file** = `shared/src/whatsNew.ts`, entries newest first.
- **Marker** = the person's `whatsNewSeen` preference: the version of the
  newest entry they've seen, or `''` for none.
- **Unseen entries** = the entries above the one whose version equals the
  marker (all of them when the marker is `''`).

## Behavior

Versions and releases
- WHATS-NEW-1: Releases use semver tags `vMAJOR.MINOR.PATCH`, starting at
  `v0.1.0`. `0.x` while only the owner uses the app; `1.0.0` when others
  start. A release that adds features bumps the minor version; fixes only
  bumps the patch.
- WHATS-NEW-2: The version lives in the root `package.json` `version`,
  bumped at release. The old `2026.12.01` tag stays as history.
- WHATS-NEW-3: Each release gets exactly one notes entry. A `testing` push
  gets none.

Notes file
- WHATS-NEW-4: `shared/src/whatsNew.ts` exports a list of entries, newest
  first: `{ version: string; items: string[] }`. Each item is one plain
  sentence per user-visible change. No links, no images, no markup.
- WHATS-NEW-5: Every user-visible change is listed, even for features a
  workspace hides (e.g. AI features with no model configured).
- WHATS-NEW-6: Entries are never removed or renamed once shipped. A test
  checks versions are unique and non-empty, and each entry has at least
  one item.
- WHATS-NEW-7: The feature ships with an empty notes file.

Seen marker
- WHATS-NEW-8: The marker is per person, in `users.preferences` as
  `whatsNewSeen: string`, so it syncs across devices and a future
  Capacitor app (B-088).
- WHATS-NEW-9: Which entries are newer is decided only by position in the
  notes file, never by comparing version names. The version is a plain
  label. (Comparing as text would break: `1.0.0` sorts before
  `2026.12.21`.)
- WHATS-NEW-10: A person with no marker sees the card with only the
  newest entry, until they dismiss it (WHATS-NEW-16). Nothing is saved
  until then. With an empty notes file it saves `''` and shows no card.
  This applies to new and existing accounts alike. (Changed 2026-12-26:
  it used to save the newest version and show nothing, so people who
  never ran the app with an empty notes file, such as everyone on `main`,
  would never see the first entry's card.)
- WHATS-NEW-11: A marker of `''` means every entry is unseen. So the first
  real release shows as new to everyone who loaded the app while the file
  was empty.
- WHATS-NEW-12: A marker that matches no entry is treated as seen up to
  the newest, and the newest version is saved as the marker. No card is
  shown.

Card
- WHATS-NEW-13: When there are unseen entries, a dismissible card shows at
  the top of the home page (`BrewView.vue`, route `home`). It is not a
  modal.
- WHATS-NEW-14: The card lists the newest unseen entries, up to 3, each
  headed "Version X.Y.Z" with its items. If more are unseen, a **See all**
  link opens Settings → What's new.
- WHATS-NEW-15: The card is never shown while a brew is in progress (the
  brew session store, `frontend/src/stores/brewSession.ts`, has an active
  brew). It shows again once the brew ends, if still unseen.
- WHATS-NEW-16: Dismissing the card saves the newest entry's version as
  the marker. A card dismissed on one device doesn't show on another.
- WHATS-NEW-17: A failed marker save leaves the card visible and shows the
  usual save error. It is retried on the next dismiss or load.

Settings page
- WHATS-NEW-18: **Settings → What's new** lists every entry, newest first,
  with the current app version (root `package.json` `version`) at the top.
  With an empty notes file it shows the version and "No release notes
  yet."
- WHATS-NEW-19: Opening the Settings page doesn't change the marker.

Release process (this repo)
- WHATS-NEW-20: After the `main` merge and tag, the entry is committed on
  `dev`. The next `testing` push carries it to users (the test server is
  the live one), which also tests the feature.
- WHATS-NEW-21: The entry's text is drafted from the
  `docs/testing-checklist.md` items the merge carries, before those items
  are deleted, and the user edits and approves it before it's committed.
  Agents don't write release notes unasked.
- WHATS-NEW-22: Docs that mention date tags change with this feature:
  CLAUDE.md rule 11 ("tag it with the date"), the merge steps in
  `docs/testing-checklist.md` (`git tag -a 2026.12.01`), and the "Release"
  term in `docs/glossary.md`.

## Interfaces

- `shared/src/whatsNew.ts` (exported as `@barista/shared/whatsNew`):
  ```ts
  export interface WhatsNewEntry { version: string; items: string[] }
  export const WHATS_NEW: readonly WhatsNewEntry[] = [];
  // later, newest first:
  // { version: '0.2.0', items: ['You can now ...'] },
  ```
  plus a pure helper `unseenEntries(marker: string | undefined)` used by
  the frontend (one place for WHATS-NEW-9 to -12).
- `UserPreferences` gains `whatsNewSeen?: string` (`shared/src/schema.ts`,
  `preferencesSchema` in `backend/src/validation.ts`, max 50 chars).
  Saved through the existing preferences route (`docs/api/auth.md` §1).
  Classified as backed up in the account file if F-SETTINGS-BACKUP lands
  first.
- App version: Vite `define` from the root `package.json`, shown on
  Settings → What's new.
- Frontend: a `WhatsNewCard.vue` on `BrewView.vue`; a new
  `SettingsWhatsNewView.vue` and its Settings menu entry.
- dev-workflow (other repo, its own spec there): a way for
  `.workflow.toml` to say which versioning a repo uses (semver here; date
  tags in repos not migrated yet), and an optional release-notes file
  setting (`shared/src/whatsNew.ts` here) that makes `release-promote`
  draft the entry (WHATS-NEW-21). Until that ships, the entry is drafted
  by hand per WHATS-NEW-21; this repo's `.workflow.toml` gains the keys
  in the same change as that spec, not in this feature.

## Examples

Notes file `[0.3.0, 0.2.0, 0.1.0]` (newest first):
- marker `'0.1.0'`: card shows 0.3.0 and 0.2.0.
- marker `'0.3.0'`: no card.
- marker `''`: card shows all three.
- no marker: card shows 0.3.0 only; nothing saved until dismissed.
- marker `'2026.12.01'` (no such entry): save `'0.3.0'`, no card.

Five unseen entries: the card shows the newest 3 and **See all**.

## Extensibility

- A naming change for versions later needs no data change (WHATS-NEW-9).
- Per-platform notes or links can be added as optional entry fields later
  without breaking older entries (both are Non-goals now).

## Security & safety

- Notes are static text bundled at build time, rendered as text, never as
  HTML.
- The marker is validated as a short string through the existing
  preferences schema; a person can only set their own.

## Non-goals

- Notes for `testing` pushes.
- Links, "Try it" buttons, images.
- Per-workspace filtering of entries.
- Notes for one platform only (Android vs web).
- Versioned Docker image tags (B-098).
- A one-off entry announcing this feature.

## Open questions

- None. Resolved 2026-12-21: the dev-workflow change gets its own spec
  in the dev-workflow repo, including a `.workflow.toml` setting for the
  versioning a repo uses; the root `package.json` version becomes
  `0.1.0`, and the release that ships this feature is `0.1.0`.

## Tasks

- [x] Shared: `whatsNew.ts` (empty) and `unseenEntries` with tests
  (WHATS-NEW-9 to -12, uniqueness check).
- [x] Shared/backend: `whatsNewSeen` preference and validation; test.
- [x] Frontend: card on the home page (hidden during a brew), Settings →
  What's new page, app version from `package.json`.
- [x] Docs: CLAUDE.md rule 11, `docs/testing-checklist.md` merge steps,
  `docs/glossary.md` "Release", `docs/api/auth.md` §1 preference.
- [x] Root `package.json` version `1.0.0` to `0.1.0`.
- [x] Not here: dev-workflow spec (versioning setting, release-notes file,
  `release-promote` drafting step), in its own chat in that repo.
