# §3i. Containers

A container is a jar, tin or bag with a known empty weight. Settings →
Containers is available to workspace members. Owners and baristas can change
the list. Viewers can read it.

A container response has `id`, `name`, `weightGrams`, `archivedAt` and
`createdAt`. The name is trimmed and must be 1 to 100 characters. Names are
unique within a workspace regardless of case, including archived names.
`weightGrams` is a JSON number from 0.01 to 9999.99 with at most two decimal
places. Timestamps use ISO 8601. `archivedAt` is null for active containers.

All routes require authentication and are relative to
`/api/workspaces/:workspaceId/containers`.

| Method and path | Access | Body and response |
| --- | --- | --- |
| `GET /` | Any member | `200 { containers }` with active entries first, followed by archived entries, each ordered by name. |
| `POST /` | Owner or barista | Send `{ name, weightGrams }`. Returns `201 { container }`. |
| `PATCH /:containerId` | Owner or barista | Send at least one of `name`, `weightGrams` or `archived`. Returns `200 { container }`. Setting `archived: true` keeps an existing archive timestamp. Setting it to false clears the timestamp. |
| `GET /:containerId/usage` | Any member | Returns `200 { beanCount, defaultCount }` for the beans and workspace defaults using the container. |
| `DELETE /:containerId` | Owner or barista | Returns `204` with an empty body. If a bean or workspace default uses it, the route requires `?confirm=1` and clears those references in the same transaction. A delete that needs confirmation returns `409` without it. |

Invalid input returns `400`. A duplicate name returns `409`. Updates and
deletes return `404` for an ID outside the current workspace or an ID that
does not exist. See the [API conventions](README.md#0-conventions) for
workspace access errors.

[Workspace backups](backup.md) include active and archived containers.
Import by list matches existing containers by name, ignoring case. Archiving
keeps existing bean assignments. Pickers offer archived containers only
where they are already selected.
