# Unreleased Changes (Agent Reference Draft)

> Agents append user-visible changes here during PRs and `testing` promotions so
> the author can write the public root `CHANGELOG.md` in their own voice.

## Unreleased

- (2026-12-28) With **Start on first pour** on, the timer's main button for a filter brew is now **Tare & wait for first pour**: it tares the scale, then the clock starts when you pour. While it waits, the button is **Start now**. **Tare** in the scale bar only tares and never leads to an automatic start. If the scale doesn't tare or the connection drops, the button is **Start brew**.
- (2026-12-28) On the timer, the clock can't start while prep steps are left: the main button is greyed out and counts them ("Prep 2/5 done"). **Skip all** beside it skips the rest. Before, Start skipped them without asking.
- (2026-12-28) When a Bluetooth scale is switched off or out of range, the scale bar says "Reconnecting…" for 8 seconds, then "Waiting for scale…", in grey instead of a red warning. If the scale is off when you start the clock, the timer and the log form look as they do without a scale until it's back.
- (2026-12-28) In Quick entry, **Grounds out** now also sets the dose, typed or filled in with **Use weight**, as it does on brew setup and the log form. Before, the brew was saved with the old dose.
- (2026-12-28) In Quick entry, pressing Enter on a button (such as Back or Full form) now presses that button. Before, it moved to the next step, or saved the brew on the last one.
- (2026-12-28) You can connect a Bluetooth scale: the Bookoo Themis Ultra, or the Themis Mini (untested). Turn it on for each device in **Settings → Brew setup → Bluetooth scale**; it needs Chrome or a similar browser on Android or a computer, not an iPhone or Firefox. The Brew page, Do inventory and the weighed steps of Quick entry then show the live weight, the battery and a **Tare** button, and **Use weight** fills in a weight box. The timer shows the weight and flow next to the step's target. **Finish & Save** fills in the water of a filter brew or the shot weight of an espresso, marked "From scale". **Start on first pour** (off by default) lets a pour start a filter brew's clock.
- (2026-12-27) After importing account settings, the reminder to re-enter tokens and URLs shows only if you imported notification channels. The × on the What's new card can't be pressed again while the dismissal is saving.
- (2026-12-26) Someone who has never seen a What's new card, including a new account, now gets the card with the newest release notes once, until they dismiss it. Before, the app marked those notes as seen and showed nothing.
- (2026-12-26) The first What's new entry, version 0.1.0, lists the changes since the last release, so the home page card and Settings → What's new show it.
- (2026-12-22) In workspace setup, each brewer's named recipes sit under a "Recipes for <brewer>" line, so they don't look like more brewers. **Export account settings** names the file after your account (`barista-account-<name>-<date>.json`), using your email before the @ if you have no name.
- (2026-12-22) **Settings → Account** has **Export account settings**, which downloads a file of your own settings, and **Import account settings**. After you pick a file, the import shows one checkbox per section in it, all ticked; each ticked section replaces yours. If the file's chat limits would delete some of your chats at the next hourly cleanup, the dialog says how many and needs **I understand** before the red **Import and delete** works; **Import** waits until that check is back (untick Chat limits if it fails). Imported notification channels show "Re-enter the token or URL, then turn it on." under Settings → Notifications.
- (2026-12-22) New account settings API: `GET /api/auth/me/settings/export` downloads your own preferences, AI prompt, learned preferences, research, chat limits and notification channels as one file, with every channel token and webhook URL that was set blank (an ntfy topic with no token stays without one). `POST /api/auth/me/settings/import` puts back the sections you pick; imported channels come back turned off until you re-enter the token or URL. A file from a newer app version, or with a setting this server doesn't know, changes nothing.
- (2026-12-22) Workspace backups now keep each member's added Insights charts, tab layout and research settings (own findings included). Restoring a backup gives you back your own charts and layout, with Explore charts pointing at the restored copy of their grinder. Your research comes back only if you have none yet; if you already have some, the restore keeps yours and says so. Other members' items stay in the file. Exports "By list" don't include them.
- (2026-12-22) After an update, the home page shows a **What's new** card with the release notes you haven't seen yet (up to 3 releases, with **See all** for more). Dismissing it hides it on every device. It doesn't show during a brew. People who already use the app don't see older notes.
- (2026-12-22) New **Settings → What's new** page shows the app's version and its release notes, newest first. There are no notes yet, so it says "No release notes yet." The app version is now `0.1.0`.
- (2026-12-21) Workspace setup offers named recipes under their brewers (for example the 4:6 method and James Hoffmann's V60, French press and AeroPress recipes). Ticking one also ticks its brewer. A new **Extras** step offers the Third Wave Water and SCA target water profiles and the Espresso drinks, Filter and Iced drink categories. Nothing is ticked by default, and the review lists everything you picked. Running setup again from Settings → Data shows them every time.
- (2026-12-15) The brew page's timer button now reads **Open timer**, **Open shot timer** or **Open stopwatch**, since it opens the timer screen and the timer has its own start.
- (2026-12-14) **Do inventory** on the Beans page shows every bean that isn't archived. Switch between **List** and **One at a time** during the same round. Weigh each one in its container (stock becomes the weight minus the container), mark it **Matches**, or skip it, then press **Finish** to save them all at once. Leaving first asks before throwing the entries away. **Weigh…** on a bean counts just that one. Each bean shows when it was last counted. Viewers don't see either.
- (2026-12-14) Beans can have a storage container. Owners can set defaults in Settings → Defaults, and members who edit beans can choose a container when they freeze, thaw, rest or make a bean active. Deleting a used container asks for confirmation and clears its assignments.
- (2026-12-14) Settings → Containers records the empty weights of jars, tins and bags. Owners and baristas can add, edit, archive, restore and delete containers. Workspace backups include the list.
- (2026-12-14) After you create a workspace, a short setup asks for your brewers and grinder and adds a starter recipe for each listed brewer. Every step can be skipped. Owners can run it again from Settings → Data → Add starter equipment and recipes.
- (2026-12-14) New workspaces start with an empty brewer list. Owners can install starter equipment and recipes through the workspace setup API.
- (2026-12-14) Settings → Preferences "Show resting beans in the brew picker" now hides all resting beans from your brew picker when turned off, while still setting the default for new resting beans.
- (2026-12-12) A recap summary or parameter suggestion deleted before the worker calls the AI gives back its budget units.
- (2026-12-10) Fixed: an AI request that finished or failed can no longer have its budget units given back if a later run of the same recap or chat summary gets stuck.
- (2026-12-09) Suggest parameters leaves the grind blank for a recipe with no saved starting grind that was never brewed on that grinder.
- (2026-12-09) Suggest parameters: a recipe without a saved starting grind now starts from your best brew of it on that grinder.
- (2026-12-09) Suggest parameters no longer takes the grind from a different recipe on the same brewer when the recipe has its own starting grind.
- (2026-12-09) **Use these values** on a parameter suggestion now fills in its grind after repeating a brew or starting from an AI chat proposal.
- (2026-12-09) The Quick entry pop-up shows the extraction yield on its TDS and Brix steps.
- (2026-12-09) A parameter suggestion, recap summary, chat reply or chat summary stuck for 10 minutes now shows as failed, and its AI budget units are given back. Failed suggestions have a **Try again** button, and a failed chat reply's **Retry** is now **Try again**.
- (2026-12-09) Saved AI request details from before private-text redaction are now deleted from the database. The analyses and suggestions themselves stay.
- (2026-12-08) Insights → Beans: Flavors by bean is now a chart card like the others, with a bar chart of one bean's top flavors and a Bean picker.
- (2026-12-07) Saved AI request details are shown and exported only when the worker recorded that private text was redacted. Older analysis and suggestion results stay in history.
- (2026-12-07) Chats and recap summaries can be requested when the SQL pool is busy. Photo cleanup preserves newly uploaded photos and photos added to a chat during cleanup.
- (2026-12-07) If Redis is slow to acknowledge an AI job, the server checks the job ID before refunding a charge or allowing an immediate retry.
- (2026-12-07) Recap AI summaries written automatically are now queued: a recap notification can arrive while its recap still shows "Writing the summary…".
- (2026-12-07) Resting-bean reminders can no longer be sent twice when two checks run at once.
- (2026-12-07) Your Year in Coffee now counts a brew made early on 1 January in time zones far ahead of UTC (such as UTC+14).
- (2026-12-07) Server database dumps are named to the second (`barista-db-YYYY-MM-DD-HHmmssZ.sql.gz`) and stop after `BACKUP_DUMP_TIMEOUT_MS` (default 30 minutes).
- (2026-12-07) `GET /health` also checks Redis; the frontend and worker containers have healthchecks.
- (2026-12-06) Initial project scaffold.
- (2026-12-06) Returning to an active brew on a phone restores the screen wake lock. Journal and recipe forms reload when you open a different record in the same tab.
- (2026-12-06) Viewers following edit links go to the corresponding read-only list. AI controls follow the active workspace, and pending results stay with the brew or chat that requested them.
- (2026-12-06) Journal and bean CSV filenames use the date on the device.
- (2026-12-05) Insights → Beans ranks logged flavors for each coffee using the page's filters.
- (2026-12-05) AI previews use no budget units. Chat summaries count toward the budget along with other AI requests.
- (2026-12-05) Chat photos are saved with their messages. Bean photo uploads accept raster images, and failed test notifications show a short error.
- (2026-12-05) Invite-only registration requires email verification before a new member can accept an invite.
