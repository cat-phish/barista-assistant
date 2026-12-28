# F-INVENTORY: Inventory by weighing the container

Status: Verified
Milestone: none

Backlog: B-090 (split stock is B-092, Bluetooth scale is B-009).

## Context

Today you set a bean's remaining grams (`beans.inventoryWeightGrams`) by
hand. The quickest real check is putting the bag or jar on a scale, but then
you subtract the container's weight in your head.

This feature adds a **containers** list (name + empty weight, shaped like
`vessels`, `docs/api/vessels.md` §3g). A bean can have a container. When you
weigh the bean in its container, the app sets the remaining grams to the
weight minus the container. An **inventory round** on the Beans page walks
through every bean so stock matches the scale.

Terms: **gross** = weight on the scale. **Net** = gross minus container
weight = the bean's remaining grams. **Round** = one stock-taking pass on the
Do inventory page, saved at Finish.

## Behavior

Containers list
- INVENTORY-1: A workspace has a list of containers. Each has `name`
  (trimmed, 1–100 chars, unique per workspace, case-insensitive) and
  `weightGrams` (decimal, 0 < w, up to 2 decimals, same column type as
  `vessels.weightGrams`). Example: "Fellow Atmos 1.2 L", 386.
- INVENTORY-2: Containers can be archived and unarchived. An archived
  container is not offered in pickers for new picks, but stays on beans that
  use it and still counts in weighing.
- INVENTORY-3: Owners and baristas create, edit, archive and delete
  containers; viewers read only. Settings has a Containers page like
  `VesselsView.vue`.
- INVENTORY-4: Deleting a container that beans use goes through
  `DeleteDialog.vue` (red button + "I understand" checkbox, CLAUDE.md rule 7);
  the beans' container is cleared. Deleting an unused one needs no checkbox.
  Archiving is the non-destructive alternative.

Bean's container
- INVENTORY-5: A bean has an optional `containerId`. The bean add/edit form
  shows a container picker, hideable under Settings → Fields (rule 6, key
  `container`).
- INVENTORY-6: The freeze, thaw, rest and make-active (unrest) dialogs each
  show a container picker, pre-filled with that state's default container
  (INVENTORY-8), changeable. Choosing one sets the bean's `containerId`.
  These dialogs never change stock.
- INVENTORY-7: Next bag (bean carry-over) sets the new bean's container to
  the new-bean default, or the resting / home-roast resting default if the
  bean starts resting. Container is not a carry-over key
  (`BEAN_CARRY_KEYS`).

Default containers
- INVENTORY-8: Workspace settings (Settings → Defaults, next to rest days)
  hold six optional default containers: `new`, `resting`, `homeRoastResting`
  (the bean a roast adds), `frozen`, `thawed`, `madeActive`. Owners set them.
  A new bean created without an explicit container gets the matching default.
- INVENTORY-9: Deleting or clearing a container that is a default clears
  that default.

