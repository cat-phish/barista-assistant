# barista-assistant — Technical Overview (Agent Reference Draft)

> This file is maintained by agents as a factual reference for when the author
> writes or updates the human-owned root `README.md`.

## What It Does
The workspace setup API lets owners add starter brewers, recipes, and a grinder to their workspace. It can also add well-known named recipes credited to their authors, two starter water profiles and three drink categories. See [workspace setup](api/workspaces.md#post-apiworkspacesworkspaceidsetup).

After a release, each person sees a short What's new card once, and Settings → What's new lists every release. The notes are hand-approved entries in `shared/src/whatsNew.ts`.

Workspace backups carry each member's own Insights charts, layout and research. Settings → Account exports and imports a person's own settings (preferences, AI prompt, learned preferences, research, chat limits and notification channels, with tokens and webhook URLs left out). See [auth](api/auth.md) §1 and [backup](api/backup.md) §2b.

Settings → Containers records the empty weights of containers used to store coffee beans. The list is included in workspace backups and can be imported or exported on its own. Beans can use one of those containers, and owners can set which containers the workspace uses by default. See [Containers](api/containers.md). **Do inventory** on the Beans page counts the beans that aren't archived in a list or one at a time. **Finish** saves the round, and **Weigh…** on a bean counts just that bean; each bean shows when it was last counted (see [Beans](api/beans.md), "Inventory count").

Settings → Brew setup → Bluetooth scale lets the browser connect to a Bookoo scale, for one device at a time. It needs Web Bluetooth (Chrome or Edge on Android or a computer) and HTTPS. See [timer architecture](timer_architecture.md) §4.

A grinder can count in turns (such as a Kingrinder K6 or a 1Zpresso). Its settings are stored as total clicks from zero and are typed and shown the way its dial writes them ("2.42", "1.9.1"). A grinder's page can also look up its specs and typical settings on the web, learn how far it sits from those typical settings and how far you usually move the dial, shift its saved settings after its zero point moved (Recalibrate), and add new burrs as a grinder of their own. See [grinders](api/grinders.md).

**Easy mode** is a personal switch in Settings → Preferences, off by default. Brew setup then shows only the main choices, with the rest under **More options**, and an espresso can be measured by volume (1 ml counts as 1 g). **Finish** on the timer saves the brew at once, and **Try again** after a failed save never saves it twice. A short page then asks for stars and one-tap **quick tastes** such as "Too weak". Turning Easy mode off can convert your quick tastes to taste scores. It fills only blank scores on your own brews. See the [Easy mode spec](specs/features/F-EASY-MODE.md), [auth](api/auth.md) §1, [brew logs](api/brew-logs.md) §6 and [stats](api/stats.md).

## Architecture at a Glance
See [architecture.md](architecture.md) and [glossary.md](glossary.md).

## Running Locally
*(Exact commands, required environment variables, and ports.)*

## Deployment
*(Container/service steps and required volumes or secrets.)*
