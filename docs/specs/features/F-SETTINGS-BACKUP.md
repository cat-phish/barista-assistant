# F-SETTINGS-BACKUP: Back up every setting

Status: Verified
Milestone: none

Backlog: B-052.

## Context

A workspace backup (`docs/api/backup.md` §2b) leaves out what belongs to a
person. Restoring on a new server quietly resets it: units, theme,
reminders, notification channels, their own AI prompt, their Insights
charts.

This feature closes those gaps in two places, split by who a setting
belongs to:

- **Workspace backup:** each member's own items that only exist inside one
  workspace (`workspace_members.insightCharts`, `insightLayout`), plus
  their research settings and own findings (`users.research`).
- **Account settings export/import** (new, Settings → Account): what
  belongs to the account across every workspace (`users.preferences`,
  `users.aiPrompt`, `users.aiPreferences`, `users.research`,
  `users.chatLimits`, `notification_channels`).

Research is in both: it shapes the workspace's analyses, so a workspace
restore shouldn't lose it, and it belongs to the account, so the account
file carries it too.

A guard test makes sure a new setting can't be added without deciding
whether it's backed up, like `NOT_BACKED_UP` does for tables (CLAUDE.md
rule 8).

Terms: **restorer** = the signed-in person restoring a backup or importing
an account file. **Account file** = the file the account export writes.

## Behavior

Workspace backup: members' own items
- SETTINGS-BACKUP-1: A workspace backup holds a `members` block with one
  entry per member: their email, their `insightCharts` and
  `insightLayout` (as stored; `null` = none / as built), and their
  `research` (`users.research` as stored, own findings included; `null` =
  none). Every member's entry is written, as recaps carry every writer's
  rows (`brewedBy`).
- SETTINGS-BACKUP-2: Restoring (as a new workspace or into one) applies
  only the entry whose email matches the restorer: charts and layout to
  the restorer's own `workspace_members` row. Other entries stay in the
  file only.
- SETTINGS-BACKUP-2a: The matching entry's `research` is written to the
  restorer's account only when the restorer has none yet
  (`users.research` is `null`). Research is account-wide, the same in
  every workspace, so a restore never overwrites research the person
  already set. When the entry has research but the restorer's is kept,
  the restore result says so: "Your research settings were kept. The
  backup's research was not restored; use Import account settings to
  replace them." The account import (SETTINGS-BACKUP-11) is the way to
  replace it.
- SETTINGS-BACKUP-3: No entry matches the restorer's email: the restorer's
  charts and layout start empty (`null`). Nothing else changes.
- SETTINGS-BACKUP-4: The backup `version` goes up by one (6 to 7). A
  version 6 or older file has no `members` block and restores as if it
  were empty (SETTINGS-BACKUP-3). A newer version is refused as today.
- SETTINGS-BACKUP-5: Each entry's charts, layout and research are checked against
  their schemas like any JSON column (`JSON_SCHEMAS`). An invalid entry
  fails the restore with a path in the message, e.g.
  `backup.members[1].insightCharts: not valid`.
- SETTINGS-BACKUP-6: Exports and imports "By list" do not carry the
  `members` block.

Account settings export
- SETTINGS-BACKUP-7: Settings → Account has **Export account settings**.
  It downloads a JSON account file for the signed-in person only.
- SETTINGS-BACKUP-8: The account file has six sections: `preferences`
  (`users.preferences`), `aiPrompt` (`users.aiPrompt`), `aiPreferences`
  (learned preferences, `users.aiPreferences`, auth.md §1d), `research`
  (`users.research`, research.md §1f), `chatLimits` (own chat limits,
  `users.chatLimits`) and `notificationChannels` (each channel's `kind`,
  `enabled` and `config`).
- SETTINGS-BACKUP-9: In the account file every `SECRET_FIELDS` value of a
  channel's `config` is blank (`""`). The file never holds a working bot
  token or webhook URL.

