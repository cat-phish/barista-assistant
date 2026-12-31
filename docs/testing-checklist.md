# Testing checklist

What's on `testing` and still needs trying on the test server before it
goes to `main` (CLAUDE.md rule 11).

- **On each push of `testing`:** add a section at the bottom, headed with
  the date and the `dev` commit range, with one `- [ ]` item per
  user-visible change, written as what to try (where to go, what to do,
  what should happen). Backend-only or docs-only changes need no item. A
  push with no app code at all (only tests, test config, docs, hooks,
  scripts) needs no section; the pre-push hook lets it through.
  Each item ends with its commit and date, `(<sha>, YYYY-MM-DD)`, or
  `(<first>..<last>, YYYY-MM-DD)` when it took several; the date is its
  last commit's. Items go oldest first, by their first commit.
  - **Version and What's new (when pushing user-visible changes):** bump the
    root `package.json` `version` (minor for features, patch for fixes worth
    announcing; small follow-up fixes to something already on `testing` can
    skip a bump) and draft a matching entry at the top of
    `shared/src/whatsNew.ts` (one plain sentence per user-visible change,
    newest entry first). The user edits and approves the entry before it is
    committed on `dev` and pushed to `testing`. Entries are kept forever so
    earlier pushes are never lost when `testing` later merges into `main`.
- **While testing:** tick an item (`- [x]`) once it works. If it doesn't,
  leave it unticked with a note under it; the fix's own push adds a
  "retest" item.