Weighing and rounds
- INVENTORY-10: Net = round(gross − container weight) to whole grams (stock
  is an integer). With no container, net = round(gross) and the row says
  "no container: gross used as net". Net < 0 is an error ("lighter than its
  container"), and nothing is saved. Net 0 is valid and counts.
- INVENTORY-11: **Do inventory** on the Beans page opens the inventory list
  any time (no Start step): every bean not archived (active, resting,
  frozen). Each row shows: container (changeable there), gross input, net
  result, change from current stock, the bean's last counted date, a
  **Matches** button and a **Skip** button. A blank row is skipped.
- INVENTORY-12: **Finish** saves the whole round in one request. A row with
  a gross weight sets the bean's `inventoryWeightGrams` to net; a Matches
  row leaves stock unchanged; both set `lastCountedAt` to now and save the
  row's container on the bean. Skipped rows change nothing, so their
  `lastCountedAt` stays as it was. If any row is invalid (for example net
  < 0), nothing is saved and the error names the bean.
- INVENTORY-13: A **one at a time** mode steps through the same beans, with
  the same fields and result as the list.
- INVENTORY-14: A round lives only on the page, like a brew in progress on
  the timer. Nothing is saved before Finish. Leaving the page, reloading,
  or opening Beans again with an entry made asks first; confirming abandons
  the round and forgets every entry. No round is stored on the server, so
  there is nothing to resume on another device.
- INVENTORY-15: **Weigh** on a bean counts that one bean any time, with the
  same fields and result as a list row (container, gross, net, change,
  Matches), saved when you press Save.
- INVENTORY-16: Each bean shows its **last counted** date (`lastCountedAt`),
  or "never". Weighing sets it; Matches sets it; editing stock by hand on the
  bean form does not.
- INVENTORY-17: A brew logged after a bean was counted still subtracts from
  stock as usual; `lastCountedAt` is unchanged.
- INVENTORY-18: Owners and baristas count (Do inventory, Weigh). Viewers
  don't see Do inventory or Weigh, and the API refuses their counts; they
  see the last counted date like everyone else. Two members counting the
  same bean: last write wins.
- INVENTORY-19: A count only sets remaining grams. No weigh-in history is
  kept.

## Interfaces

Proposed; to be written into `docs/api/` (new `containers.md`, and
`beans.md`, `workspaces.md`, `backup.md`) in the implementing PR.

- Table `containers` (id, workspaceId, name, weightGrams decimal(6,2),
  archivedAt, createdAt; unique workspaceId+name), as `vessels`.
- `beans.containerId` (nullable FK, `ON DELETE SET NULL`);
  `beans.lastCountedAt` (nullable timestamp).
- Workspace settings: `defaultContainers` object with the six keys of
  INVENTORY-8, each a container id or null.
- No round table or columns: a round is page state (INVENTORY-14).
- Routes: CRUD `/containers`; `POST /inventory` body
  `{ counts: [{ beanId, containerId?, grossGrams? | matches: true }] }`,
  all or nothing in one transaction. Finish sends every counted row; Weigh
  sends one.
- Backups and import: `containers` in `BACKUP_TABLES` (before `beans`) and a
  name `MATCH_KEYS` entry (rule 8). AI: classify `containerId` as never sent
  in `worker/tests/aiDetails.test.ts` (rule 9). Field registry entry
  `container` in `frontend/src/lib/fields.ts`.

## Examples

- Atmos jar (386 g) holds a bean; scale reads 1,000 g → net 614 g; stock
  was 650 g → row shows "−36 g".
- Scale reads 380 g with a 386 g container → error, not saved.
- Round with three beans: one weighed, one Matches, one skipped → Finish
  saves two; the skipped bean keeps its stock and last counted date.

## Extensibility

- B-092 (one bean in several containers) would replace `beans.containerId`
  with a per-bean list; keep container logic in one helper.
- B-009 (Bluetooth scale) would fill the gross input.

## Security & safety

- Every route checks workspace membership and role (INVENTORY-3, -18);
  container and bean ids are scoped to the workspace so another workspace's
  container can't be attached.
- Containers weights validated server-side (positive, max 9999.99).
- Concurrent counters: last write wins per bean.

## Non-goals

- One bean in several containers (B-092).
- History of counts or the gap between brews and the scale.
- Reading weight from a Bluetooth scale (B-009).
  Amended 2026-12-27: F-BT-SCALE adds this. Do inventory has the scale bar
  (BT-SCALE-5), and **Use weight** fills in the gross weight there and in
  Weigh (BT-SCALE-17). What a count saves is unchanged.

## Open questions

Settled 2026-12-14:
- Bean with no container at weigh-in: gross taken as net, with a note on
  the row.
- Backups: `lastCountedAt` is a bean column and is backed up. There is no
  stored round.
- Rounds: page state like the brew timer, saved at Finish, abandoned with a
  warning, beans can be skipped (replaces the shared server round).
- Viewers: Do inventory and Weigh hidden.

## Tasks

- [x] Schema: `containers`, `beans.containerId`, `beans.lastCountedAt`,
  workspace default containers; migration; `docs/schema.md`.
- [x] Backend: containers CRUD, inventory count route; tests.
- [x] Backup + list import + AI classification (rules 8, 9); tests.
- [x] Frontend: Containers page, bean form picker + field registry, state
  dialogs, Defaults settings, Do inventory (list and one-at-a-time), Weigh one bean.
- [x] API docs under `docs/api/`, glossary terms (container, inventory round).
