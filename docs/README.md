# barista-assistant — Technical Overview (Agent Reference Draft)

> This file is maintained by agents as a factual reference for when the author
> writes or updates the human-owned root `README.md`.

## What It Does
The workspace setup API lets owners add starter brewers, recipes, and a grinder to their workspace. See [workspace setup](api/workspaces.md#post-apiworkspacesworkspaceidsetup).

Settings → Containers records the empty weights of containers used to store coffee beans. The list is included in workspace backups and can be imported or exported on its own. Beans can use one of those containers, and owners can set which containers the workspace uses by default. See [Containers](api/containers.md). **Do inventory** on the Beans page counts the beans that aren't archived in a list or one at a time. **Finish** saves the round, and **Weigh…** on a bean counts just that bean; each bean shows when it was last counted (see [Beans](api/beans.md), "Inventory count").

## Architecture at a Glance
See [architecture.md](architecture.md) and [glossary.md](glossary.md).

## Running Locally
*(Exact commands, required environment variables, and ports.)*

## Deployment
*(Container/service steps and required volumes or secrets.)*