- **Merging into `main`, part by part:** (the "Built: try in practice"
  section doesn't count here: its items are already on `main`.)
  `testing` is one straight line,
  so `main` can take it up to any commit. Find the oldest unticked item;
  the merge point is the commit just before its first commit. If that
  point falls inside a ticked item's range, move it back to just before
  that item's first commit too, so no feature goes half merged. Branch
  there (`git branch release <sha>`), push it and open the PR to `main`
  from it. After the merge, tag the merge commit on `main` with the semver
  version already in `package.json` at that commit
  (`git tag -a v<version> <merge sha> -m "..."`) and push the tag (`main`
  may skip intermediate version numbers when multiple `testing` pushes merge
  together, and `main` users automatically see all intermediate entries in
  What's new). Then delete the checklist items the merge carried, and any
  section left empty (git history keeps them). The old date tag
  (`2026.12.01`) stays as history. Never pick features out of the middle
  with cherry-pick.

<!-- Sections go below, oldest first. -->

## Built: try in practice (already on `main`)

Moved from the backlog: built and merged long ago, but not yet used for
real. These are already on `main`, so they don't hold up a merge; tick
them once they've been tried, and fix what turns up on a branch off `dev`.

- [ ] Installed app on an Android phone and an iPhone: trust the CA from
      `http://<address>:42070/ca.crt` (fix the README steps where wrong);
      install it (name, icon, standalone window, portrait lock); with the
      server stopped, the app shell, public menu and seen bean photos
      still open; a rate-later reminder's link opens the installed app on
      Android (note it if Android only made a shortcut); a rebuild
      mid-brew applies only after Save or Cancel, and on its own with no
      brew running (hourly check in an open app); the session survives
      closing and reopening. (cccd49c..78c0ebf, 2026-10-30)
- [ ] Espresso dose and shot weight suggestions: run the eval on real
      shots (`npm run eval -w worker -- snapshot`, then `run --label
      after` and `compare baseline after`, llm-contract.md §9): the ratio
      changes when the grind is right but the cup is off, the grind when
      the shot ran fast or slow, sizes are sensible (about 0.5–1 g dose, a
      few grams of shot weight), never both or a dose the basket can't
      hold, and filter brews never get them. In the app: the suggestion
      card ("Dose +0.5 g", "Shot weight +4 g") and journal entry; Suggest
      parameters sets the shot's dose, ratio and target weight (an
      unweighed shot only gets the dose), with a recipe that differs from
      the analyzed brew, and Reset to recipe still works. Rate a few 👍/👎.
      Reword the espresso section in `worker/src/prompt.ts` if needed (bump
      `PROMPT_VERSION`). Open: should pre-infusion and profile become
      fields, and should the brew page say it changed the shot because of
      the suggestion? (4145dfb, 2026-10-23)
- [ ] AI chat, on a desktop and a phone, with both AI providers: formatted
      replies (tables, lists, code, links; HTML shown as text), streaming,
      reconnecting mid-reply, Retry on a failed reply; the attach picker
      (each tab, Brews filters, Select all and the `chatMaxAttachments`
      limit, unticking, folded chips, Charts under their own filters);
      photos picked, pasted and dropped, with the vision model; the phone
      drawer and full-screen layout; Settings → AI (attachment limit), AI
      chats (a person's and the server's limits), purging, export and
      import, and the workspace's and a member's on/off switches.
      (3336ffb..7376e32, 2026-11-01)
- [ ] Cold brew batches: log servings from a batch (journal entry and "In
      the fridge" on the Brew page), edit and delete them, a batch diluted
      in the jar, Batch finished asks for the concentrate made and Reopen
      undoes it, "≈ … left" / "Finished" on Journal cards, deleting a batch
      with servings asks for "I understand". In Insights and recaps, once a
      batch has servings only they count (each its share of the dose, on
      the day and under whoever logged it), and unmeasured volume uses the
      brewer's retention. Decide whether to keep the "In the fridge" card.
      (e87a84e..5353d13, 2026-11-09)
- [ ] Weekly and monthly recaps, after a testing period: the figures match
      the other Insights tabs for the same dates, the tiles are right (or
      something's missing: problems logged, grind changes, beans coming
      into their rest window), period navigation and Only my brews work,
      Settings → Recaps is clear; the banner shows when expected (not for
      an empty week) and opening, dismissing and the day limit clear it;
      the notification arrives once, on time in your time zone, with the
      right figures and a link to the right recap; the AI summary is right
      and worth reading, automatic mode is worth its tokens (`npm run eval
      -w worker -- recap`, llm-contract.md §9f), and decide whether its
      prompt should be editable. (ff90ffe..cbe9d7c, 2026-11-09)
- [ ] Grinder starting points: a general and per method/style starting
      point on the grinder form (style beats method beats general); a new
      recipe grinder row fills it in, brew setup falls back to it; "Can't
      grind for" hides the grinder from that method's pickers while
      whatever uses it keeps it. (aabfef1, 2026-11-20)

## 2026-12-01: `5f2d83c..edceb31` (recent features only)

The security work and older changes on `testing` aren't listed.

- [ ] Timer: the recipe header goes once the brew starts, and the current
      step card takes its room. (34e2294, 2026-11-19)
- [ ] Recipe form and timer: step kettle setting, pour style and rate,
      notes before and after. (263344f..5d759b8, 2026-11-19)
- [ ] Settings → AI: a different model, key and provider per feature
      (analysis, suggest, chat, writing, label, web), workspace and
      server. (35d5c44, 2026-11-26)
- [ ] Repeat a brew: a repeat restores the brew's targets, not what was
      poured. (36f6d45, 2026-11-26)
- [ ] Repeat a brew: only your own brews; Pick a brew filters by recipe
      and brewer. (ea37f6d, 2026-11-26)
- [ ] Weekly recaps: after changing the week start, the old week's
      summary shows until this week's is written. (68b113d, 2026-11-26)
- [ ] Suggest parameters: best match, bean history and Only mine.
      (5dfd1e0, 2026-11-28)
- [ ] Brew page on a phone: vertical swipes over the scale slider scroll
      the page. (6a3f961, 2026-11-28)
- [ ] Insights: Add to chat on chart cards gathers them in a tray across
      tabs, and they attach to a chat. (1822ff6, 2026-11-30)
- [ ] Default vessel: set on a recipe and a brewer; a new brew picks
      repeat > recipe > brewer > remembered. (0de65f6, 2026-11-30)
- [ ] Experiments tab: create one from a template, run it with a baseline
      and variations, blind-taste, finish, and see results across
      finished runs. Experiment cups stay out of the Journal's brews and
      recaps count them apart. (9aa0baf..f4f73f1, 2026-11-30)
- [ ] Experiments with an AI model set: the AI parts work; with no model
      they're hidden. (0cebdb8, 2026-11-30)
- [ ] Suggest parameters: the ratio advice says which way to move for
      more or less body. (edceb31, 2026-12-01)

## 2026-12-02: `edceb31..0b2d94f`

- [ ] Settings → AI chats, "Who answers": give the chat a name and a
      picture; replies, the typing label and the Markdown export use them,
      and another member doesn't see your picture. (c5f2e00, 2026-12-02)
- [ ] Repeat a brew → Pick a brew: filters go brewer, recipe, bean;
      recipes are grouped by brewer, picking a recipe sets its brewer.
      (0b2d94f, 2026-12-02)

## 2026-12-02: `023c4a3..27e3d2d`

- [ ] Recipes: set "Variant of" on a recipe (or Duplicate one); sorted by
      name, variants nest under their parent, other sorts say "variant
      of …"; deleting a parent moves its variants up. A list export of a
      variant brings its parent. (106a252, 2026-12-02)
- [ ] AI chat with a name set (Settings → AI chats): the name shows above
      each reply and in the empty chat's heading; with none set, nothing
      changes. (27e3d2d, 2026-12-02)

## 2026-12-02: `1288589..0186e57`

- [ ] Brews use up bean stock: log a brew and the bean's stock drops by
      the dose (or the beans-in weight when weighed); edit the dose or move
      it to another bean and both follow; delete it and the grams come
      back. (0186e57, 2026-12-02)
- [ ] Home roasting on, Settings → Defaults → "Roasted coffee low at (g)":
      a brew that takes your home roasts below it sends one "Roasted coffee
      running low" notice to whoever logged it; blank sends none.
      (0186e57, 2026-12-02)

## 2026-12-02: `a192922..9fe20c0`

- [ ] Settings → Brew setup → Quick entry: tick and order fields; brew
      with the timer and press Finish: the pop-up asks for each one,
      prefilled, with its −/+ buttons, then Save brew saves it; Full form
      keeps what was typed. No fields ticked: straight to the log form.
      (e727d9c, d21b9b7, 2026-12-02)
- [ ] Edit a brewer, then a recipe on it: "Quick entry for this …" gives
      it its own list; a brew with that recipe asks the recipe's list,
      else the brewer's, else yours. (c2c4c9d, 2026-12-02)
- [ ] On a phone, the quick entry pop-up sits at the top and its buttons
      stay above the keyboard. (9fe20c0, 2026-12-02)

## 2026-12-02: `32bd5de..cc7daea`

- [ ] As a viewer: Insights → Recap links "The bar's 2026 in coffee"
      and the slides show everyone's brews with no Only my brews box.
      Owner turns off Settings → Defaults → "Viewers see the bar's year":
      the link goes and the slides say it isn't shared. (bcd5a8e, 2026-12-02)
- [ ] From 7 December, a viewer's brew page shows "The bar's 2026 in
      coffee is ready." and on 7 December they get the push; neither
      with the switch off. (cc7daea, 2026-12-02)

## 2026-12-02: `dbd82e1..08e62e5`

- [ ] With an AI model set, analyze a cold brew batch that has servings:
      the reply can draw on the glasses (their dilution, ratings and
      notes), and "Preview what's sent" shows `servings` on the brew.
      Settings → AI → Cold brew servings off: they're no longer sent.
      (f62d114, 2026-12-02)

## 2026-12-02: `de3ae85..0433040`

Test tooling only (`npm test` type-checks the frontend tests too): nothing
to try on the test server.

## 2026-12-02: `c2f151f..f00fbd1`

- [ ] Roasting → Green coffee: edit one and set a **Received date**. It
      saves, and the list shows "Received <date>" after the supplier and
      price. A date before the purchase date, or in the future, is refused.
      Settings → Fields → hide Received date: the input goes away.
      (953f007, 2026-12-02)

## 2026-12-03: `7c6d22d..6c8b08b`

- [ ] Brew with quick entry on and Yield as a step, on a recipe or brewer
      with a default vessel: after Finish, the yield step shows **Weighed**
      set to that vessel, the title reads "Total weight (g)", and typing a
      weight shows "Yield <net> g" under it. Switch to Directly: the title
      goes back to Yield / Shot weight. Save: the brew has the vessel and
      net yield. Settings → Fields → hide Vessel: the picker goes away.
      Buttons: Back top left (greyed on the first step), Next / Save brew
      top right, Full form full width below. (6c8b08b, 2026-12-03)

## 2026-12-04: `522df70..23db866`

- [x] Save a brew with "Rate later" (or unrated) and open it from the
      notification or Journal: the inline "Rate this brew" form shows the
      five 1–5 taste attributes (Sweetness, Acidity, Body, Bitterness,
      Clarity) alongside the star rating, flavor wheel and notes. Save:
      the taste attributes are stored and shown in the brew's details card.
      Settings → Fields → hide Taste attributes: they go away on normal
      brews, but stay shown on experiment cups or if already scored.
      (23db866, 2026-12-04)

## 2026-12-08: `52e7362..73f32d1`

- [ ] Insights → Beans → Flavors by bean: log the same flavor on two brews of one bean and a different flavor on one of them. The two-brew flavor comes first. Narrow the date range or change Only mine and confirm the counts follow the visible brews. (14b2c4a, 2026-12-05)
- [ ] In a workspace with an AI budget, use Preview what's sent before requesting an analysis or reading a bean label. The preview uses zero units, and a valid request uses its configured units. In AI Chat, write a summary and check that it uses units too. (183cca2, 2026-12-05)
- [ ] In AI Chat, send a photo with a prompt and reopen the chat while the reply is streaming. The picture stays attached to the message and the reply resumes. (5df5579, 2026-12-05)
- [ ] In notification settings, send a test notification to each configured destination. Working destinations deliver the message and an unreachable webhook gets a short error. (2a44e63, 2026-12-05)
- [ ] Upload a JPEG or PNG as a bean photo and open the saved bean. The picture loads. Try an SVG copy and confirm the form reports a format error. (2a44e63, 2026-12-05)
- [ ] On an invite-only test instance with email verification configured, accept an invite with an unverified address. Confirm the verification email and then sign in to the invited workspace. (2a44e63, 2026-12-05)
- [ ] On a phone, start a brew timer, switch to another app, then come back. The timer keeps counting and the screen stays awake again. (e7da633, 2026-12-06)
- [ ] Open two different journal entries one after the other. Rate this brew starts with the second entry's notes and ratings. Clear a note and save, then reopen to confirm the field is empty. Open two recipe edit links in the same tab and confirm the form loads the current recipe. (e7da633, 2026-12-06)
- [ ] As a viewer, follow an edit link for a grinder or experiment. The corresponding read-only list opens. Switch between two workspaces with different AI settings and confirm the AI controls follow the active workspace. (e7da633, 2026-12-06)
- [ ] With analysis, suggestions, or a chat summary pending, open a different entry or chat. The result only appears for the record that requested it. Change the Insights filters, then switch workspaces and confirm each workspace keeps its own settings. (e7da633, 2026-12-06)
- [ ] In dark mode, open a confirmation dialog and the chat attachment picker. Text and buttons remain readable. Open a bean, a recipe, and the Journal in a workspace without an AI model and check that AI-only controls and labels disappear. (e7da633, 2026-12-06)
- [ ] In Settings → Data, download a Journal or Beans CSV near a UTC date boundary. Its filename uses the date displayed on the device. (e7da633, 2026-12-06)
- [ ] Start the test stack with the release Compose file. Frontend, backend, and worker become healthy and the app opens. If Redis is unavailable on that instance, the backend health check fails and recovers after Redis returns. (0cc9d0f..3efb6b6, 2026-12-07)
- [ ] With automatic recap summaries and notifications enabled, open a weekly or monthly recap from its notification. If the push arrives while the summary is queued, the recap shows “Writing the summary…” and the summary appears when the job finishes. (3efb6b6, 2026-12-07)
- [ ] Enable resting-bean notifications and set a test bean to enter its rest window. Confirm one notice arrives, including when the worker restarts around the scheduled check. (3efb6b6, 2026-12-07)
- [ ] In a UTC+14 test workspace with a brew logged early on January 1 local time, compare the frozen Your Year in Coffee with the Yearly recap. Both include that brew in the new year. (3efb6b6, 2026-12-07)
- [ ] In Settings → Server → Backups, choose Back up now. Confirm the new dump's UTC filename includes seconds. Use Download if enabled, or check the backup folder. (3efb6b6, 2026-12-07)
- [ ] With two workspace members, open older analyses and suggestions, including any restored from a backup. The results are still readable. Saved request details and exports omit older requests whose redaction could not be verified. A fresh result shows its redacted request without the other member's private preferences or custom prompt text. (1dc6eee, 2026-12-08)
- [ ] From separate test sessions, send AI Chat messages and request a recap summary while the workspace is busy. Each request finishes or reports its own error, and the app stays responsive. A summary already pending uses no additional units. (1dc6eee, 2026-12-08)
- [ ] Upload a bean photo and send a chat photo while restarting the backend on the test instance. After the restart, reopen the saved bean and chat message. Both committed photos are still available. (1dc6eee, 2026-12-08)
- [ ] If reading a bean label reports an unavailable queue on the test instance, check the job and the usage entry. While acceptance is unknown, a retry reports that the request is busy. A late accepted job keeps one charge, and a confirmed enqueue rejection is refunded. (1dc6eee, 2026-12-08)

- [ ] Insights → Beans → Flavors by bean: with flavors logged on two
      beans, the chart opens on the bean with the most flavor picks and
      shows up to 10 flavors ranked by brew count. Switch beans and check
      that the bars change and the table lists flavors for both beans.
      Narrow the date range or toggle Only mine and check that the
      counts follow the matching brews. With no matching flavor picks,
      the card shows its empty message. (73f32d1, 2026-12-08)

## 2026-12-09: `0735793..38d3497`

- [ ] Ask for a parameter suggestion, a recap summary, an AI chat reply and
      a chat summary, restarting the worker while one is pending. After 10
      minutes it shows as failed and its AI budget units come back. A failed
      suggestion or chat reply has a Try again button that works.
      (0735793..74fa7bf, 2026-12-09)
- [ ] Open an analysis and a suggestion from before 2026-12-07. The results
      still show; their saved request details are gone. (ea68da2, 2026-12-09)
- [ ] Open the Quick entry pop-up on a brew with a dose and yield, then
      enter TDS or Brix. The extraction yield shows under it and matches the
      brew form. (13d812a, 2026-12-09)
- [ ] Repeat a brew, ask Suggest parameters, then tap Use these values on a
      route with a different grind. The grind field takes the suggested
      value. (b30b14d, 2026-12-09)
- [ ] Pick a bean never brewed with Soup (100 ml) but brewed with Zuppa Lunga
      on the Rapid Brewer, and ask Suggest parameters for Soup. The grind
      starts near the Soup recipe's 65, not near the Zuppa Lunga grind.
      (babe47f, 2026-12-09)

## 2026-12-09: `562bd69..66c6ce6`

- [ ] Take a recipe with no saved grind setting for your grinder that you've
      brewed with one coffee, and ask Suggest parameters for a different
      coffee. The grind starts near what you used on that recipe, not on
      another recipe. (f7037bb, 2026-12-09)
- [ ] Make a new recipe without a grind setting and ask Suggest parameters
      before ever brewing it. The suggestion has no grind number and says to
      dial it in by taste. (66c6ce6, 2026-12-09)

## 2026-12-09: `6bbdc88..ba8de57`

- [ ] Update the stack on Unraid (pull and `up`). It starts even if Docker
      fails Redis's first healthchecks with "OCI runtime exec failed", and
      Redis shows healthy within 2 minutes. (ba8de57, 2026-12-09)

## 2026-12-14: `a62f484..c116463`

- [ ] Create a workspace and use its setup wizard to add brewers and a grinder. Confirm it offers a starter recipe for each brewer, allows each step to be skipped, and can be run again from Settings → Data. (e704593..60777ce, 2026-12-14)
- [ ] In Settings → Containers, add a container with an empty weight, then edit, archive, restore and delete it. Confirm deleting a container assigned to a bean asks for confirmation and clears the assignment. (f5fdde7, 2026-12-14)
- [ ] Assign a container to a bean, including when changing the bean's state, and set the workspace default container. Confirm the bean's container and defaults appear in the expected forms. (fb2949e, 2026-12-14)
- [ ] On Beans, use Do inventory in List and One at a time modes. Weigh beans in their containers, mark one as matching and skip another, then finish. Confirm stock updates only for weighed beans, last-counted dates appear, and a single-bean Weigh… works. (0ad017d..c116463, 2026-12-14)
- [ ] In Settings → Preferences, turn off Show resting beans in the brew picker. Confirm resting beans disappear from your picker while the preference for new resting beans still applies. (158485b, 2026-12-14)

## 2026-12-15: `0e1b931..e4dec94`

- [ ] On the Brew page, pick a bean and check the timer button reads Open timer (recipe with steps), Open shot timer (espresso) or Open stopwatch (no steps). Tap it and confirm the timer opens without starting until you press its own start. (e4dec94, 2026-12-15)

## 2026-12-22: `370b125..6a0c7e9`

- [ ] Create a workspace and go through its setup wizard. Under a brewer such as the V60, a "Recipes for <brewer>" line lists its named recipes, all unticked. Tick one and confirm its brewer gets ticked too. On the Extras step, tick a water profile and a drink category, then finish. The review lists them, and they appear under Setup → Water and in the drink categories. (3240630..638146b, 2026-12-21)
- [ ] With two workspace members who each added an Insights chart and changed the tab layout, download a workspace backup in Settings → Data and restore it into a test workspace. Each member gets back their own charts and layout. A member who already has research settings keeps theirs and the restore says so. (630c560..8cf101a, 2026-12-22)
- [ ] In Settings → Account, choose Export account settings. The file is named barista-account-<your name>-<date>.json, or uses your email before the @ if you have no name. Change a preference, then import the file and confirm the preference comes back. With Chat limits ticked and a file that would delete chats, the red Import and delete needs I understand. Imported notification channels come back turned off and ask for the token or URL again. (0b86a50..6a0c7e9, 2026-12-22)

## 2026-12-26: `b869e24`

- [ ] Open the home page. A What's new card shows Version 0.1.0 with its items. Dismiss it, reload, and confirm it stays gone, also on another device. Settings → What's new lists the same entry under version 0.1.0. (b869e24, 2026-12-26)

## 2026-12-26: `0edc643`

- [ ] Sign up a new test account, or clear a test account's What's new marker (remove `whatsNewSeen` from its preferences), and open the home page. The card shows only Version 0.1.0. Reload: it's still there. Dismiss it, reload, and confirm it stays gone. (0edc643, 2026-12-26)

## 2026-12-27: `df2149a`

- [ ] In Settings → Account, export your account settings, then import the file with Notification channels unticked: it says only "Imported." Import it again with Notification channels ticked, from an account that has one: the reminder to re-enter each token or URL shows, and the channel is off until you do. (df2149a, 2026-12-27)

## 2026-12-27: `6c45548..b5055a2`

- [ ] In Chrome on Android or a desktop, turn on Settings → Brew setup → Bluetooth scale, open Brew and tap Connect. Pick the Themis Ultra: the live weight and battery show, and stay while you open the timer (beside Cancel brew), Finish & Save, and move between pages. Compare the weight with the scale's own display, also below zero. (6c45548, 2026-12-27)
- [ ] Close the device chooser without picking: nothing changes and no error shows. With the scale connected to the Bookoo app, tap Connect: a message says to close that app, and Connect still works afterwards. (6c45548, 2026-12-27)
- [ ] While connected, turn the scale off: the weight goes away and the bar says Reconnecting…, with Connect beside it. Connect again, then turn the setting off: the scale disconnects and the Brew page looks as before. (6c45548, 2026-12-27)
- [ ] On an iPhone or in Firefox, Settings → Brew setup → Bluetooth scale is greyed out with "Not available on this device", and Brew shows no scale bar. (6c45548, 2026-12-27)
- [ ] In Settings → Brew setup → Quick entry, untick every field. Start a brew and tap Finish & Save: the log form shows and the brew saves. (b5055a2, 2026-12-27)

## 2026-12-27: `56e5c70`

- [ ] With the Themis Ultra connected and something on it, tap Tare: the weight goes to zero. Do the same on the timer page. Then put the scale in its automatic mode, let it run or finish, and tap Tare: after 2 seconds a message says the scale didn't tare, and it goes away at the next Tare. (56e5c70, 2026-12-27)
- [ ] Start a brew, then turn the scale off and on again, or walk out of range and back. The bar says Reconnecting…, the clock keeps running, and the weight comes back without a tap. Also try it with the phone's screen locked for a minute meanwhile. (56e5c70, 2026-12-27)
- [ ] Leave the Ultra connected and untouched for longer than its own standby time, with the app on screen: it stays on. Firmware before 4.0.1 may still sleep. (56e5c70, 2026-12-27)

## 2026-12-27: `f4ec1f3`

- [ ] With the scale connected, open Brew and pick a recipe. Weigh the beans and tap Use weight under Beans in, then weigh the grounds and tap it under Grounds out: both boxes fill in to 0.1 g, and Grounds out also sets the dose and changes the ratio. Water has no button there. Lift everything off: the buttons are greyed out at 0 g or less. (f4ec1f3, 2026-12-27)
- [ ] After Finish & Save, tap Use weight under Yield, first with Weighed set to Directly, then with a vessel chosen: the box takes the total weight and the vessel's weight is subtracted below it. Try it in Quick entry too, on the water, yield and grinder weights steps. (f4ec1f3, 2026-12-27)
- [ ] In Settings → Fields, hide the grinder weights. Dose now has Use weight, on Brew and on the log form. (f4ec1f3, 2026-12-27)
- [ ] With the scale connected, open a journal entry and edit it: the buttons are there, without a scale bar. Turn the Bluetooth scale setting off: they're gone everywhere. (f4ec1f3, 2026-12-27)

## 2026-12-27: `db361e3`

- [ ] With the Bluetooth scale setting on, open Beans, then Do inventory: the scale bar is above the list. Connect, put a bean on the scale in its container and tap Use weight under On the scale: the box fills in to 0.1 g and the net weight and change show below it. Try it in One at a time too. (db361e3, 2026-12-27)
- [ ] Mark a bean Matches or Skip: its Use weight button is greyed out, like its box. Unmark it and the button works again. (db361e3, 2026-12-27)
- [ ] With the scale still connected, choose Weigh… on one bean: Use weight is there, without a scale bar. Turn the Bluetooth scale setting off: the bar and the buttons are gone from both places. (db361e3, 2026-12-27)

## 2026-12-27: `0b81bf2`

- [ ] With the scale connected, start a filter brew whose recipe has pour targets. On the current step, the weight, target and flow show under the big line, like "142.3 / 150 g · 4.3 g/s". The weight changes colour from 10 g below the target (10% below for targets under 100 g) and again once it's over. The step never moves on because of the weight, and a wait step shows no target. (0b81bf2, 2026-12-27)
- [ ] Pull a shot with the scale connected, with a recipe that has steps and one without: the weight shows against the planned shot weight, the one set on brew setup. (0b81bf2, 2026-12-27)
- [ ] In Settings → Brew setup → Bluetooth scale, untick Colour the weight near the target: the weight on the timer keeps one colour. The setting is still off after a reload. (0b81bf2, 2026-12-27)
- [ ] With the Ultra in timing or ratio mode, start a brew: the scale's own timer goes back to zero and starts with the app's clock, after the start delay if there is one. Finish & Save stops it. Start another and tap Cancel brew: it stops too. (0b81bf2, 2026-12-27)
- [ ] Put the scale in another mode and start a brew: after 2 seconds a line above Finish & Save says to switch the scale to timing mode, and the brew carries on as normal. (0b81bf2, 2026-12-27)

## 2026-12-27: `e4304ae`

- [x] Retest: with the scale connected and left on, walk out of range until the bar says Reconnecting…, then come back with the app on screen. The weight comes back without a tap, within about half a minute, and still counts what's on the scale. (e4304ae, 2026-12-27)
  - Failed on a Pixel 7 Pro (Vanadium 159), 2026-12-27: still stuck until the phone is rebooted. B-110. Works since 6f054f6 (2026-12-28).

## 2026-12-28: `6f054f6`

- [ ] On the Pixel, connect the scale several times (turn the setting off and on between them, then Connect). It connects each time, though it can take up to about 45 seconds on Connecting… (B-110). (6f054f6, 2026-12-28)
- [x] Retest: with the scale connected, switch it off for 2 minutes in range, then on, with the app on screen and Bluetooth still on. While it's off, the bar says Reconnecting…, and after the first tries also to check the scale and Bluetooth. The weight comes back without a tap, usually within a minute. Then the same by walking out of range and back. (6f054f6, 2026-12-28)

## 2026-12-28: `18efc9a`

- [ ] With the scale connected, put the dripper on, tap Tare on the timer page and start a filter brew. Pour, let it settle, lift the dripper off, then tap Finish & Save: Water has the highest weight that held still, with "From scale" under it. Change the number: the note goes away. Try it with Water in Quick entry too. (18efc9a, 2026-12-28)
- [ ] Pull a shot into a cup tared on the scale, take the cup off, then tap Finish & Save: Shot weight is filled in with "From scale", and Weighed is set to Directly, also if a vessel was chosen before. (18efc9a, 2026-12-28)
- [ ] During a filter brew, press down on the dripper for a moment: the filled-in Water doesn't include it. In another brew, tap Tare while the clock runs: only what was poured after it counts. (18efc9a, 2026-12-28)
- [ ] Put the dripper on, open the timer without Tare or an empty scale first, brew and finish: Water keeps the recipe's amount and there's no note. (18efc9a, 2026-12-28)
- [ ] Save a brew with a filled-in Water, then repeat it: setup has the planned water, not the weight from the scale. (18efc9a, 2026-12-28)

## 2026-12-28: `5a131cc`

- [x] In Settings → Brew setup → Bluetooth scale, tick Start on first pour (off by default). Connect the scale, open a filter brew's timer, put the dripper with the coffee on and tap Tare: the line under the clock says it's waiting for the first pour. Pour: the clock starts by itself within the first few grams. (5a131cc, 2026-12-28)
- [ ] Open the timer again and put the dripper on without tapping Tare: the clock doesn't start. Tap Tare, leave it for longer than the phone's screen timeout: the screen stays on and the clock stays at 0:00. Start brew still works. (5a131cc, 2026-12-28)
      Changed by 8070ef4: use the main button, **Tare & wait for first pour**, instead of Tare. See that section below.
- [ ] With a start delay set for filter brews and a recipe with prep steps, tap Tare and pour: the clock starts at step 1 at once, without the countdown. (5a131cc, 2026-12-28)
      Changed by 6e80010 and 8070ef4: prep steps are done or skipped first, then the main button tares and waits.
- [ ] After Tare, switch the scale off: the waiting line goes away. Once it's back, pouring doesn't start the clock until you tap Tare again. Pull a shot with the setting on: only Start shot starts it. (5a131cc, 2026-12-28)
      Changed by 8070ef4: use the main button, **Tare & wait for first pour**, instead of Tare. See that section below.
- [ ] Try the scale on both the Galaxy Tab A (Chrome 111 or later) and the Pixel 7 Pro: connect, brew with Start on first pour, and check that the water filled in at Finish & Save matches the settled weight on the scale's own display. If it comes out too low or stays empty, the steady numbers (1 second within 0.3 g) need tuning. (5a131cc, 2026-12-28)
      Changed by 6fa9d71: Water is a whole number now, and its readings may differ by 0.5 g. See the section for that commit below.

## 2026-12-28: `4697411`

- [ ] In Settings → Brew setup → Quick entry, tick Yield, Water and the grinder weights. With the scale connected, brew and tap Finish & Save: those steps show the scale bar with the live weight. On the Yield step, put the empty cup or server on, tap Tare, pour the coffee in and tap Use weight: the box has the coffee's weight. The other steps, such as TDS, have no scale bar. (4697411, 2026-12-28)
- [ ] With a keyboard, in Quick entry, press Enter in a box: it moves to the next step. Tab to Back or Full form and press Enter: that button works, and nothing is saved. (4697411, 2026-12-28)

## 2026-12-28: `da2af82`

- [ ] In Settings → Brew setup → Quick entry, tick the grinder weights. Brew, tap Finish & Save, and on that step type a number in Grounds out, then tap Full form: Dose has the same number. With the scale connected, Use weight under Grounds out does the same. Save: the journal entry has that dose. (da2af82, 2026-12-28)

## 2026-12-28: `6e80010..8070ef4`

- [ ] With the scale connected, switch it off on brew setup: the scale bar says Reconnecting…, and after 8 seconds Waiting for scale…, in grey, with Connect beside it and no red text. During a brew it does the same and adds a grey line about checking the scale and Bluetooth. (6e80010, 2026-12-28)
- [ ] Switch the scale off, open the timer and tap Start brew: there's no "– / 150 g" on the step, and after Finish & Save no greyed-out Use weight buttons. Switch it on during another such brew: the weight shows once it's back. Switch it off in the middle of a brew: the weight reads "–". (6e80010, 2026-12-28)
- [ ] Open the timer of a recipe with prep steps, filter and espresso: the main button is greyed out and counts them ("Prep 2/5 done"). Start a timed prep step, then tap Skip all: its countdown stops without a beep, the card says Ready, and the main button works. (6e80010, 2026-12-28)
- [ ] Turn on Start on first pour (Settings → Brew setup → Bluetooth scale), set a start delay for filter brews, and connect the scale. On a filter brew's timer, put the dripper on and tap Tare & wait for first pour: the scale zeroes, the line under the clock says it's waiting, the button is Start now, and the screen stays on. Pour: the clock starts at once, without the countdown or a beep. In another brew, tap Start now instead. (8070ef4, 2026-12-28)
- [ ] With the same setting, tap only Tare in the scale bar and pour: the clock doesn't start. While it's waiting, tap Tare: the waiting ends. Switch the scale off while it's waiting: the button is Start brew, and once the scale is back it's Tare & wait for first pour again, without waiting by itself. (8070ef4, 2026-12-28)
- [ ] Put the scale in its automatic mode, so it can't tare, and tap Tare & wait for first pour: the message about the automatic mode shows and the button becomes Start brew. Back in a normal mode, tap Tare: the button is Tare & wait for first pour again. (8070ef4, 2026-12-28)

## 2026-12-28: `fc0c7c3`

- [ ] Edit a filter brewer: under Finish offset there's Start trigger, with Use default, Start button, Weight rises, Weight drops and Either. An espresso brewer has none. A filter recipe has the same field, a cold brew one doesn't. Choose one on each and save: it's still there when you open them again, and on a duplicate of the recipe. (fc0c7c3, 2026-12-28)
- [ ] With the scale connected, set the OXO's Start trigger to Weight drops and leave its recipe on Use default. The timer's button is Tare & wait for lift, whatever Start on first pour says in Settings. Set the recipe to Either: it's Tare & wait to start. Set it to Start button: it's Start brew. (fc0c7c3, 2026-12-28)
- [ ] On the OXO with Either, tap Tare & wait to start and lift the brewer: the clock starts at once and the timer shows Lifted. Pour the first half in the air and set the brewer down: the timer shows the weight you poured. Lift it again later in the brew: Lifted shows again. After Finish & Save, Water is the settled weight. (fc0c7c3, 2026-12-28)
- [ ] Check the 20 g lift threshold with the OXO: pressing or touching the brewer, swirling it and pouring never show Lifted or start the clock early, and every real lift does. Note the weights if one goes wrong. (fc0c7c3, 2026-12-28)
- [ ] Open the recipe form and edit its steps: add, insert, drag, move with the arrow keys and remove them, then save. It works as before, on a phone too (the step editor moved to its own file). (fc0c7c3, 2026-12-28)

## 2026-12-28: `6fa9d71..f1fba78`

- [ ] With the scale connected, put beans on and tap Use weight at once, while the number still moves: the button says Waiting for a steady weight…, then the box fills in. Tap it again with the scale still: it fills in at once. Keep nudging the scale after a tap: after 5 seconds a line says the weight isn't steady, and the box keeps its value. Type in the box while it waits: the waiting stops. (6fa9d71, 2026-12-28)
- [ ] Check the two tolerances with the floor movement the Bookoo picks up, walking around as you normally would: 0.5 g for Water and a filter yield, 0.3 g for the other boxes. Use weight should rarely have to give up. Note which box if it does. (6fa9d71, 2026-12-28)
- [ ] Finish & Save a filter brew: Water is a whole number. Pull a shot: Shot weight still has one decimal. On a filter yield with a vessel chosen, tap Use weight: the yield under the box is a whole number. (6fa9d71, 2026-12-28)
- [ ] On the log form of a filter brew with a vessel chosen, tap Weigh under the yield. Take everything off: the scale zeroes by itself and it asks for the vessel by name. Put it back with the coffee in it: the total and the yield fill in. Tap Weigh again, clear the scale before tapping it and use It's empty. Done closes it. (f1fba78, 2026-12-28)
- [ ] Tick Yield in Settings → Brew setup → Quick entry and do the same there with Weighed on Directly: put an empty mug on, pour, pause for a few seconds, and pour on. The box follows, and Next keeps the last weight. On a phone, the prompts and buttons fit without hiding Next. (f1fba78, 2026-12-28)
- [ ] During Weigh, switch the scale off: the steps close, the box keeps its value, and they don't start again when the scale is back. An espresso and the edit form of a journal entry have no Weigh button. (f1fba78, 2026-12-28)

## 2026-12-28: `a1df40b`

- [ ] Edit a recipe with prep steps: each one has Records, with Nothing, Beans in and Grounds out; other steps don't. Choose Beans in on two of them: the second says "Only one step can record Beans in" and the recipe doesn't save. Fix it and save: the choices are still there when you open it again, and on a duplicate. (a1df40b, 2026-12-28)
- [ ] With the scale connected, brew a recipe whose prep steps record Beans in, then Grounds out. Tare your cup, add the beans: the card reads "14.8 / 15 g" and the box fills in once the weight is steady. Lift the cup off: the box stays. Tap Done, grind, tare on the next card and weigh the grounds: it shows the grinder retention, and Done changes the dose under the recipe's name but not the pours. After Save, the journal entry has both weights. (a1df40b, 2026-12-28)
- [ ] On such a card, type a weight: the scale no longer changes it. Clear the box: it follows the scale again. Switch the scale off: the box keeps its value and you can type; once it's back, the box waits for a new zero. (a1df40b, 2026-12-28)
- [ ] On the Grounds out card, type more than the beans and tap Done: it says "More than the beans weighed in" and stays. Skip all goes on, with the weights from setup. Give the step a countdown: at 0 it beeps and waits for Done. (a1df40b, 2026-12-28)
- [ ] Hide Beans in / grounds out in Settings → Fields: these steps are plain prep steps without a box. (a1df40b, 2026-12-28)
- [ ] With coffee still on the scale, clear the box and type another weight, on a phone: the box refills almost at once, so the typed digits may land behind the scale's number. Then select all and type over it: that should work. Note it if clearing is too awkward to use. (a1df40b, 2026-12-28)
- [ ] On such a card, let the empty scale read zero, then put the empty cup on without taring: the box fills with the cup's weight. Tare and add the coffee: the box changes to the coffee's weight. Note it if the cup's weight is easy to keep by mistake with Done. (a1df40b, 2026-12-28)

## 2026-12-28: `737fd94`

- [ ] Open the timer for a filter brew, a flash chilled one and an espresso: above the cards are the recipe, the bean and the amounts, one line each ("15 g → 250 g · 1:16.7", with "+ 100 g ice" for flash chilled, "18 g → 36 g · 1:2" for the espresso). Change the dose or the water on setup first: the line has this brew's numbers. On a phone, a long recipe or bean name ends in "…" and the page is no longer than before. Note it if the text is too small to read at the scale. (737fd94, 2026-12-28)
- [ ] Weigh the grounds on a Grounds out prep step and tap Done: the amounts line has the new dose and ratio. (737fd94, 2026-12-28)
- [ ] Open Insights → Grinders: Grinder retention has a bar per grinder with its average in grams and the number of brews in brackets, and its table adds the percentage. Grind setting against retention has a dot per weighed brew, for the three most used grinders. In Explore, pick Grinder retention (g) against something else. (737fd94, 2026-12-28)
- [ ] Hide Beans in / grounds out in Settings → Fields: both charts and the Explore number go. Show it and hide the grind setting: only the second chart goes. (737fd94, 2026-12-28)

## 2026-12-28: `69bd4c9..2d2d64e`

- [ ] Edit a filter recipe: an empty Pour rate on a pour step reads "≈ 3.3" in grey for +100 g in 0:30, and changes with the weight and the time. Type 3: the line under it says it's too slow and needs at least 3.3 g/s, and the recipe still saves. Type 5: no line. A step of +45 g in 0:40 says "Looks like this time includes waiting". (69bd4c9, 2026-12-28)
- [ ] The step type Bloom is called Bloom pour in the recipe form, the recipe list and the timer, and the form says "Just the pour. Add a Wait step for the rest of the bloom." under its time. Your saved recipes still open and brew as before. (69bd4c9, 2026-12-28)
- [ ] Live numbers, with the scale connected: are whole grams and 0.5 g/s steps right for filter, or is a setting needed? Espresso, the scale bar and the prep cards still show tenths, and the water after Finish & Save is right. (2d2d64e, 2026-12-28)
  - The weight should show tenths. Fixed in 885e4c5; see the retest item in its section.
- [ ] The bigger readout on a filter pour: how it looks and reads on the brewing tablet and on a phone. The numbers are larger on the tablet. On a phone the page is no longer than before. Lift the brewer (start trigger Weight drops or Either) or switch the scale off: "Lifted" or "–" takes the numbers' place and the card doesn't jump. (2d2d64e, 2026-12-28)
- [ ] Rate colours on a step with a target rate: do 20% (green) and 40% (yellow, then red) feel right, and does the colour flicker? There's none in the pauses of a pulse pour, once the weight is reached, or while the brewer is lifted. (2d2d64e, 2026-12-28)
- [ ] In Settings → Brew setup → Bluetooth scale, the colour setting is called Colour the weight and pour rate and is still on or off as you left it. Off: neither number changes colour on the timer. (2d2d64e, 2026-12-28)
- [ ] Without the scale, a recipe step with a typed rate shows "~5 g/s" on the timer as before. Scale the batch up until that is too slow: the timer shows a faster one. With the scale, half a batch still has its target rate. (2d2d64e, 2026-12-28)

## 2026-12-28: `44c31ce`

- [ ] Before updating the server, make a workspace backup (Settings → Data): this update rewrites saved recipe steps and can't be undone. Afterwards, open a recipe that had a Pour temp on a wait, swirl, stir or press step: the number is now in Set kettle to, or gone if that step already had a kettle setting. Bloom, pour and Other steps are as they were. (44c31ce, 2026-12-28)
- [ ] Edit a filter recipe: only Bloom pour, Pour and Other have Pour temp, and every step has Set kettle to. Type a Pour temp on a pour, change its type to Wait and save: the temp isn't saved. On an espresso recipe, Soak and prep steps have no Pour temp, and the other steps do. (44c31ce, 2026-12-28)
- [ ] Restore the backup from the first item, or import its recipes By list: the steps look the same as in the updated workspace. (44c31ce, 2026-12-28)

## 2026-12-29: `933300c`

- [ ] Before updating the server, make a workspace backup (Settings → Data): this update rewrites saved recipe steps again and can't be undone. Before the update, note a recipe with "Step temps follow the brew's water temp" ticked. Afterwards its temperatures have a sign ("−9") with the same temperature as before under them ("= 85 °C"). A recipe without the tick still has plain numbers. (933300c, 2026-12-29)
- [ ] Edit a recipe with a water temp of 92. Type -6 as a bloom's Pour temp, on a phone too (the keyboard has a minus sign): "= 86 °C" shows under it. Change the water temp to 89: it says "= 83 °C". Clear the water temp: the step says "Enter the recipe's water temp first" and the recipe doesn't save. (933300c, 2026-12-29)
- [ ] In a recipe with plain step temperatures, tap Make step temps follow the target: they become signed numbers with the same results, and the link goes. Leave without saving: the recipe hasn't changed. (933300c, 2026-12-29)
- [ ] Brew that recipe with a bloom of −6, a last pour of 80, and a prep step with a signed Set kettle to. On setup, raise the water temp by 2: it says "Step temps +2 °C" and has no checkbox. On the timer the bloom and the prep step's kettle are 2 degrees higher, and the last pour is still 80 °C. (933300c, 2026-12-29)
- [ ] With °F in Settings, type -6 in a step, save and open the recipe again: it still says −6. (933300c, 2026-12-29)
- [ ] In AI chat, attach a recipe with a following bloom and ask for a cooler version. Open the proposal: the bloom still has a sign, and the temperature under it is the proposed one. (933300c, 2026-12-29)
- [ ] Restore a backup made before the update, or import its recipes By list: the steps look the same as in the updated workspace. (933300c, 2026-12-29)

## 2026-12-29: `885e4c5`

- [ ] Retest: with the scale connected, brew a filter recipe. The weight shows tenths ("142.3 / 150 g"), the pour rate still goes in steps of 0.5 g/s, and the weight turns red only once it is a gram over. The water after Finish & Save is right. (885e4c5, 2026-12-29)
- [ ] In the same brew, pour a second or two past the end of a pour step: the big weight and that pour's target stay on screen through the wait, until the next pour brings its own, and through the drawdown after the last step. (885e4c5, 2026-12-29)
- [ ] On the brewing tablet and on a phone, watch the weight while the steps change: it stays in the same place. The Previous card is one line, with long text cut off by "…", and a step's "before" note is under the numbers. (885e4c5, 2026-12-29)

## 2026-12-30: `8d731ca`

- [ ] Add a grinder with **Dial style** Turns, numbers and clicks, 10 numbers of 3 clicks, and tick the backwards checkbox: it says "30 clicks per turn" and "1.0.0, 1.0.1, 1.0.2, 1.9.0, 1.9.1". Check that against a 1Zpresso JX, turning it coarser. Type a range and a starting point on a phone, with a dot or a comma: the line under each says what was read, and "1.9.3" says "Clicks go from 0 to 2". Save and open it again: the settings are as typed, and the grinder list shows the range the same way. (8d731ca, 2026-12-30)
- [ ] Change that grinder to Turns and clicks with 30 clicks per turn: a starting point of 1.9.1 now reads 1.04, and it saves. (8d731ca, 2026-12-30)

## 2026-12-30: `706a859`

- [ ] On a grinder with **Dial style** Turns and clicks, 60 clicks per turn (a K6), set up a brew and type 2.4 as the grind setting: the line under it says "2 turns, 4 clicks", and 2.75 says "Clicks go from 0 to 59". Type 2,42 with a comma on a phone, log the brew and open Edit: the box says 2.42. (The Journal itself still shows 162 for now.) Set up the same recipe again: "Last time with K6" and the box say 2.42. (706a859, 2026-12-30)
- [ ] On the log form and in Quick entry with the grind setting's −/+ buttons on, a K6 has only −1 and +1, and + on 2.59 gives 3.00. A plain number grinder still has −1, −5, +5 and +1. (706a859, 2026-12-30)
- [ ] Edit that brew and pick a plain number grinder: the grind setting empties. Pick the K6 again: 2.42 is back. (706a859, 2026-12-30)
- [ ] Repeat a K6 brew, use a suggestion for it and open a brew proposal from AI chat: each fills in the setting as the dial shows it. On a 1Zpresso (Turns, numbers and clicks) do one of these too: all three parts are there, like 1.9.0. (706a859, 2026-12-30)

## 2026-12-30: `370d8c6`

- [ ] In a recipe, add a grind starting point for a K6 (Turns and clicks, 60 clicks per turn) and type 2,42 on a phone: the line under the row says "2 turns, 42 clicks", and 2.75 says "Clicks go from 0 to 59" and doesn't save. Save it and open the recipe's row in the list: it says "Grind ≈ 2.42 on K6". Open the recipe again: the box says 2.42. (370d8c6, 2026-12-30)
- [ ] In that row, pick another grinder: the box empties, or shows that grinder's own starting point. Pick the K6 again: 2.42 is back. Between two plain number grinders the setting stays. (370d8c6, 2026-12-30)
- [ ] Start a **Grind** experiment on the K6 with base grind 2.00: its page says "grind 2.00 on K6", and brewing the "one step finer" option fills in 1.59 (or further, by the grinder's Usual adjustment in clicks). Once brewed, the cup shows its grind the same way. **Make a variation** fills in 2.00 again. (370d8c6, 2026-12-30)

## 2026-12-30: `a376831`

- [ ] Log a brew on a K6 (Turns and clicks, 60 clicks per turn) at 2.42. The Journal list, the brew's own page, "Pick a brew…" under Repeat, and the attach picker in AI chat all say 2.42. A brew on a plain number grinder looks as before. (a376831, 2026-12-30)
- [ ] Rate that brew and start a new one with the same bean and recipe: the line above Suggest parameters says "best 4.5★ at 2.42 (K6)". (a376831, 2026-12-30)
- [ ] Insights → Grinders, with only the K6 used: **Grind setting against rating** has labels like 2.30 and 2.40, tapping a point says 2.42, and the table says "2.42 (162 clicks)". With a plain number grinder in the same chart, the axis says "clicks from zero on a dial with turns", and tapping a K6 point still says 2.42. (a376831, 2026-12-30)
- [ ] Insights → Explore: put Grind setting on either side and pick the K6, then a plain number grinder. The K6 has its dial's labels, the other one plain numbers. Compare Recipe with Grind setting: the averages are whole clicks. (a376831, 2026-12-30)
- [ ] In AI chat, get a brew proposal for the K6: the card says "Grind 2.42 on K6", also after Dismiss and Undo. (a376831, 2026-12-30)
- [ ] Settings → Data, export the journal as CSV: Grind setting says 162. (a376831, 2026-12-30)

## 2026-12-30: `f67b3a7`

- [ ] Make a workspace backup first (Settings → Data): converting can't be undone. Then edit your own 1Zpresso JX, choose **Dial style** Turns, numbers and clicks with 10 numbers of 3 clicks, tick the backwards checkbox and save. The dialog shows some of your settings before and after ("1.9 → 1.9.0 (33 clicks)") and how many brews, recipes and starting points it covers. **Convert and save** works only after **I understand**. Afterwards the Journal, a recipe and the brew page show those settings in the dial's style. (f67b3a7, 2026-12-30)
- [ ] On a plain number grinder with brews at 2.42, 2.4 and 2.75, and a Usual adjustment, change to Turns and clicks with 60 clicks per turn and save. The dialog asks whether 2.4 means 40 clicks or 4, lists the 2.75 brew, and asks for the usual adjustment in clicks (it can stay empty). After converting, the Journal says "2.75 (old setting)", and editing that brew asks for a setting the dial can read. (f67b3a7, 2026-12-30)
- [ ] Change that grinder back to Plain number: the dialog only keeps the total clicks ("2.42 → 162") and needs no checkbox. Then choose Turns and clicks again with **They're already total clicks**: 2.42 is back. (f67b3a7, 2026-12-30)
- [ ] On a K6 with a brew at 2.45, change Clicks per turn to 40 and save: with "Read old settings" the dialog lists that brew and can't be confirmed. Cancel changes nothing. (f67b3a7, 2026-12-30)
- [ ] As a barista, on a grinder with someone else's brews, change the dial: "Read old settings" says an owner has to do it. (f67b3a7, 2026-12-30)

## 2026-12-30: `947e8ee`

- [ ] On a K6 (Turns and clicks, 60 clicks per turn) with a few rated brews, use **Suggest parameters**: each route's grind is written like 2.42, and the text talks in changes ("4 clicks finer") without naming a setting. Open what was sent: the grinder has "settingUnit": "clicks from zero" and the brews have total clicks, like 162. (947e8ee, 2026-12-30)
- [ ] Analyze a brew on the K6, and write a bean's review with AI: neither text names a setting like 2.42 or 162. In Settings → AI, turn off **Grinder details** and preview an analysis: "settingUnit" is still there. Then turn it back on. (947e8ee, 2026-12-30)
- [ ] Analyze a brew on a plain number grinder: the advice reads as before, and what was sent has no "settingUnit". (947e8ee, 2026-12-30)
- [ ] With a brew that shows "2.75 (old setting)", preview its analysis: the grind setting isn't in it. (947e8ee, 2026-12-30)
- [ ] In AI chat, attach a K6 brew and ask for a brew proposal: the card's grind is a setting the dial has. (947e8ee, 2026-12-30)

## 2026-12-30: `a3cc041`

- [ ] In AI chat, attach a brew from your 1Zpresso JX (Turns, numbers and clicks, 10 numbers of 3 clicks, backwards) and ask what to change: a setting in the reply reads like "1.9.1 (34 clicks)", and a change like "4 clicks finer". While the reply is being written it shows only "34 clicks", never `[[grind`. Check one setting against the grinder. (a3cc041, 2026-12-30)
- [ ] In a new chat with nothing attached, write "I'm at 1.9.1 on my JX and it's sour": the reply repeats "1.9.1 (34 clicks)". (a3cc041, 2026-12-30)
- [ ] In Settings → AI, turn off **Grinder details** and send that again: the AI asks for the clicks from zero, or doesn't name a setting for 1.9.1. Then turn it back on. (a3cc041, 2026-12-30)
- [ ] Ask for a table comparing two settings on the K6: the table is whole and each setting has both parts, like "2.42 (162 clicks)". (a3cc041, 2026-12-30)
- [ ] Ask about a brew on a plain number grinder: its setting is just the number. (a3cc041, 2026-12-30)

## 2026-12-30: `641d013`

- [ ] Edit a grinder you have dialed in a few times with the same coffee and recipe: under **Usual adjustment** it says "You usually move about 3 clicks for filter", with a line for each method that has at least 5 changes. A plain number grinder has no unit: "You usually move about 0.5 for espresso". (641d013, 2026-12-30)
- [ ] Edit a grinder with few or no brews: there is no such line, and the form works as before. (641d013, 2026-12-30)
- [ ] Change Clicks per turn on the first grinder without saving: the lines go away. Put it back and they return. (641d013, 2026-12-30)

## 2026-12-30: `a1abc4f`

- [ ] On a grinder whose page says "You usually move about 3 clicks for filter", leave **Usual adjustment** empty and preview an analysis of one of your filter brews on it: `usualAdjustment` is 3 under `equipment`. The preview for **Suggest parameters** on that grinder shows the same. (a1abc4f, 2026-12-30)
- [ ] Type 2 as its Usual adjustment and preview again: it is 2, and the page still shows the learned line. (a1abc4f, 2026-12-30)
- [ ] In Settings → AI, turn off **Grinder details** and preview again: there is no `usualAdjustment`. Then turn it back on. (a1abc4f, 2026-12-30)

## 2026-12-30: `eab69dc`

- [ ] Edit a grinder with brews, a recipe and a starting point, and press **Recalibrate**. Choose − and 1: the dialog shows some of your settings before and after ("An old setting of 20 is now 19") and how many brews, recipes and starting points it covers. The red **Recalibrate** button works only after **I understand**. Afterwards the Journal, the recipe and the grinder's page show the new settings. Then do + and 1: they are all back. (eab69dc, 2026-12-30)
- [ ] Set **Brews from** and **Brews to** to one day and untick **Also update recipes and starting points**: only that day's brews are counted, and only they change. (eab69dc, 2026-12-30)
- [ ] Type 0 as the amount: it is refused. Type an amount larger than your lowest setting with −: the dialog lists the brews in the way, with links, and can't be confirmed. (eab69dc, 2026-12-30)
- [ ] On a K6 (Turns and clicks), the amount is in whole clicks and the settings read like "An old setting of 2.42 is now 2.39". (eab69dc, 2026-12-30)
- [ ] Change something on the grinder's page without saving: **Recalibrate** can't be pressed until you save or put it back. (eab69dc, 2026-12-30)
- [ ] As a barista, on a grinder with someone else's brews: the dialog says an owner has to do it. As an owner, it says how many of the brews were made by other people. (eab69dc, 2026-12-30)
- [ ] On a phone, open the dialog: the two dates and all buttons fit, and it scrolls when the list is long. (eab69dc, 2026-12-30)

## 2026-12-30: `37905e3`

- [ ] Edit a grinder with brews and starting points and press **New burrs**. Type "SSP MP": the name becomes "DF64 (SSP MP)" (with your grinder's name). Press **Add grinder**: the list shows the new grinder, and the old one is archived. (37905e3, 2026-12-30)
- [ ] Open the new grinder: the dial, range, step size, power, speed and "Can't grind for" are the old one's. The notes, usual adjustment and starting points are empty. The old brews and recipe settings are still on the old grinder. (37905e3, 2026-12-30)
- [ ] Press **New burrs** again, type a name that is already in use, and save: the name box says so, and nothing is added or archived. (37905e3, 2026-12-30)
- [ ] Untick **Archive the old entry**: both grinders stay in the list. (37905e3, 2026-12-30)
- [ ] On a phone, open the dialog: all boxes and buttons fit, and Enter on the keyboard saves. (37905e3, 2026-12-30)

## 2026-12-30: `32452eb`

- [ ] Edit a plain number grinder and press **Add typical setting** in the new **Typical settings** card. Pick Filter (all styles), type 22 and 28, and save. Open the grinder again: the row is there, and Starting points hasn't changed. Change it, save, then remove it and save. (32452eb, 2026-12-30)
- [ ] Type a "to" that is lower than the "from", or leave one empty, and save: the row says what's wrong and nothing is saved. A method or style that already has a row can't be picked again. (32452eb, 2026-12-30)
- [ ] On a K6 (Turns and clicks), type 2.0 and 2.42: the lines under them say "2 turns, 0 clicks" and "2 turns, 42 clicks". (32452eb, 2026-12-30)
- [ ] On a plain number grinder with only a typical setting of 2.10 to 2.42, change the dial to Turns and clicks with 60 clicks per turn and save. The dialog asks what the saved numbers are. Choose to read the old settings: the range still reads 2.10 to 2.42 afterwards. (32452eb, 2026-12-30)
- [ ] **Recalibrate** a grinder that has typical settings: they stay the same. **New burrs**: the new grinder has none. (32452eb, 2026-12-30)
- [ ] In a workspace without an AI model, the Typical settings card is there and works. (32452eb, 2026-12-30)

## 2026-12-30: `cbe87fa`

- [ ] On a grinder with a typical setting for a method, log 3 brews of that method rated 4 or more. Open the grinder's page: the new **Calibration offset** card says how many clicks coarser or finer than typical it runs, "from 3 well-rated brews by everyone in this workspace". With fewer brews it says "Not learned yet". (cbe87fa, 2026-12-30)
- [ ] Rate one of those brews lower, or change its grind setting, and open the page again: the sentence has followed. (cbe87fa, 2026-12-30)
- [ ] Type −2 under **Your own offset** and save. Open the page again: it still says −2. Press **Use the learned one** and save: the box is empty again. Press **Turn off** and save: the card says it's turned off. (cbe87fa, 2026-12-30)
- [ ] On a K6 (Turns and clicks), type 0.5 as the offset and save: it asks for a whole number. (cbe87fa, 2026-12-30)
- [ ] With a typed offset saved, press **Recalibrate**: the dialog says "Your typed offset stays at −2. Check that it's still right." (cbe87fa, 2026-12-30)
- [ ] Give a plain number grinder with brews a typed offset, then change its dial to Turns and clicks: the dialog says the offset goes back to the learned one. (cbe87fa, 2026-12-30)
- [ ] In a workspace without an AI model, the card shows only the sentence, without the box and buttons. (cbe87fa, 2026-12-30)
- [ ] On a phone, the card's box and buttons fit, and the keyboard for the offset has a minus sign. (cbe87fa, 2026-12-30)

## 2026-12-30: `f770f83`

- [ ] On a plain number grinder, add a typical setting for Filter of 22 to 28 and an offset of 2. In Brew, pick a filter recipe that was never brewed on that grinder and has no starting point for it, and press **Suggest parameters**: every route's grind is from 24 to 30, and the text says it's a typical setting to adjust by taste. (f770f83, 2026-12-30)
- [ ] Open **Preview what's sent** for the same setup: it has "typicalGrind" with 24 and 30. Turn off **Grinder details** in Settings → AI and preview again: "typicalGrind" is gone and "grindUnknown" is there. Then turn it back on. (f770f83, 2026-12-30)
- [ ] Pick a recipe that has a brew or a starting point on that grinder and preview: there is no "typicalGrind". (f770f83, 2026-12-30)
- [ ] Pick an espresso recipe that was never brewed on that grinder, with no typical setting for espresso: the suggestion leaves the grind blank, as before. (f770f83, 2026-12-30)
- [ ] On a K6 (Turns and clicks) with a typical setting of 2.0 to 2.42, ask for a suggestion with a recipe never brewed on it: the grind is shown the dial's way and is inside the range (moved by the offset, if there is one). (f770f83, 2026-12-30)

## 2026-12-30: `006208c`

- [ ] In Settings → AI there is a new **Web lookups** card, and Bean labels no longer has the web checkbox. If looking beans up on the web was allowed before, the new switch is on, with the same amount per page. Turn off **Read bean labels from photos**: Web lookups can still be switched. (006208c, 2026-12-30)
- [ ] With Web lookups on, open Add bean: "Also look it up on the web" and "Look it up on the web" are there as before. (006208c, 2026-12-30)
- [ ] Edit a grinder whose burr size and dial are still blank and press **Look up this grinder**. The button says "Looking it up…" and you can keep typing in the form. Then each result shows a value, a link that opens the page in a new tab, and **Use**. Boxes that were filled in get no result. (006208c, 2026-12-30)
- [ ] Press **Use** on a typical setting: it is added under Typical settings with its link. Reload without saving: it is gone. Do it again and save: it stays. (006208c, 2026-12-30)
- [ ] On a plain number grinder that counts in turns (a K6 or JX), a range given in turns says "Set the clicks per turn first" or asks for the numbers per turn. Press Use on the dial style, or fill it in yourself: the range is now written the dial's way and has a Use button. (006208c, 2026-12-30)
- [ ] Use a found dial style on a grinder with brews and save: the dialog that asks what the saved numbers are opens. (006208c, 2026-12-30)
- [ ] Look up a grinder with a made-up name: it says "Nothing found for this grinder. You can type its settings yourself.", and lists the pages it looked at. (006208c, 2026-12-30)
- [ ] The lookup card is gone with Web lookups off, without an AI model, for a viewer, and on Add grinder. (006208c, 2026-12-30)
- [ ] On a phone, the results, links and Use buttons fit. (006208c, 2026-12-30)

## 2026-12-30: `711db87`

- [ ] On a plain number grinder with a starting point of 200, change the dial to Turns and clicks with 60 clicks per turn, type 2.42 as the starting point in the same edit and save: the dialog doesn't list the 200, and **Convert and save** works after **I understand**. (711db87, 2026-12-30)
- [ ] On a plain number grinder with a setting range of 2.04 to 2.4 and nothing else saved, change the dial to 60 clicks per turn. In the dialog pick "2 turns, 4 clicks" for the old 2.4: both ends of the range are listed and it can't be saved. Pick "2 turns, 40 clicks": it can. (711db87, 2026-12-30)
- [ ] Give a plain number grinder a brew at 162 and change its dial to 60 clicks per turn: under "These come out above 10 turns" the dialog lists "162 → 162.00 (9720 clicks)" with a link to the brew. It can still be saved. Press Cancel, or pick "They're already total clicks": the list is gone. (711db87, 2026-12-30)
- [ ] On a plain number grinder without any saved settings, type an offset of 0.5 and save. Change the dial to Turns and clicks: the page says the typed offset goes back to the learned one, and saving works. (711db87, 2026-12-30)
- [ ] Brew on one grinder, and on the log form pick another with a different dial: the grind box is empty and stays empty. Pick the first one again: its setting is back. Repeat a brew, and use a proposal from AI chat: both still fill in the grind on brew setup. (711db87, 2026-12-30)
- [ ] As a barista, open **Recalibrate** on a grinder with only your own brews and someone else's finished experiment: you can do it. With someone else's open experiment you can only after unticking **Also update recipes and starting points**. (711db87, 2026-12-30)
- [ ] Recalibrate far enough down that a brew would go below 0: the brew is listed with the same day the Journal shows for it. (711db87, 2026-12-30)
- [ ] Look up a bean or a grinder on the web: every link beside a value opens the page the value came from. (711db87, 2026-12-30)

## 2026-12-30: `d457a59`

- [ ] Open a brew without a rating: **Rate this brew** has **For a guest**, showing who the brew was saved for. Tick a guest and press **Save** without giving a rating: it says "Saved. You can still rate this brew.", the details above show **For**, and the brew is still under the Journal's unrated filter. Then rate it: the form goes away. (d457a59, 2026-12-30)
- [ ] On the same form, tick For a guest, set Other guests to 0 with nobody ticked, and press Save: it says "Pick who it was for" and nothing is saved. (d457a59, 2026-12-30)
- [ ] Type some notes on Rate this brew, press **Edit** and then **Cancel**: the notes are still there. Edit the brew's notes and save: the form has the new ones. (d457a59, 2026-12-30)
- [ ] Settings → Brew setup → Quick entry has **Who it's for**, not ticked. Tick it, brew and tap Finish & Save: the step starts with For a guest unticked (only you). Repeat a brew that was for a guest: the step starts with that guest ticked. (d457a59, 2026-12-30)
- [ ] On that step, pick nobody and save: "Pick who it was for" shows on the log form, and nothing is saved. (d457a59, 2026-12-30)
- [ ] Hide Who it's for in Settings → Fields: it's gone from Rate this brew (unless the brew already has guests) and Quick entry skips it. (d457a59, 2026-12-30)
- [ ] On a phone, the guest checkboxes fit in the Quick entry pop-up without hiding its buttons. (d457a59, 2026-12-30)

## 2026-12-30: `df28fd7`

- [ ] In Settings → Preferences, turn on **Easy mode**. Open Brew: it shows the bean, what you're making, the brewer, the recipe, the grinder, the amounts, the temperature and the grind. The ratio, prep, target finish and beans in / grounds out are gone. Sign in on another device: Easy mode is on there too, and off for other members. (df28fd7, 2026-12-30)
- [ ] Type 12 in **Yield ≈** (fl oz): the dose and water follow. Pick an espresso recipe: the card has the dose and the shot. (df28fd7, 2026-12-30)
- [ ] Tap **More options**: the ratio, target finish, prep, this bean's history and what the AI is asked with are there. Tick a prep item, close it, then log the brew: the journal entry has the prep. Open Brew again: More options is closed. (df28fd7, 2026-12-30)
- [ ] Under More options, set a target finish that ends before it begins: the timer button is off, the error shows, and More options can't be closed until it's fixed. (df28fd7, 2026-12-30)
- [ ] With an AI model, tap **Suggest parameters** in Easy mode: one suggestion shows, with **Use these values**, and no other routes or "Or try". **Only mine** is beside it. Without a model there is no suggestion card. (df28fd7, 2026-12-30)
- [ ] With Easy mode on, brew a cup from an experiment: setup and the log form are the normal ones. (df28fd7, 2026-12-30)
- [ ] Turn Easy mode off: setup looks as it did before. (df28fd7, 2026-12-30)
- [ ] On a phone, setup in Easy mode fits with More options open and closed. (df28fd7, 2026-12-30)

## 2026-12-30: `322e755`

- [ ] In Settings → Preferences, **Measure espresso by** shows under Easy mode only while Easy mode is on, and starts on Weight. Choose Volume: it is still chosen after a reload. (322e755, 2026-12-30)
- [ ] With Easy mode on and Volume chosen, pick an espresso recipe on Brew: the box is **Shot (ml)** with "Measure without the crema", and the recipe's line has ml. Open the shot timer: the line at the top has the target in ml. (322e755, 2026-12-30)
- [ ] The same with a scale connected: the timer shows the live weight in g and the target in ml, such as "30.1 g / 36 ml", and it fits on a phone. (322e755, 2026-12-30)
- [ ] Choose Weight, or turn Easy mode off: the shot is in g again. (322e755, 2026-12-30)
- [ ] In Easy mode, empty the dose, then the water (espresso: the shot): both buttons at the bottom are off, with a line saying what to enter. (322e755, 2026-12-30)
- [ ] In Easy mode, pick **Something else**: setup has a Dose and a Water box, and the timer opens once both are filled in. With Easy mode off, those boxes aren't there and the timer opens without them. (322e755, 2026-12-30)

## 2026-12-30: `443b08d`

- [ ] With Easy mode on, brew a filter recipe with the timer and tap Finish: the rating page shows right away, with no log form. The journal entry has the dose, water, temperature, grind, prep and time, and no yield. (443b08d, 2026-12-30)
- [ ] The same with an espresso and a connected scale: the shot weight is what the scale read. Without a scale it is the target from setup. (443b08d, 2026-12-30)
- [ ] Turn off Wi-Fi and mobile data on the phone during a brew, then tap Finish: the page says "Not saved yet" with the reason. Tap **Brew** in the header: it asks before leaving. Turn the connection on and tap **Try again**: the brew is saved, and the Journal has it once, at the time of Finish. (443b08d, 2026-12-30)
- [ ] Type "2o" as the grind and "930" as the water temp on setup: both show an error and the timer still opens. After Finish, the page names both and what you typed. **Edit entry** opens the brew's edit form. (443b08d, 2026-12-30)
- [ ] Type "18g" in **Beans in** under More options: the error shows beside the box, and More options can't be closed until it's fixed. (443b08d, 2026-12-30)
- [ ] Start a brew in Easy mode, turn Easy mode off on another device, then Finish: the brew is still saved without the log form. (443b08d, 2026-12-30)
- [ ] With Easy mode off, brew with the timer: the log form (and Quick entry, if set up) opens as before. (443b08d, 2026-12-30)

## 2026-12-30: `8906a33`

- [ ] With Easy mode on, brew a black coffee and tap Finish: a page asks "How did it taste?" with stars, quick tastes and "For you". **Done** is off until something is picked. Pick four stars and **Too weak**, then Done: "Brew saved" shows, with the AI suggestion if there is a model. The journal entry has both. (8906a33, 2026-12-30)
- [ ] On that page, tap **Too strong**, then **Too weak**: only Too weak stays picked. Tap **Just right**: it clears the rest. Tap it again: nothing is picked. (8906a33, 2026-12-30)
- [ ] The same with a latte: the stars are the drink's rating in the journal, and the brew itself has no rating. (8906a33, 2026-12-30)
- [ ] Tap **Not now**: "Brew saved" shows, and the Journal lists the brew as unrated. (8906a33, 2026-12-30)
- [ ] Tap **Undo**: setup opens with the same choices, the brew isn't in the Journal, and the bean's stock is back to what it was. (8906a33, 2026-12-30)
- [ ] Repeat a brew that was for a guest: the page says "For" and the guest's name. Open the line, add yourself and tap Done: the journal entry has both. With **Who it's for** off in Settings → Fields, a brew for yourself doesn't show the line. (8906a33, 2026-12-30)

## 2026-12-30: `c5d2ae9`

- [ ] With Easy mode on, tap **Log a brew without the timer**: the rating page opens with an empty **Time** box, and no log form. Tap Done: the box shows an error. Enter 2:50 and tap Done without stars: "Brew saved" shows, and the journal entry has the values from setup and 2:50. (c5d2ae9, 2026-12-30)
- [ ] With a cold brew recipe, tap **Log a finished one**: the box is **Steep time**. Enter 16:00:00 and tap Done: the journal entry has that time and isn't steeping. (c5d2ae9, 2026-12-30)
- [ ] Enter a time, stars and a quick taste, then tap **Back to setup**, change the dose and open the page again: the time, stars and quick taste are still there. Tap Done: the brew has the new dose. (c5d2ae9, 2026-12-30)
- [ ] Turn off the connection and tap Done: the page says "Not saved yet". Turn it on, change the stars and tap **Try again**: the Journal has the brew once, with the new stars. (c5d2ae9, 2026-12-30)
- [ ] With Easy mode off, **Log a brew without the timer** opens the log form as before. (c5d2ae9, 2026-12-30)

## 2026-12-30: `0858602`

- [ ] In Settings → Notifications, turn on a service and set the **Rate later** box to start ticked. With Easy mode on, brew with the timer, tap Finish, then **Not now**: the page says when you'll be reminded, and the reminder arrives. (0858602, 2026-12-30)
- [ ] Tap the reminder: the brew opens with "How did it taste?" (stars, quick tastes and who it's for) and only a **Done** button, in place of **Rate this brew**. (0858602, 2026-12-30)
- [ ] There, pick only **Too weak** and tap Done: it says "Saved. You can still rate this brew.", and the brew is still under the Journal's unrated filter. Add stars and tap Done: the form goes away. (0858602, 2026-12-30)
- [ ] Brew again and pick only a quick taste on the page after Finish: no reminder arrives. (0858602, 2026-12-30)
- [ ] With the Rate later box set to start unticked, or every service off: Finish sets no reminder. (0858602, 2026-12-30)
- [ ] With Easy mode on, open someone else's unrated brew as the owner, and an unrated experiment cup of your own: both have the full **Rate this brew** form. (0858602, 2026-12-30)

## 2026-12-30: `234d5bf`

- [ ] In Settings → Brew setup, reset what a repeat copies to the defaults: **Who it's for** is off. Repeat a brew that was for a guest, with Easy mode on and off: the new brew is just for you. (234d5bf, 2026-12-30)
- [ ] Turn **Who it's for** on there and repeat that brew in Easy mode, with the Rate later box set to start ticked: the rating page says "For" and the guest's name, and no reminder arrives. (234d5bf, 2026-12-30)

## 2026-12-30: `2ef1430`

- [ ] In Easy mode, with the Rate later box set to start ticked, tap Finish, open "For you", add a guest and tap Done without stars: "Brew saved" doesn't mention a reminder, and none arrives. (2ef1430, 2026-12-30)
- [ ] With Easy mode off, save a brew for yourself with **Rate later** ticked, then add a guest on its journal entry without rating it: no reminder arrives. (2ef1430, 2026-12-30)

## 2026-12-30: `7638aad`

- [ ] With Easy mode on, start a cold brew with **Start steep**: the page says to open it in the journal and tap It's ready. On its journal entry, **It's ready** is in place of Finish. (7638aad, 2026-12-30)
- [ ] Tap **It's ready** some time later: "How did it taste?" opens without asking for a yield. Tap **Done** with four stars: the entry shows the stars and the time since the start as its time, and no longer says it's steeping. (7638aad, 2026-12-30)
- [ ] Do the same with another cold brew, but tap **Undo**: the entry says "Steeping since" again, **It's ready** is back, and the bean's stock hasn't changed. (7638aad, 2026-12-30)
- [ ] Turn off the connection and tap **It's ready**: the page says the brew is still steeping. Turn it on and tap again: it works. (7638aad, 2026-12-30)
- [ ] With Easy mode off, a steeping brew has **Finish**, which opens the edit form with the steep time filled in, as before. (7638aad, 2026-12-30)

## 2026-12-30: `7243eea`

- [ ] With Easy mode off, add a Grinders chart, a Prep chart, **Finish time against the window** and an Explore chart to the Overview, and change its layout. Turn Easy mode on: Insights has the tabs Overview, Brews, Beans, Methods, Recipes, Recap and Chat, and the Overview has none of those charts and no **Grinders used** or **Prep tools used** tile. Turn it off: everything is back in the same places. (7243eea, 2026-12-30)
- [ ] With Easy mode on, open `/insights/grinders` and `/insights/explore` from the address bar: the Overview opens. Recap still offers Your Year in Coffee when there is one. (7243eea, 2026-12-30)
- [ ] Insights → Brews has **How your coffee tasted**, with the number of brews for each quick taste. Change the period, a filter and **Only mine**: the numbers follow. (7243eea, 2026-12-30)
- [ ] With Easy mode off, choose a period without quick tastes: that chart is gone. With Easy mode on it says "No quick tastes in this period." (7243eea, 2026-12-30)

## 2026-12-30: `7327a7b`

- [ ] With Easy mode on and brews with quick tastes, untick **Easy mode** in Settings → Preferences: a dialog says how many brews have quick tastes and how many would change, and the conversion isn't ticked. Tap **Cancel**: Easy mode is still on. (7327a7b, 2026-12-30)
- [ ] Do it again and tap **Turn off** without ticking anything: Easy mode is off, and the brews have their quick tastes and no new taste scores. (7327a7b, 2026-12-30)
- [ ] Turn Easy mode on and off again, this time with **Convert my quick tastes to scores** ticked: the button turns red and works only after **I understand**. A brew with **Too strong** then has body 4 and still shows its quick taste. A taste score you typed yourself hasn't changed. (7327a7b, 2026-12-30)
- [ ] With a person who has no brews with quick tastes, turn Easy mode off: no dialog opens. (7327a7b, 2026-12-30)
- [ ] On a phone, the dialog fits the screen with both boxes ticked. (7327a7b, 2026-12-30)

## 2026-12-31: `81297cc..9a8b1ab`

- [ ] With an AI model, analyze a brew that has the quick taste **Too weak**, after opening **Preview what's sent**: the preview lists "too weak" under the brew's quick tastes, and the advice moves toward a stronger cup. (81297cc, 2026-12-30)
- [ ] With Easy mode off, log a brew with beans in, grounds out, a yield, TDS, a first drop (espresso), taste scores and a guest, then tap **Brew again**: setup keeps the bean, recipe, brewer and amounts. On the log form those boxes and scores are empty and the brew is just for you. (5e5492e..4be6233, 2026-12-30)
- [ ] With Easy mode on, enter **Beans in** and **Grounds out** under More options, brew, then tap **Brew again** and open More options: both are empty. Save that brew without filling them in: its journal entry shows neither. (5e5492e..4be6233, 2026-12-30)
- [ ] On "Brew saved", type a note for the AI, tap **Brew again** and save another brew: the note box is empty. (5e5492e, 2026-12-30)
- [ ] In Quick entry's **Who it's for** step, tick **For a guest**: Me is unticked and Other guests is 1. Tick a guest's name: Other guests goes to 0. Tick **Me** too and save: the journal entry says "For" you and that guest. The log form, **Rate this brew** and Easy mode's rating page start the same way. (f959b86, 2026-12-31)
- [ ] With Easy mode on and **Measure espresso by: Volume** selected, open a filter recipe timer: step targets show in `g`, not `ml`. Open **More options** on setup: **Also suggest** is not shown. (9a8b1ab, 2026-12-31)
- [ ] On a grinder with no AI model configured and a learned offset, change its dial style or clicks per turn: the **Calibration offset** card hides once its learned sentence is gone. After using a turns-based typical setting from Web lookup, switching the dial to **Plain number** removes the row so the form still saves. (9a8b1ab, 2026-12-31)