Account settings import
- SETTINGS-BACKUP-10: Settings → Account has **Import account settings**.
  After a file is picked and checked, it shows one checkbox per section
  present in the file (Preferences, AI prompt, Learned preferences,
  Research, Chat limits, Notification channels), all ticked.
- SETTINGS-BACKUP-11: A ticked section replaces the person's current one.
  An unticked section is left as it is. Nothing is merged key by key.
- SETTINGS-BACKUP-12: Imported channels come back **disabled**, with their
  secret fields blank and a note on each: "Re-enter the token or URL,
  then turn it on." A kind that already exists is replaced (one channel
  per kind, `notification_channels_user_kind_unique`). An existing channel
  of a kind not in the file is kept as it is: importing channels never
  deletes one. (This is the one exception to "replaces" in
  SETTINGS-BACKUP-11.)
- SETTINGS-BACKUP-13: An account file from a newer app version, or with a
  preference key this server doesn't know, is refused with nothing
  changed, in the backup's style: `account.version: made by a newer
  version of the app; update this server first`.
- SETTINGS-BACKUP-14: Old recap preference keys are upgraded by the
  existing preferences migration (`shared/src/schema.ts`, stored
  preferences with old recap keys) before checking, so they're not
  "unknown".
- SETTINGS-BACKUP-15: The import is one transaction: a file that fails any
  check changes nothing.

Guard tests
- SETTINGS-BACKUP-16: A test fails when a `UserPreferences` key or a
  `users` column is not classified as backed up (account file, workspace
  backup or both) or left out on purpose. Today's `users` columns left
  out: `id`, `email`, `name` (set when you register), `passwordHash`,
  `sessionVersion`, `isAdmin`, `emailVerifiedAt`, `createdAt`, and the
  year song and chat avatar (`songMime`, `songBytes`, `songName`,
  `songUploadedAt`, `chatAvatarUploadedAt`: binary files, re-uploaded by
  hand).
- SETTINGS-BACKUP-17: A test fails when a `workspace_members` column is
  not classified as backed up (in the `members` block, or already carried
  elsewhere) or left out on purpose. Today: `role` and `chatEnabled` are
  left out (membership is about people, `backup.md` §2b), `insightCharts`
  and `insightLayout` are backed up.

Left out on purpose
- SETTINGS-BACKUP-18: `server_settings` (server-wide, belongs in a
  database dump) and Web Push subscriptions (tied to one device) are in
  neither file. `backup.md` §2b's "Not in a backup" list is updated to say
  where each personal item now lives.

## Interfaces

- Backup file, version 7:
  ```json
  {
    "format": "barista-backup",
    "version": 7,
    "workspace": { "...": "…" },
    "members": [
      { "email": "barista@example.com", "insightCharts": [], "insightLayout": null, "research": null }
    ],
    "tables": { "...": "…" }
  }
  ```
  `UPGRADES` in `backend/src/backupUpgrades.ts` gains a 6 to 7 step that adds
  `members: []`. The restore response gains `researchSkipped: boolean`
  (SETTINGS-BACKUP-2a), shown as a note by `RestoreBackup.vue`.
- Account file:
  ```json
  {
    "format": "barista-account",
    "version": 1,
    "exportedAt": "2026-12-21T08:00:00.000Z",
    "preferences": { "units": "metric" },
    "aiPrompt": null,
    "aiPreferences": null,
    "research": null,
    "chatLimits": null,
    "notificationChannels": [
      { "kind": "telegram", "enabled": true, "config": { "chatId": "123", "botToken": "" } }
    ]
  }
  ```
  A section left out of the file is not offered on import.
- Routes (proposed, documented in `docs/api/auth.md` §1):
  - `GET /api/auth/me/settings/export`: the account file.
  - `POST /api/auth/me/settings/import`: body `{ file, sections:
    ("preferences" | "aiPrompt" | "aiPreferences" | "research" |
    "chatLimits" | "notificationChannels")[] }`. Returns the
    new preferences and channel list. Errors: `400` invalid or unknown
    sections, `413` too large (same limit style as SEC-61), `429` rate
    limit.
- Classification lists for the guard tests (names proposed):
  `ACCOUNT_BACKED_UP` / `ACCOUNT_NOT_BACKED_UP` for preference keys and
  `users` columns,
  `MEMBER_COLUMNS_BACKED_UP` / `MEMBER_COLUMNS_NOT_BACKED_UP` for
  `workspace_members`.
- Frontend: two buttons and an import dialog in `SettingsAccountView.vue`.
- Docs: `docs/api/backup.md` §2b (members block, version 7, "Not in a
  backup"), `docs/api/auth.md` §1 (account export/import),
  `docs/api/research.md` §1f (no longer "not in workspace backups"),
  `docs/api/notifications.md` (imported channels come back disabled).

## Examples

Owner Ana and member Ben back up "Home bar". The file's `members` block has
both. Ana restores it on a new server: her charts, layout and research
(she has none there yet) come back; Ben's stay in the file. Ben later restores the same file into his own new
workspace: his come back, Ana's don't.

Ben exports his account settings. The file has his preferences, his AI
prompt and his Telegram channel with `botToken: ""`. On the new server he
imports with only Preferences and Notification channels ticked: his units
and reminders are set, his Telegram channel appears turned off with the
re-enter note, his Discord channel already set up there is kept, and his
AI prompt there stays as it was.

## Extensibility

- A new per-person setting is classified by the guard tests in the same
  change, as tables are by `NOT_BACKED_UP`.
- More account sections are new keys in the account
  file and new checkboxes on import, without a version bump while they're
  optional.

## Security & safety

- The account export only returns the signed-in person's own data.
- Channel secrets never leave the server in either file (SETTINGS-BACKUP-9),
  and imported channels can't send until the person re-enters the secret
  and turns them on.
- The `members` block exposes each member's charts and layout to whoever
  downloads the backup (owners). Owners can already see every member's
  data in their workspace, so charts and layouts add no new exposure.
- The `members` block also holds each member's own research findings,
  which today are hidden from other members (SEC-22, SEC-04). Writing
  them into a backup only owners can download follows the rule that an
  owner may see everything members do in their workspace. The redaction
  in saved requests and previews (SEC-22, SEC-03, SEC-04) stays as it is
  for other members. Own findings are text the person typed, never data
  from another workspace.
- Import is checked fully before writing, in one transaction, with the
  same size and rate limits as restores (SEC-61).

## Non-goals

- Backing up `server_settings`.
- Exporting or restoring channel secrets, encrypted or not.
- Restoring other members' personal items (they have no account in the new
  workspace).
- Account settings inside the workspace backup, except research
  (SETTINGS-BACKUP-1).

## Open questions

- None. Resolved 2026-12-21: research in both files (restore fills it
  only when empty, and says when it skips it); learned preferences and own chat limits in the account
  file; `name`, song and avatar left out; the guard test covers `users`
  columns; channel import adds or replaces by kind, never deletes.

## Tasks

- [x] Backend: `members` block in backup write and restore, version 7 and
  its upgrade step; tests for match, no match, old file, invalid entry,
  research filled only when empty, skipped research reported.
- [x] Backend: account export/import routes with secret blanking, section
  choice, version and unknown-key refusal; tests.
- [x] Guard tests for preference keys, `users` columns and
  `workspace_members` columns.
- [x] Frontend: export button and import dialog with section checkboxes in
  `SettingsAccountView.vue`; disabled-channel note in Settings →
  Notifications.
- [x] Docs: `docs/api/backup.md` §2b, `docs/api/auth.md` §1,
  `docs/api/research.md` §1f,
  `docs/api/notifications.md`.
