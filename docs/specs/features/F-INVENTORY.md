# F-INVENTORY: Inventory by weighing the container

Status: Approved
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
weight = the bean's remaining grams. **Round** = one open stock-taking pass
shared by the workspace.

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
  is an integer). Net < 0 is an error ("lighter than its container"), the
  bean is not saved. Net 0 is valid and counts.
- INVENTORY-11: **Do inventory** on the Beans page opens the inventory list:
  every bean not archived (active, resting, frozen). Each row shows: container
  (changeable there; this also saves it on the bean), gross input, net result,
  change from current stock, and a **Matches** button.
- INVENTORY-12: Saving a row with a gross weight sets the bean's
  `inventoryWeightGrams` to net and marks it counted. **Matches** marks it
  counted and leaves stock unchanged. A blank row changes nothing.
- INVENTORY-13: A **one at a time** mode steps through the same beans, with
  the same fields and result as the list.
- INVENTORY-14: One round can be open per workspace, shared by members, kept
  across days and devices. **Start round** opens it; **Finish round** closes
  it. A bean saved or marked Matches in the open round shows **Counted** with
  the time.
- INVENTORY-15: Finish is refused while any non-archived bean is uncounted in
  the round (count it or mark it Matches first). The error lists how many are
  left.
- INVENTORY-16: A bean created while a round is open (home roasts too) starts
  as counted. A bean archived during a round leaves it and doesn't block
  Finish. A bean counted at 0 g counts.
- INVENTORY-17: A brew logged after a bean was counted still subtracts from
  stock as usual; the bean stays counted.
- INVENTORY-18: Owners and baristas start, count and finish a round. Viewers
  see the Counted markers and can't count.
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
- Round: `workspaces.inventoryRoundStartedAt`, `inventoryRoundStartedBy`
  (nullable; both null = no open round).
- Routes (shape to confirm in the API doc): CRUD `/containers`;
  `POST /inventory/round` (start), `POST /inventory/round/finish`,
  `POST /beans/:id/count` body `{ containerId?, grossGrams? , matches? }`.
- Bean is counted in the open round when `lastCountedAt >=
  inventoryRoundStartedAt`.
- Backups and import: `containers` in `BACKUP_TABLES` (before `beans`) and a
  name `MATCH_KEYS` entry (rule 8). AI: classify `containerId` as never sent
  in `worker/tests/aiDetails.test.ts` (rule 9). Field registry entry
  `container` in `frontend/src/lib/fields.ts`.

## Examples

- Atmos jar (386 g) holds a bean; scale reads 1,000 g → net 614 g; stock
  was 650 g → row shows "−36 g".
- Scale reads 380 g with a 386 g container → error, not saved.
- Round open, you add a home-roast bean at 250 g → it shows Counted.

## Extensibility

- B-092 (one bean in several containers) would replace `beans.containerId`
  with a per-bean list; keep container logic in one helper.
- B-009 (Bluetooth scale) would fill the gross input.

## Security & safety

- Every route checks workspace membership and role (INVENTORY-3, -18);
  container and bean ids are scoped to the workspace so another workspace's
  container can't be attached.
- Containers weights validated server-side (positive, max 9999.99).
- Concurrent counters: last write wins per bean; Finish re-checks
  uncounted beans on the server.

## Non-goals

- One bean in several containers (B-092).
- History of counts or the gap between brews and the scale.
- Reading weight from a Bluetooth scale (B-009).

## Open questions

- **Bean with no container at weigh-in:** gross taken as net, or the row asks
  for a container first? Proposed: gross taken as net, with a note on the row.
- **Backups:** do the round's start/starter and each bean's `lastCountedAt`
  go into backups? Proposed: yes for `lastCountedAt` (a bean column), no for
  the open round (restore starts with none).
- **Starting a round when one is open:** proposed: Start is hidden while one
  is open (you continue it), so no confirm is needed. OK?
- **Viewers and the round:** confirmed they only see Counted markers; do they
  see the Do inventory button at all?

## Tasks

- [ ] Schema: `containers`, `beans.containerId`, `beans.lastCountedAt`,
  workspace default containers and round columns; migration; `docs/schema.md`.
- [ ] Backend: containers CRUD, round start/finish, count route; tests.
- [ ] Backup + list import + AI classification (rules 8, 9); tests.
- [ ] Frontend: Containers page, bean form picker + field registry, state
  dialogs, Defaults settings, Do inventory (list and one-at-a-time).
- [ ] API docs under `docs/api/`, glossary terms (container, inventory round).
