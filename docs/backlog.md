# Backlog: Planned Features and Ideas

Everything we've decided is worth doing but haven't built. `roadmap.md` is the
history of what was built and why; this file is what's next.

**How to use it:** ask "review the backlog" (or "what should we build
next?"). We go through the items, weigh value against size, and pick one.
The chosen item becomes a plan, then a feature branch off `dev`. When it's
done, it moves to `roadmap.md` with the decisions made along the way.

**Each item** has the same parts:
- **Status:** `idea` (worth noting) → `planned` (approach agreed) →
  `in progress` → done (moved to the roadmap).
- **Why:** the problem it solves.
- **Approach:** a sketch, enough to judge the size; details get decided when
  it's picked.
- **Size:** S (an afternoon), M (a feature branch), L (several branches).
- **Depends on:** other items that should come first.
- **Open questions:** what we'd need to decide before starting.

Items are grouped by area and numbered through the whole file, so "Depends
on: 1" always means the same item. When an item is done or added, renumber
and fix the references.

**Contents**
- A. Settings & configuration: 1–4
- B. Brewing & logging: 5–9
- Added last, not yet sorted into groups: 60–72 (60–63 beans, 64 AI, 65 Insights, 66 accounts, 67 brewing, 68–69 Insights, 70–72 brewing)
- C. Recipes: 10
- D. AI suggestions: 11–15
- E. Insights: 16–21
- F. Bar & menu: 22–27
- G. Home roasting: 28–39
- H. Accounts: 40–41
- I. Deployment & the app: 42–44
- J. Backups: 45
- K. Look & feel: 46
- L. Security: 54–58

- D. AI suggestions: 11–22
- E. Insights: 23–28
- F. Bar & menu: 29–34
- G. Home roasting: 35–46
- H. Accounts: 47–48
- I. Deployment & the app: 49–51
- J. Backups: 52
- K. Look & feel: 53

---

## A. Settings & configuration

Where the app's choices live, and what you can switch on, off or take out.

### 1. Import from Beanconqueror

- **Status:** idea
- **Why:** anyone coming from Beanconqueror has months of beans, grinders,
  brewers and brews there. Typing them in again isn't realistic, so the
  history (the best part of a journal) gets left behind.
- **Approach:**
  - Settings → Data → **Import from Beanconqueror**: upload its export
    file, see a preview, then import into the current workspace.
  - Built on the list import (`docs/api/backup.md` §2b, "By list"):
    references by name, the same preview of
    what's added, matched or skipped, one transaction.
  - What maps where:
    - **Settings:** units and temperature into preferences / workspace
      defaults, where they have a match.
    - **Brewers:** its preparation methods become brewers (with a method
      kind), and their tools become prep tools.
    - **Grinders** and **water profiles** from its mills and water.
    - **Beans:** roaster, name, roast date, process, origin, weight and
      notes.
    - **Recipes:** from whatever the export holds for a preparation's
      usual brew (see open questions).
    - **Journal:** brews become brew logs (dose, water, yield, temperature,
      grind, time, TDS, rating, notes), linked to the bean, brewer, grinder
      and water by name.
  - Fields with no home go into the notes instead of being dropped, and the
    preview lists them.
- **Size:** M–L (parsing and mapping; the import itself is built).
- **Depends on:** nothing (the list import it builds on is done).
- **Open questions:**
  - Which Beanconqueror export versions to support, and the file format
    (its zip with a JSON inside, or the JSON alone)?
  - Does it hold anything like our recipes, or are they built from a
    preparation's typical brew, or skipped?
  - Ratings: how its scale maps to our 0.5–5 in half steps (and the drink
    rating).
  - Grind settings that are text rather than a dial number.
  - Photos: bring a bean's photos along (they're built, `bean-photos.md` §4c)?
  - Run it once (a migration into a fresh workspace), or again later
    without duplicating what came in before?

### 2. Mass editor for database entries

- **Status:** idea
- **Why:** changing many entries means opening each one's edit page: fixing
  a roaster's spelling across a dozen beans, filling in a process that was
  left blank, or correcting a run of brews logged with the wrong grinder.
- **Approach:**
  - A table view under Settings → Data: pick a kind of entry (beans, brews,
    recipes, equipment…), filter it, and edit cells in place.
  - Select several rows and set one field on all of them.
  - Review what will change, then save it all in one transaction, through
    the same validation as the normal routes.
- **Size:** L
- **Depends on:** nothing.
- **Open questions:**
  - Which entries come first, and which fields stay out (computed ones,
    or a brew's timer marks)?
  - Only owners, or anyone who can edit those entries?
  - Undo: is the review step enough, or should a save be reversible?
  - Should a big edit confirm with the "I understand" checkbox (CLAUDE.md
    rule 7)?
  - Does it need to work on a phone, or is it a desktop tool?
  - Should editing a brew's values stay possible when analyses were made
    from the old ones?

### 3. Review which settings belong to the workspace and which to the person

- **Status:** idea
- **Why:** settings grew feature by feature, some in `users.preferences`
  and some in the workspace's settings, so where one lives isn't always
  where it should. One person's choice can apply to everyone, or a choice a
  bar should share has to be made by each member. For example, the AI prompt
  is per person (`users.ai_prompt`) while what the AI sees is per workspace.
- **Approach:**
  - List every setting: where it's stored, who it affects, who can change it.
  - Decide each one: person, workspace, or a workspace default a person can
    override.
  - Move the ones that are wrong, with a data migration, and make Settings
    say which kind each one is.
- **Size:** S to review; each move S–M.
- **Depends on:** nothing; do it before 52, since where a setting lives
  decides how it's backed up, and the audit is the same work.
- **Open questions:**
  - Is "workspace default, person overrides" worth having, or is it one or
    the other?
  - When a person's setting moves to the workspace, whose value wins?

### 4. Starter data for a new workspace

- **Status:** idea
- **Why:** a new workspace starts nearly empty: the default brewers, prep
  tools and brew problems, and nothing else. Before the first brew you set
  up recipes, equipment, water and notes from scratch, and an empty app
  doesn't show what each page is for.
- **Approach:**
  - When a workspace is first set up, offer to install starter data:
    recipes (a few classic pour-over, espresso and Aeropress ones), more
    brewers and grinders, water profiles, notes (with example calculators,
    e.g. a descaling or water recipe), and drink categories or menu
    entries. Never brew logs, beans or anything with history.
  - Pick what to install by kind (checkboxes), with everything optional.
  - Ship it as a bundled file in the list export format and install it
    through the list import (`backend/src/listImport.ts`,
    `docs/api/backup.md`), so it gets the same validation and matching
    and there's no second seeding path to keep in step.
- **Size:** M (mostly choosing and writing the content).
- **Depends on:** nothing.
- **Open questions:**
  - Offered only right after creating a workspace, or also later
    (Settings → Data → "Install starter data")? Later means matching
    against what's already there, which the import already does.
  - Mark installed entries as examples (to find and remove them in one
    go), or are they ordinary entries from the start?
  - Not offered when restoring a backup as a new workspace?
  - One starter set, or a few (filter-only, espresso bar, café)?
  - Who writes and checks the recipes and their numbers?

---

## B. Brewing & logging

Recording a brew: what's measured, and how fast it is to log.

### 5. Grind settings for multi-ring grinders

- **Status:** idea
- **Why:** grind settings are numbers on the grinder's dial now (roadmap:
  numeric grind settings), which suits most grinders. Some grinders count in
  rings instead: a 1Zpresso says "2.1.0" (rotation, number, click), which
  isn't a decimal.
- **Approach:**
  - A grinder gets a display format, e.g. plain number or rotation.number.click,
    with the clicks per number and numbers per rotation.
  - The stored setting stays one number (total clicks), so ranges, steps,
    last-setting and the AI keep working; the forms and journal show and
    take it in the grinder's format.
  - The number pad stays: the grind boxes are text inputs with
    `inputmode="decimal"`, which picks the keyboard but doesn't limit what's
    typed, so "2.1.0" goes in. For a ring-format grinder the parser reads it
    (or "2,1,0", since comma-decimal phones show "," on the pad) as total
    clicks; other grinders keep the plain-number parse. Don't switch to
    `type="number"`, which refuses a second dot.
- **Size:** S–M
- **Depends on:** nothing.
- **Open questions:**
  - Which grinders need it (1Zpresso, Kingrinder, Timemore with a dial)?
  - Should the AI see the total clicks, the formatted text, or both?

### 6. Usual grind adjustment: per method, or learned

- **Status:** idea
- **Why:** each grinder now has one typed **Usual adjustment** (roadmap:
  usual grind adjustment per grinder) that the AI sizes its grind moves by.
  One number may not fit every brew: cold brew or espresso on the same
  grinder can call for different moves, and people may not know their habit
  well enough to type it.
- **Approach:**
  - Per method: an optional override per grinder and brewer kind (e.g.
    coarser moves for cold brew), falling back to the grinder's number.
  - Learned: show how far the setting usually moves between brews of one
    bean on that grinder, as a hint next to the field or sent to the AI
    when none is typed.
- **Size:** S–M
- **Depends on:** nothing; pairs with 5 (a ring-format grinder's usual
  adjustment would be in its own clicks).
- **Open questions:**
  - Is the per-grinder number enough in practice? Assess after using it.
  - Learned: which brews count (same bean and recipe only), and how many
    before it's trusted?

### 7. Flavor wheel: intensity, and flavors in Insights

- **Status:** idea
- **Why:** the flavor wheel (roadmap, "Flavor wheel") records a flavor as
  just picked. "A hint of lemon" and "lemon everywhere" look the same, to
  you and to the AI. And the picks are counted nowhere yet, though that
  was half the reason to have a fixed vocabulary.
- **Approach:**
  - Review after living with the wheel for a while: is intensity missed?
    If so, an optional intensity per pick (faint / clear / strong): a
    nullable column on `brew_log_flavors`, `flavors` as
    `[{ key, intensity }]` (or keys staying valid on their own, so old
    clients and backups still work), tapping a picked chip to cycle it, and
    the AI reading "Lemon (strong)".
  - Insights: flavors per bean (which ones keep coming up), compared with
    the roaster's `flavorProfile`; flavors against rating.
- **Size:** S–M each.
- **Depends on:** nothing.
- **Open questions:**
  - Intensity: worth the extra tap, or does it slow logging down for
    little gain? Decide from use.
  - Insights: a chart of its own, or a filter on the existing brew charts
    (Explore) like problems?

### 8. Water adjustment calculator

- **Status:** idea
- **Why:** water profiles record what's in a water (Bar setup → Water,
  `docs/api/water-profiles.md` §3c), but not how to make it. Building brew
  water from distilled or RO, or adjusting tap water, means working out the
  grams of each mineral or concentrate by hand or in another app.
- **Approach:** to work out; a starting sketch:
  - **First, try it without building anything:** set up the water recipes
    I use as calculators in Notes, and use them for a while to see whether
    a dedicated calculator is needed at all. Build this only if the
    calculators fall short (targets, several minerals, saving a profile).
  - Pick a target (a saved water profile, or hardness and alkalinity) and a
    base water (distilled, or a saved profile for tap), and get how much of
    each mineral or concentrate to add for a batch size (epsom salt, baking
    soda, calcium chloride, potassium bicarbonate, or concentrates).
  - Save the result as a new water profile, with the recipe in its notes.
  - Plain arithmetic in the client; no AI.
- **Size:** M
- **Depends on:** nothing (water profiles are built).
- **Open questions:**
  - Making water from scratch, blending (tap with distilled 1:3), or both?
  - Which minerals and concentrates to offer, and can people add their own
    (ppm added per gram per litre)?
  - Where it lives: Bar setup → Water, or as a note's calculator (notes
    have calculators with inputs and formulas, see the roadmap)? A note
    can already hold a fixed recipe; the open part is targets and minerals.

### 9. Bluetooth scales

- **Status:** idea
- **Why:** weights are typed in by hand during and after a brew. A
  connected scale could fill them in while you pour, and show how fast the
  water goes in.
- **Approach:** Web Bluetooth (`navigator.bluetooth`) from the PWA, no
  native app:
  - **Connect scale** on the brew timer, shown only where the browser has
    Web Bluetooth: Chrome/Edge on Android and desktop. iOS (every browser
    there) and Firefox have none; iOS is 44. Pairing opens the browser's
    device chooser and has to start from a tap; a scale granted before
    reconnects without it where the browser allows (`getDevices()`).
  - **Reconnecting:** keep the `BluetoothDevice` from pairing for the
    session; after a dropout (scale sleeps, out of range, turned off and
    on) reconnect with `device.gatt.connect()` automatically, no tap. The
    SPA keeps it across routes; a reload or the app being closed loses
    it. On start, try `getDevices()` + `watchAdvertisements()` silently
    and fall back to a one-tap **Connect scale** showing the remembered
    scale's name. Last known (re-check when starting): `getDevices()` is behind
    `chrome://flags/#enable-web-bluetooth-new-permissions-backend`, not
    on by default on Android, so expect one tap per app launch.
  - Web Bluetooth only works while the page is in the foreground; no
    background logging.
  - **Target device:** a 2019 Galaxy Tab A (SM-T290/T510 class) works:
    BLE 4.2/5.0, Chrome on Android 11 (it must be updated from 9; Chrome
    no longer supports 8/9), Wake Lock (Chrome 84+). Use Chrome, not
    Firefox (no Web Bluetooth) or Samsung Internet (untested). It's slow
    (2–3 GB RAM): weight notifications come at ~5–10 Hz, so buffer them
    and redraw the live chart once per `requestAnimationFrame`, not per
    notification. Low RAM also means Android may kill the PWA in the
    background, which costs a reconnect tap. Android 11 will lose Chrome
    support eventually; after that the tablet stops getting web features.
  - One adapter per brand behind a common interface (connect, weight
    updates, tare, start/stop the scale's own timer, disconnect). Each
    brand has its own, mostly undocumented, protocol (some drop the
    connection without a regular heartbeat), so start with one brand and
    add others as adapters.
  - On the timer: start the clock on the first weight change, take the
    water weight at each pour mark, draw a live flow rate, and fill in the
    dose (from tare) and the final beverage weight.
  - Add a section on the scale stream to `docs/timer_architecture.md`.
- **Size:** L (M for the first brand).
- **Depends on:** a scale to test with. HTTPS on the server (Web
  Bluetooth needs a secure context; the PWA already has it).
- **Open questions:**
  - Which brand first? One with a well-understood protocol.
  - Keep the weight curve with the brew (a new column or table: backups,
    rule 8; the AI context, rule 9), or only fill in the totals?
  - The connection drops when the screen locks: keep the screen awake
    while a scale is connected (Wake Lock)? Same question as 28.
  - The paired scale belongs to the device (browser storage), not the
    workspace?
  - Write adapters from published protocol notes and our own captures
    rather than copied code, so nothing blocks an App Store build (44,
    licensing).

### 60. Supplier's received date on beans

- **Status:** idea (numbered last to avoid renumbering; belongs with the
  bean items in G)
- **Why:** for green coffee, when the supplier delivered it matters for
  age and resting; today there is no field for it.
- **Approach:** an optional received date on the bean (rules 6 and 8 for
  the field registry and backup), shown on the bean page.
- **Size:** S
- **Depends on:** nothing.
- **Open questions:** green coffee only, or any bean? Does it feed the
  bean's age or the AI's context (rule 9)?

### 61. More than one species on a bean

- **Status:** done (migration 0078: `varieties` and `species` are lists,
  `docs/api/beans.md` §4). Percentages: not planned, roasters rarely give
  them. The suggestion list grew with World Coffee Research and national
  selections, and the form rewrites known spellings ("SL-28" to "SL28").

### 62. Bean stock count that includes resting coffees

- **Status:** done: the Beans stock row counts active and resting beans
  (Stock, split into Ready, with its frozen part as "(❄ …)", and Resting, on the Active and Resting
  tabs), and with home roasting on the `showGreenStock` preference
  (Settings → Preferences) adds the green coffee left (`beans.md` §4,
  "Stock").
- **Why:** the stock count should include coffee that is still resting,
  not only what is ready to brew.
- **Approach:** count resting beans in the stock figure, perhaps with the
  resting part shown on its own.
- **Size:** S
- **Depends on:** nothing.
- **Open questions:** one number or two (ready and resting)? Where is it
  shown?

### 63. Batch number as its own optional column on beans

- **Status:** done: the field, form input, picker label and AI switch
  already existed; the table column, its sort and the numeric keypad are
  in. Stays text (not an integer, by choice). No migration: existing names
  were already cleaned up by hand, so nothing is left to move.
- **Why:** the batch number is typed into the bean's name today, which
  mixes two things in one field.
- **Approach:** an optional batch number field and table column (rules 6
  and 12), with a migration that offers to move the existing batch numbers
  out of the names.
- **Size:** S
- **Depends on:** nothing.
- **Decided:** no name detection needed (none left in names);
  `nextBatchValues` bumps an all-digit batch number for the next bag.

### 64. Plan a possible Jev model integration

- **Status:** idea (numbered last to avoid renumbering; belongs in D)
- **Why:** Jev is a decision model that may be more efficient than an LLM
  for some tasks (cheaper, faster, more predictable), so some of the
  worker's jobs might not need an LLM call.
- **Approach:** a planning step first: list the worker's jobs and pick
  the ones that are really decisions (classifying, choosing between
  options, scoring) rather than writing; compare Jev with the LLM on
  those; then decide how it would sit beside the LLM in the worker
  (`docs/api/llm-contract.md`), with a fallback to the LLM.
- **Size:** unknown until planned.
- **Depends on:** nothing.
- **Open questions:**
  - Which jobs are decisions Jev could take over?
  - How is it run (hosted, or self-hosted next to the worker), and what
    does it cost self-hosters?
  - How do we measure it against the LLM (the chat eval, for example)?

### 65. Coffee Wrapped: a year in review

- **Status:** in progress (numbered last to avoid renumbering; belongs in E),
  branch `coffee-wrapped`. Decided: the name **Your Year in Coffee**;
  figures live while being built, frozen from 7 December once the plan below is done; the bar's year names members, as a
  name set under Settings → Account (`auth.md` §1, "Name"; email stays the
  login), else a stand-in ("Member 1"); the journal shows the name too,
  the CSV keeps the email. Phase 2, the slides at `/insights/year`, is built, with motion and music (the music picker, and uploads of your own song behind `YEAR_SONG_UPLOADS`); the built-in CC0 track is "Poor But Happy" by Holizna (`frontend/public/music/CREDITS.md`). Phase 1,
  the year's figures, is built (`docs/api/recaps.md` §11c, "Your Year in
  Coffee"; `lib/yearInCoffee.ts`, stats brews' `flavors`). Card minimums:
  5 brews for busiest times, 2 entries for a ranked list.
- **Why:** recaps (backlog 18, `docs/api/recaps.md` §11c) cover a week
  or a month; a year of brewing deserves its own moment, something fun
  to open in late December and worth sharing.
- **Approach:**
  - **Period:** a third recap kind, `yearly` (calendar year), in
    `recapPeriods.ts` (shared and frontend copies), offered from
    1 January, with a preview of the year so far from 1 December.
  - **Figures:** one `GET …/stats` for the year (and the year before,
    for "vs last year"), counted in the browser like `recapFigures`:
    total brews and days brewed, longest daily streak, busiest month
    and weekday, favourite hour, coffee used (kg), caffeine and volume
    drunk, top beans, origins, roasters, processes and varieties, most
    brewed recipe and brewer, best-rated brew, the most improved recipe
    or bean (rating early vs late in the year), new beans and recipes,
    top flavors picked.
  - **Story slides:** a full-screen route (`/insights/wrapped?year=&mine=`)
    with swipeable cards (tap/swipe, keyboard arrows, progress bar,
    `prefers-reduced-motion` respected), one figure each, ending on a
    summary card.
  - **AI summary:** the recap job with kind `yearly`, built from the
    year's figures (plus the monthly summaries already written, when
    there are some); a `recaps` row like the others, so it's kept and
    backed up. Follows `recapAi` and the Settings → AI switches
    (`llm-contract.md` §9).
  - **Shareable image:** the summary card drawn to a canvas and saved as
    a PNG (Web Share API where there is one, else a download). Nothing
    leaves the device unless the person shares it.
  - **Workspace-wide:** "Only mine" on by default (CLAUDE.md rule 13);
    off gives the bar's year (everyone's brews, who brewed most only
    if we decide to show names).
  - **Reaching it:** see plan step 4 (7 December) and the Insights link.
  - **Motion and sound** (planned next): slides animate (numbers count up,
    bars grow, lists step in, confetti on the summary; still under
    reduced motion). Slides move on by themselves; hold to pause, as in
    stories. A built-in CC0 song (no clash with the AGPL: CC0 waives all
    rights), off by default (Settings → Recaps → Play music), with a mute
    button on the slides. Your own
    song, uploaded per account when the server has `YEAR_SONG_UPLOADS=true`:
    10 MB, type checked from the file's bytes, served only to its owner
    so it can't run as a page, never re-encoded on the server.
  - **Compared with earlier years** (built): chips for last year, the
    average year and records (recaps.md §11c).
  - **Video:** deferred to backlog 68.
  - **Music waits for a first tap:** browsers (Chrome, Safari, phones
    too) block sound until the person taps, clicks or presses a key on
    the page, so even with Play music on the slides open silent and the
    song starts on the first tap, often the one that moves to the next
    slide. A browser rule the app can't get around (the Instagram app
    isn't a web page). A silent first slide when testing is expected, not
    a broken setting. Idea: a "Tap for sound" hint on the first slide
    while the music is on but not yet playing.
    Or drop the Play music setting altogether, since it can't start the
    music on its own: the slides could always open muted, with the mute
    button as the only switch.
- **Plan for what's left** (decided 2026-11-17, in this order; one diff
  each; update `recaps.md` §11c and `auth.md` §1 with each):
  0. **Settings → Recaps rework.** `recaps` and `recapPeriods` go: weekly,
     monthly and yearly recaps always exist. Four kinds (weekly, monthly,
     yearly, Your Year in Coffee), each with its own **Banner**, **Push**
     and **AI summary** switch (banner and push on by default). AI on:
     written automatically when the period is out; off: a **Write
     summary** button only. `recapBanner`, `recapNotify` and `recapAi`
     become per-kind; old values carry over (`recapAi: auto` → all AI
     on; `recapPeriods: weekly` → monthly banner and push off; `recaps:
     false` → all banners and pushes off). `recapBannerDays` and
     `recapNotifyTime` stay shared. **Any AI button or choice anywhere
     shows only when the workspace has a model set up**: audit the
     others and add it as a CLAUDE.md rule.
  1. **Yearly tab** on Insights → Recap, beside weekly and monthly: always
     1 January–31 December, live like them, ready on 1 January, with its
     own AI summary (kind `yearly`).
  2. **(Done)** **Your Year in Coffee frozen on 7 December**: covers 1 January–
     6 December, out on 7 December (Spotify-style; Spotify doesn't count
     December either). The worker freezes everyone's figures on
     7 December, so the year-figure counting (`lib/yearInCoffee.ts` and
     what it uses from `recap.ts` and `stats.ts`) moves into
     `@barista/shared` for both worker and browser. Stored per person,
     workspace, year and scope (mine, and the bar's), in a backup
     (CLAUDE.md rule 8). Only these are frozen; the Yearly tab stays live.
     Only the worker freezes; a year with no frozen copy (e.g. 2025) is
     counted live when opened, same dates, and not saved. Not shown before 7 December (the Yearly tab is there for the
     year so far). The "Compared with earlier years" chips use the same
     1 January–6 December window.
     Built as: the counting in `shared/src/yearInCoffee.ts` (the server
     only; the browser's copy went), the Insights loader moved to
     `shared/src/statsRows.ts`, frozen copies on `recaps` rows (kind
     `yearInCoffee`, a `figures` column), and a parity test and CLAUDE.md
     rule 15 holding the Yearly tab and it to the same figures.
  3. **(Done)** **Its own AI summary**, built from the frozen figures (plus the
     monthly summaries and brews spread across its months, as the Yearly
     tab's summary already sends: llm-contract.md §9f), covering every
     brew from 1 January to 6 December, written on 7 December when its AI switch is on;
     kept with the frozen copy. Separate from the Yearly tab's: this one
     is for sharing.
  4. **(Done)** **Banner and push on 7 December** under Your Year in Coffee's own
     switches; the banner stays through December until opened or
     dismissed. The yearly recap's push is on 1 January (with the
     monthly one: "Your monthly and yearly recaps are ready.").
  5. **(Done)** **Music on a tap**: the audio player moves into a shared module
     (`lib/yearSong.ts`); tapping the banner or the Insights link starts
     the song inside that tap, then opens the slides. Opened any other way
     (push, shared link, reload) the slides start on a "Tap to start"
     cover that starts the song. Play music stays.
  6. **(Done)** **Shareable image**: the summary card drawn to a story-size canvas
     (1080×1920, reusing `lib/chartImage.ts`), shared via the Web Share
     API or downloaded; drawn so 68 (video) can reuse it.
  - **(Done)** Built-in CC0 track: "Poor But Happy" (Holizna, OpenGameArt),
    credited in `frontend/public/music/CREDITS.md`.
  - **(Done)** **Best cups slide**: counts the cups at the year's top
    rating ("14 cups at 5 ★", with the bean, recipe and person behind most
    of them); a single top-rated cup is still shown with a link. Year-only
    figure `topCups` (version 2), replacing `bestCupBy`.
- **Size:** L (figures + slides; AI summary; image; notification).
- **Depends on:** nothing; reuses recaps (18).
- **Open questions:**
  - Does a viewer get the workspace-wide version?
  - Settled: the name, card minimums and members by name (Status above);
    only Your Year in Coffee is frozen (7 December); recaps stay live.

### 66. Review per-person privacy inside a workspace

- **Status:** idea (numbered last to avoid renumbering; belongs in H)
- **Why:** some things are private to each member even from the
  workspace's owner, who runs the workspace and pays for its AI key. That
  privacy can hold features back (an owner can't see members' recaps;
  backups leave things out). The rule we want: **an owner sees
  everything in their workspace; only the server admin sees across
  workspaces.**
- **Approach:** list every per-person restriction, then for each decide:
  owner can see it (in the app, in backups, or both), or it stays
  private for a real reason. Candidates:
  - Recap AI summaries (`docs/api/recaps.md` §11c): the owner can't
    view a member's in the app (backups have them since backlog 18's
    follow-up); restore keeps only the restorer's own.
  - AI chats (`docs/api/chat.md` §12): private, not in backups.
  - People's own AI prompts (`auth.md` §1c), research settings and own
    findings (`research.md` §1f), added Insights charts (`stats.md` §11b):
    not in backups.
  - AI suggestion feedback (`feedbackBy`, `feedbackReason`,
    `PERSONAL_COLUMNS` in `backend/src/backup.ts`): dropped from backups.
  - Anything else per-person found on the way ("Only mine" defaults are
    a filter, not privacy, and stay as they are).
- **Size:** S for the review; each change it leads to is its own item.
- **Depends on:** nothing.
- **Open questions:**
  - Should members be told what the owner can see (a line in Settings
    or on the chat page)?
  - Do baristas or viewers get any of it, or only owners?
  - Restore: give other members' rows to the restorer, or match them
    back to people by email when they're on the server?

### 67. Guest linking: a guest's share in their own stats

- **Status:** idea (numbered last to avoid renumbering; belongs in B).
  Guest brews themselves are built (roadmap, "Guest brews"); this is what
  was left.
- **Why:** a guest who is also a member (a partner in the same workspace)
  still sees only the brews they logged. What others brewed for them
  doesn't reach their Insights, recaps or Coffee Wrapped (65).
- **Approach:**
  - Link a guest to a member of the same workspace, so that member's share
    counts in their own stats and recaps, and Stats `mine=1` matches brews
    made for them.
  - Letting a barista link anyone would fill another member's Insights and
    recaps unasked, so the member accepts an invite (or links themselves)
    before it counts. Builds on the workspace invites (`workspace_invites`).
  - Backups leave the link out. Only mine (CLAUDE.md rule 13) changes
    meaning here.
- **Size:** M.
- **Depends on:** nothing; 65 (Wrapped) should use its shares.

### 68. Year in Coffee video

- **Status:** idea, deferred (numbered last to avoid renumbering; belongs
  in E).
- **Why:** the slides (65) are fun to watch, but can't be sent on; a short
  video with the song can.
- **Approach:** recorded in the browser, so the server does nothing: each
  slide drawn to a canvas, `canvas.captureStream()` plus the song's audio
  track into `MediaRecorder`, saved as WebM (MP4 on Safari) and shared
  with the Web Share API where there is one. Drawing slides to a canvas
  also gives 65's shareable PNG. Server-side ffmpeg was ruled out (CPU,
  queue, storage, decoding untrusted files).
- **Size:** M.
- **Depends on:** 65 (slides, song).

### 69. Year in Coffee: richer slide animations

- **Status:** idea (numbered last to avoid renumbering; belongs in E).
- **Why:** the slides (65) animate today with a count-up, growing bars,
  rows stepping in and confetti on the summary. Fine, but every slide
  moves the same way; more varied motion would make the year feel like
  a show rather than a list.
- **Approach:** ideas to pick from, each slide its own:
  - Transitions between slides that differ by card, not one fade.
  - Busiest month and weekday as charts that draw themselves; favourite
    hour on a clock face whose hand sweeps round.
  - Origins on a map that lights up country by country.
  - Top flavors blooming out of the flavor wheel.
  - Coffee used and volume drunk as a jar or cup that fills.
  - The summary card assembling from the earlier slides' figures.
  - Timed to the song's beat where the built-in track allows.
  - Still CSS (or the Web Animations API) with no new library unless one
    earns it; `prefers-reduced-motion` keeps everything still, as now.
- **Size:** M (per slide, S each).
- **Depends on:** 65 (slides). Worth doing before 68 (video), so the
  video records the richer motion.

### 70. Quick entry page for logging brews

- **Status:** idea (numbered last to avoid renumbering; belongs in B).
- **Why:** the full brew form is a lot to scroll through when only a few
  numbers are missing after a brew. A focused page that asks just for
  those is faster at the bench.
- **Approach:**
  - An optional Quick entry page (switchable, like other optional
    features). For a brew, it asks one at a time for the fields the
    person has marked as required for quick entry (e.g. total water,
    yield, Brix) that are still empty, skipping ones already filled.
  - The person picks which fields count and their order.
  - Order inheritance: a brewer can set its own order; a recipe can
    override its brewer's; with neither, the person's default applies.
  - Uses the field registry (`frontend/src/lib/fields.ts`), so hidden
    fields never come up.
- **Size:** M.
- **Depends on:** nothing.
- **Open questions:** is the required list per person or per workspace?
  Does a brewer/recipe override only the order, or also which fields are
  asked? Where is it reached from (after Finish on the timer, from a
  Journal entry with blanks, both)?

### 71. Cupping

- **Status:** idea (numbered last to avoid renumbering; belongs in B).
- **Why:** cupping judges a coffee apart from how it was brewed, and
  compares several coffees side by side. Today only brews are logged.
- **Approach:** a cupping session: several beans (or roasts) on one
  table, each scored on a cupping form (fragrance/aroma, flavor,
  aftertaste, acidity, body, balance, sweetness, overall, defects, total)
  with flavor wheel notes. Shown on each bean's page and in Insights.
  New tables go into backups (CLAUDE.md rule 8).
- **Size:** M–L.
- **Depends on:** nothing. Covers 41 (cupping notes per roast) for home
  roasters; merge the two when picked.
- **Open questions:** which form (SCA, the newer CVA, or a simple
  custom one)? Does it feed the AI's context (rule 9)?

### 72. Experiments (Insights → Experiments)

- **Status:** in progress: phase 1 built (branch `experiments-data`),
  phase 2 built (branch `experiments-apart`), phase 3 built (branch
  `experiments-tab`; a deleted experiment's cups stay apart), phase 4
  built (branch `experiments-results`: results across finished runs per
  template, split by roast, process or brewer kind), phase 5 built
  (branch `experiments-ai`: the `experiments` AI switch, results in
  analyses, suggestions, chat and recaps, learning from finished runs
  (always proposed), and Try as an experiment on chat cards). Done.
  Numbered last to avoid renumbering; belongs in E.
- **Why:** people want to learn what they like (hotter or cooler, shorter
  or longer ratio) and what each change does to the cup. Today the brews of
  a comparison are scattered in the Journal, and the chat's experiment
  cards (22) lose their experiment flag on accept.
- **Decided:**
  - An **Experiments** tab in Insights, with Only mine (on by default).
  - **Templates** say what to test: built-in defaults from the research
    (code constants, like `RESEARCH_FINDINGS`) plus the workspace's own.
    An option is a number (temperature, ratio, grind steps, dose, water
    profile, rest days) or a whole recipe (bloom, pours, step temps).
  - An **experiment** is one run of a template on one bean and brewer
    (and base recipe). Brews stay normal brew logs, linked by
    `experiment_id` and `experiment_option`.
  - Tasting **side by side** (every option in one session, optionally
    blind until all are rated) or **spread out** (one option per brew).
  - Each cup gets the preferred pick, a rating, and 1–5 **taste
    attributes** (sweetness, acidity, body, bitterness, clarity), stored
    on the brew log so they're usable outside experiments too.
  - Results on the page (wins and attribute means per option, by roast,
    process and brewer kind) **and** for the AI: a switchable context
    key, and learned-preference proposals.
  - Deleting an experiment with brews uses the "I understand" dialog;
    abandoning one doesn't (it can be reopened).
  - **Experiment brews are kept apart** from normal brews unless
    "Count as a normal brew" is ticked (`experimentCountsAsBrew`, default
    off): out of Insights, Suggest's best match, the brew profile,
    learned preferences and the AI's brew history. They still use up bean
    stock and show in the Journal, marked. Recaps count them as their own
    category either way ("12 brews this week, 3 of them experiments"),
    and among the brews too when ticked.
- **Default templates** (evidence shown on each): water temperature 88 vs
  93 °C; light roast 90 vs 99 °C (open question); dark roast 85 vs 93 °C
  (expert only); ratio 1:15 vs 1:16.5; espresso 1:2 vs 1:2.5; grind one
  usual step finer vs coarser; sour cup: shorter ratio vs finer grind
  (open question); bloom 30 vs 90 s; bloom 2× vs 3× dose; 2 pours vs 5
  pulses; 4:6 first-pour split; cold vs hot bloom; two water profiles;
  rest at ~7, ~14 and ~21 days. None for magnesium (contradicted) or RPM
  (conjecture). Sources: `docs/research/`.
- **Phases** (one branch each): 1 data and API (tables, brew-log columns,
  backups, docs `api/experiments.md`; built); 2 keep experiment brews
  apart: one shared "counts as a brew" condition applied wherever brews
  are read for figures (`shared/src/statsRows.ts`, the frontend Yearly tab
  `lib/recap.ts` and Your Year in Coffee `shared/src/yearInCoffee.ts` in
  step, rule 15; `worker/src/` brewProfile, suggestContext, context, chat,
  recaps, learnPreferences; `backend/src/routes/suggestHistory.ts`), plus
  the recaps' experiment count; built (the AI recap summary and chat
  period leave experiment cups out until 5); must land before 3; 3 the tab, runs,
  blind tasting, custom templates and the "Count as a normal brew"
  checkbox; 4 results; 5 the AI (context key, learned preferences, chat
  cards start an experiment).
- **Size:** L.
- **Depends on:** nothing; builds on 20 (learned preferences), 21
  (research settings) and 22 (experiment cards).

## C. Recipes

Building recipes: their steps, timings, target window and yield.

### 10. Grinder starting points and methods it can't do: review and merge

- **Status:** done (branch `grinder-starting-points`, merged into `dev`
  2026-11-20, migration 0136; roadmap: "Grinder starting points and
  methods it can't do"). The open questions below stay for a follow-up.
- **Why:** a recipe's grind starting point was typed by hand for every
  recipe and grinder, and every grinder showed in every picker, an
  espresso-only one included.
- **What's built:**
  - Grinder form: a general **Starting point**, and **Add method/style
    starting point** rows (a whole method, or one of its styles). A style's
    row beats its method's, which beats the general one.
  - **Can't grind for** per method: the grinder is hidden from that
    method's grinder pickers (recipe rows and default grinder, brew setup,
    brew log edit). Whatever already uses it keeps it.
  - A new recipe grinder row fills in the grinder's starting point; brew
    setup falls back to it last, with its own hint. The AI context is
    unchanged.
  - Docs (`docs/api/grinders.md` §3b, schema, a roadmap entry on the
    branch) and tests; `npm test` passed.
- **Size:** S to finish: click through it in the browser, then merge.
- **Depends on:** nothing.
- **Open questions:**
  - Include brewers as well? E.g. a starting point per brewer (a V60 and a
    Switch on the same grinder), or marking which brewers a grinder can't
    be used with, beside or instead of whole methods. The prep tools'
    "offered for" (methods plus brewers, `OfferedFor.vue`) is a pattern to
    follow. Which order wins: brewer, style, method, general?
  - Left out for now: typical starting points for well-known grinders
    (pairs with 4), and offering to update recipes still on an old
    filled-in value when a grinder's starting point changes.

---

## D. AI suggestions

What the analysis worker sends to the LLM and what comes back.

### 11. Build bar items from plain text (AI)

- **Status:** idea
- **Why:** recipes, drinks and other bar items often come as text: a
  roaster's brew guide, a recipe from a video description, a drink from a
  café menu, notes in a messages app. Retyping them into the Add pages is
  slow.
- **Approach:**
  - Paste text (or later a photo of it) on an **Import from text** page and
    say what it is (recipe, drink, ingredient, brewer, bean…), or let the AI
    tell.
  - A worker job (BullMQ, like the analysis) asks the LLM, with Structured
    Outputs, to turn it into the **list import format**
    (`docs/api/backup.md` §2b, "By list"), filling
    only what the text says.
  - The result opens the import preview, or the matching **Add** page
    prefilled, with what was filled marked. The user edits, then adds it
    as usual; nothing is saved without that step.
  - Names that match existing items (a brewer, an ingredient) are linked,
    as in the list import.
- **Size:** M
- **Depends on:** nothing (the import format and preview are built).
- **Open questions:**
  - One item per paste, or several (a guide with three recipes)?
  - Should it take a URL and fetch the page, or only pasted text?
  - Units and step types the text describes loosely ("pour to about 100 ml,
    wait 30 s"): how sure must the AI be before filling a field?

### 12. Review and test the espresso dose and shot weight suggestions

- **Status:** planned
- **Why:** dose and shot weight changes for espresso (roadmap: espresso dose
  and shot weight suggestions, prompt `2026-10-c`) were built and unit
  tested, but haven't been tried on real brews: nobody has checked that the
  AI picks a sensible lever, or that the brew page applies it as expected.
- **Approach:**
  - **Eval on real shots:** `npm run eval -w worker -- snapshot`, then
    `run --label after` and `compare baseline after`
    (`docs/api/llm-contract.md` §9, "Evaluating changes"). Look at the
    espresso brews: does it change the ratio when the grind is right but
    the cup is off, and the grind when the shot ran fast or slow? Are the
    sizes sensible (about 0.5–1 g dose, a few grams of shot weight)? Does
    it ever suggest both, or a dose the basket can't hold? Filter brews
    should never get dose or shot weight changes.
  - **In the app:** analyze an espresso brew; check the suggestion card
    ("Dose +0.5 g", "Shot weight +4 g") and the journal entry. On the brew
    page, "Suggest parameters" for that bean: the Starting point shows the
    new values, and the shot's dose, ratio and target weight are set to
    them (a shot that wasn't weighed only gets the dose). Check a recipe
    that differs from the analyzed brew's, and that "Reset to recipe" still
    works.
  - **Rate the results** 👍/👎 on a few shots, so later prompt changes can
    be compared against them.
  - Adjust the espresso section's wording in `worker/src/prompt.ts` if the
    advice reads worse (bump `PROMPT_VERSION`), and note what was found in
    the roadmap entry.
- **Size:** S
- **Depends on:** a few rated espresso brews to analyze.
- **Open questions:**
  - Should pre-infusion and profile changes become fields after all, if
    `nextStep` keeps suggesting them?
  - Should the brew page say when it changed the shot because of the
    suggestion (like it does for the grind)?

### 13. Review how flavor wheel inputs reach the AI

- **Status:** on hold until the real brews are imported (see Depends on);
  the eval can already run with and without picks
- **Why:** the wheel was built to give the AI a fixed vocabulary, but
  nobody has checked that the picks change its advice for the better, or
  how it weighs them against the tasting notes and the rating.
- **What we found** (checked 2026-11-08):
  - `flavorsFor` (`worker/src/context.ts`) sends each pick as text with its
    place on the workspace's own wheel (or the built-in one), e.g.
    `"Blueberry (Fruity › Berry)"`, in wheel order. Analysis, Suggest
    parameters (for each brew before) and the bean review all use it.
  - The prompt's `flavors` section (`docs/api/llm-contract.md` §9) goes
    further than "read them with the tasting notes": the wheel can be the
    workspace's own, so go by meaning, not group names; a broader pick is
    less specific, not weaker; sour, fermented or green picks often mean
    under-extraction, harsh, ashy or bitter ones over-extraction or the
    roast, off flavors (papery, musty) the beans or filter; compare with
    `flavorProfile`. It's only sent when a brew has picks.
  - Flavors are always sent (`worker/tests/aiDetails.test.ts`), with no
    switch under Settings → AI, while the roaster's `flavorProfile` has one.
  - A pick carries no intensity, so one faint note reads the same as a
    dominant one (see 7).
  - As of 2026-11-08 only one rated brew has picks, so the eval can't say
    much yet. It shows two things to check: a pick whose key left the wheel
    keeps its old saved place, so one brew sent `"Nutty (Nutty/Cocoa)"`
    beside `"Walnut (Nutty & cocoa › Nutty)"` (same group, two names); and
    broad picks sit beside narrower ones on the same branch (`Stone fruit`
    with `Apricot` and `Cherry`), which the prompt reads as "less
    specific", not as a second note.
- **Approach:** with the eval (`docs/api/llm-contract.md` §9, "Evaluating
  changes"): `snapshot --with-flavors`, then `run --label flav` against
  `run --label noflav --without flavors` (and `--without places` for labels
  only), each also with `--suggest`; `compare` the pairs and adjust the
  prompt if picks make the advice worse (bump `PROMPT_VERSION`).
- **Size:** S
- **Depends on:** a good number of rated brews with flavors picked
  (`snapshot --with-flavors` shows how many; one on 2026-11-08). The real
  ones are on the hosted instance used day to day, so first import those
  brews and ratings into this database, then run the eval.
- **Open questions:**
  - Does the place on the wheel help, or would the label alone do?
    (`--without places`.)
  - A workspace's own wheel, whose groups may mean something else: the
    prompt already says to go by meaning, not group names; check it holds
    on a custom wheel.
  - Should the picks be switchable under Settings → AI (CLAUDE.md rule 9)?
  - Should the picks be compared with `flavorProfile` more directly, as a
    "how close to the roaster's notes" reading?

### 14. Test whether the usual grind adjustment helps

- **Status:** idea
- **Why:** grinders now have a **Usual adjustment** (roadmap: usual grind
  adjustment per grinder) and a `usualAdjustment` prompt section that sizes
  grind moves by it. Nobody has checked that the advice gets better: that
  the AI's grind moves (in `nextStep`, the reasoning and Suggest's
  `grindSetting`) land near the usual amount for a clear miss, go smaller
  when a brew is nearly there, and don't just repeat the number.
- **Approach:** with the eval (`docs/api/llm-contract.md` §9, "Evaluating
  changes"): add `--without usualAdjustment` to `worker/src/eval.ts` (it
  only knows `flavors` and `places` today), set the usual adjustment on the
  grinders the real brews used, then `run --label usual` against
  `run --label nousual --without usualAdjustment`, each also with
  `--suggest`, and `compare` them. Then use it on real brews for a while:
  do the suggested moves match how far you'd actually turn the dial, and
  do brews dial in sooner? Adjust the prompt section if not (bump
  `PROMPT_VERSION`).
- **Size:** S
- **Depends on:** rated brews on grinders with a usual adjustment set; like
  12, the real ones are on the hosted instance, so import them first.
- **Open questions:**
  - Does the AI still go down to one step when a brew is close, or does it
    always move the usual amount?
  - Does Suggest's `grindSetting` move by it from the last brew, or only
    the wording change?
  - The answers feed backlog 5 (per method or learned).

### 15. What isn't working well in the analysis and suggestions

- **Status:** idea; a running list. Add to it as things show up in daily
  use, and pick it up when there are enough to tune the prompt together.
- **Why:** everyday brewing turns up advice that reads wrong. Writing each
  one down as it's seen, with the brew it came from, gives the prompt
  changes and the eval something concrete to check against.
- **Noticed so far:**
  - **Leans too hard on the recipe's target temperature** (2026-11-11).
    Even a 5-star brew comes back with "raise the temperature by 3
    degrees". The target seems to be read as something to chase rather
    than a starting point.
  - **Too drastic for a brew that's already good** (2026-11-11). A highly
    rated brew, especially 5 stars, with no real complaint in its notes
    still gets big changes. It should say something like "looks like
    you're pretty close to on track; here are a few things you could
    try", and keep those small.
  - **Thin body gets a longer ratio** (2026-12-01, daily brews on the
    test machine). A note of thin body comes back with "Longer ratio"
    (more water) for the next brew. The research says the opposite:
    body follows strength (TDS), so thin or weak wants a **shorter**
    ratio (`docs/research/strength-water-rest.md`; `shared/src/experiments.ts`
    "a shorter ratio is stronger and heavier"). A longer ratio is only
    backed for sour **and** strong/heavy/high TDS (Batali et al. 2021,
    rule at `shared/src/research.ts` ~91); sour and thin is
    under-extraction (finer, longer contact, more agitation). The one
    case for more water, that a longer ratio raises EY in pour-over, has
    no controlled study (`strength-water-rest.md` open questions).
    Likely cause: the `leverOrder` rule (`shared/src/research.ts` ~60)
    says "the ratio for strength (weak or strong, thin or heavy)" with
    no direction, and the only pour-over ratio direction in the prompts
    is "longer ratio (more water)", so the model carries it over to
    "thin". Espresso (`shared/src/aiPrompt.ts` ~273) and immersion do
    state the direction. Likely fix: spell it out in `leverOrder` ("weak
    or thin wants a shorter ratio, less water; strong or heavy a longer
    one"), bump `RESEARCH_VERSION`/`PROMPT_VERSION`, add a test. Not yet
    checked: whether those brews also had sour notes or a high TDS, in
    which case the line-91 rule fired as written.
    **Checked on the imported workspace (2026-12-01, `jordbux-12-01-26`,
    59 brews, 55 Suggest runs):** the brew analyses get it right: after
    all three recent thin cups they said finer (11-16, EY 17.6%) or a
    shorter ratio (both 11-29 cups). The longer ratio comes from
    **Suggest parameters' second route**: 9 of 55 runs offer "Slightly
    longer ratio" / "Lighter cup" / "A little more water", only 1 offers
    a shorter one (12-01, after the thin Switch cup, correctly). Three
    of the nine are backed by a high TDS (11-18, 11-25, 11-27); the rest
    are "explore a lighter cup" with no fault to fix, citing
    `leverOrder`. The one tied to a thin cup is 11-16 02:40 (Soup): the
    alternative route repeats an own 4.5-rated brew at 4.73 vs 4.5,
    i.e. `ownPattern` outranking the thin note. The 11-30 Zuppa Lunga
    "Explore a longer ratio" came after the thin 11-29 Zuppa Lunga cup
    but on a new bag (Kenya Nyeri Igutha AB), and that thin brew wasn't
    in its request. So the fix is less "thin means longer" and more:
    (1) state the ratio direction in `leverOrder`, (2) stop the second
    route defaulting to "a bit more water" as exploration, (3) a
    same-bag thin note should outweigh repeating an own best brew's
    longer ratio. **Prompt changed (2026-12-01, `2026-12-a.r3`):** all
    three in `leverOrder` and `suggestOutput`. **Eval (2026-12-01,
    `eval/thin-before.json` vs `thin-after.json`, 12 brews from the
    import, `--suggest`, one run each):** "explore a longer ratio" with
    no fault to fix went from 2 to 0 (longer-ratio routes overall 5 to
    4); the one setup after a thin cup that
    ignored body now shortens the ratio (4.73 to 4.4); the other thin
    follow-ups lean on a finer grind or the batch's already shorter ratio;
    longer ratios that remain are each tied to a high TDS or an own
    5-star cup on the same bag. **Dummy-brew eval (2026-12-01,
    `worker/src/evalRatio.ts`, workspace `eval-ratio`, 24 setups × 5
    runs per prompt, `eval/ratio-score.md`):** a plain thin or thin-sour
    cup never got a longer ratio on either prompt (100%), so "thin means
    more water" wasn't the bug. The bugs: a 5-star cup with no fault
    got a longer-ratio route in 80% of setups on the old prompt vs 7% on
    the new; a thin cup after an earlier 5-star brew at a longer ratio
    got a longer route 100% on the old vs 7% on the new. Sour-and-strong
    still gets a longer route (93% both); overall 77% → 98%. Still to
    do: watch new Suggest runs on the test machine.
- **Approach:** for each entry, find brews that show it and check it with
  the eval (`docs/api/llm-contract.md` §9, "Evaluating changes"): `run
  --label before`, change `worker/src/prompt.ts` (bump `PROMPT_VERSION`),
  `run --label after`, each also with `--suggest`, then `compare`. For
  the two so far: size changes by how far the rating is from the top and
  what the notes complain about, treat a top rating with no complaint as
  "keep what worked", and check how the recipe's target temperature is
  sent and worded so it reads as a starting point, not a goal.
- **Size:** S per entry, once there are brews to check it on.
- **Depends on:** nothing. Like 13, the real brews are on the hosted
  instance, so import them for the eval. Pairs with 26 (parameter and
  recipe suggestions). 16 takes on the first two entries.
- **Next step (planned 2026-12-01):** import a full copy of the
  workspace onto the dev machine, then go through the thin-body brews
  and their analyses, and review the suggestions in general (with 26)
  against how the brews went.
- **Open questions:**
  - Should a 5-star brew with no complaints get any change at all, or only
    "keep it" with optional things to try?
  - Does the temperature push come from the analysis, Suggest parameters,
    or both?

### 16. Research-based suggestions: a living research list

- **Status:** done (branch `research-suggestions`; eval p2 in
  `docs/research/README.md`)
- **Why:** the analysis and Suggest parameters treat temperature as the
  main dial and the recipe's number as a target (item 15, and the baseline
  in `docs/research/README.md`). The research says strength (ratio) and
  extraction (grind, flow, agitation) matter more. New research keeps
  coming out, so the knowledge has to be easy to extend, not baked into
  hand-written prompt text.
- **Approach:**
  - **Two layers.** `docs/research/` stays the readable record. A typed
    list in `@barista/shared` holds one entry per finding: id, a short
    rule for the AI, the lever, when it applies (method, roast, brewer),
    evidence level (peer-reviewed / controlled test / expert opinion),
    and a link to its doc entry.
  - **The prompt is built from that list:** the findings that apply to
    the brew are put into the prompt, instead of fixed sections. Adding
    research is a doc entry plus a list entry. A research version is
    recorded with each AI result (next to `PROMPT_VERSION`) so the eval
    can compare versions.
  - **The rewrite itself:** the lever order (ratio for strength; grind,
    flow and agitation for extraction; temperature as a trim chosen from
    roast and taste), "keep what worked" on top ratings, changes sized by
    the rating gap, and drop or soften `altitude` and the magnesium line
    in `water`. Expert-opinion findings only appear as labelled
    experiments.
  - Eval against the baseline (`eval/base*.json`): `run --label p2`, with
    and without `--suggest`, then `compare`.
- **Size:** M
- **Depends on:** nothing. Answers the first two entries in 15; 17–21
  build on it.

### 17. Several routes per suggestion, and recording which was used

- **Status:** done (branch `suggest-routes`, prompt `2026-11-d`): Suggest
  parameters returns 2–3 routes and brews record the one used (evals p3,
  p5 in `docs/research/README.md`)
- **Why:** the research disagrees in places, and the disagreements often
  match personal taste (some people like a lower extraction yield, some
  higher). Offering one answer picks a side for the person.
- **Approach:**
  - Suggest parameters (and the analysis's next step) return 2–3 real
    routes instead of today's `alternatives` text (`worker/src/llm.ts`,
    `docs/api/analysis.md` §8b), each with its values, the finding(s) it
    follows (16) and a short "why".
  - **Use these values** applies the chosen route. The brew log records
    the suggestion and route it came from (`suggestionId`, `routeId`), so
    its rating tells how that route went.
- **Size:** M
- **Depends on:** 16.
- **Decided:** only Suggest parameters for now; the analysis keeps one
  next step. Its `alternatives` (another recipe, brewer or bean) stay
  separate from routes, which are values for this setup.

### 18. Like or dislike a suggestion

- **Status:** done (branch `suggest-feedback`): 👍/👎 and a reason on the
  suggestion or a route (`docs/api/analysis.md` §8b, "Feedback"), stored
  in `parameter_suggestions.feedback`. Not sent to the AI yet: that's 20
- **Why:** a rating tells how a brew went, not whether the person liked
  the advice. Some advice is wrong for them before they ever brew it
  ("I never want cooler water").
- **Approach:** thumbs up / down on a suggestion or a single route, with
  an optional reason. Stored with the suggestion, and fed into learned
  preferences (20) next to the route outcomes from 17.
- **Size:** S
- **Depends on:** 17.

### 19. Brew profile: running figures for the AI

- **Status:** done (branch `brew-profile`, prompt `2026-11-f`): sent as
  `profile` lines with the analysis and Suggest parameters
  (`docs/api/llm-contract.md` §9, "Brew profile"), switchable as
  `brewProfile`. Not yet: the Insights charts sharing
  `@barista/shared/brewProfile`, and the taste summary
- **Why:** to tell the AI as much as possible in as few tokens as
  possible. Figures that can be worked out from the database shouldn't be
  left for the AI to work out from raw brews.
- **Approach:**
  - The detailed recent brews stay as they are (the number the person
    picks under Settings → AI, 5 by default). The profile is extra
    context on top.
  - Per person, and per recipe and bean, kept up to date as brews are
    logged: best-rated TDS/EY range, rating against temperature per roast
    level and brewer, usual drawdown per recipe and dose, rating against
    effective roast age per bean, and how earlier suggestions and routes
    turned out (17).
  - Sent as a few compact lines. The AI keeps doing what numbers can't:
    tasting notes, flavours, rating comments, photos. Optionally a short
    taste summary condensed from older notes now and then, so they aren't
    re-sent each time.
  - Shares its calculations with the Insights charts from the research
    (personal control chart, rating against temperature, ratio, drawdown
    and roast age), so both show the same numbers.
  - A new context field: classify it under Settings → AI (CLAUDE.md rule
    9); a stored table goes in backups (rule 8).
- **Size:** M–L
- **Depends on:** 16; the route outcomes need 17. Overlaps with 23 (save
  insights for the AI).
- **Decided:** computed when a job runs, from the latest 500 rated brews:
  no table to keep in step or back up, and cheap at that size. The taste
  summary needs an AI call of its own, so it waits (maybe with 23).

### 20. Learned preferences

- **Status:** done (branch `learned-preferences`, prompt `2026-11-g`;
  docs/api/auth.md §1d, llm-contract.md §9g)
- **Decided:** a small AI job learns the list (it can read vote reasons);
  it runs after each like or dislike and each analysis (a person setting,
  default on) and on Update now, skipping the call when nothing is new.
  Changes wait as proposals by default (a person setting can apply them).
  Personal lists live on the user like Your AI prompt (not in workspace
  backups); the workspace's own lines are a setting owners edit, in
  backups. The latest 5 votes also go straight into suggestions, so a
  dislike counts before the list catches up. One switch,
  `learnedPreferences`, covers it all and stops learning there.
  Then: a per-person **Learn about me** switch (on by default; off hides
  feedback and sends nothing about them); a 👎 counts as accepting what's
  learned from it; feedback lives in a small dialog behind a Feedback link
  under analyses and suggestions, and analysis feedback (with a reason and
  who gave it) feeds learning too.
- **Why:** over time the app should learn what each person likes and stop
  re-proposing what they turn down.
- **Approach:**
  - A list of preferences, each with how many brews back it ("prefers
    19–20% EY", "turns down cooler-water ideas"), built from route
    outcomes (17), likes and dislikes (18) and the brew profile (19).
  - Sent with the analysis and suggestions. Viewable and editable like
    Your AI prompt (`docs/api/auth.md` §1c).
  - **Per person, with optional workspace preferences;** the person's
    win where they conflict.
  - A user setting chooses whether the AI may update the list on its own
    or only proposes changes the person accepts.
  - In backups (rule 8); a new AI context field (rule 9).
- **Size:** M
- **Depends on:** 17, 19; 18 adds to it.

### 21. Research settings, and adding your own research

- **Status:** done (branch `research-settings`; `docs/api/research.md`
  §1f, migration 0128). Settings → AI → Research: every built-in finding
  on, off or only as an experiment, per person over the workspace's
  default, with a note; own findings per person (private) and per
  workspace (shared, owners), in a fixed schema the server checks;
  "Research updated" notice per `since` version. Experiment-mode findings
  are listed by `experimentFindings` for the chat's experiment cards, not
  yet wired there.
- **Decided:** own research is a fixed schema (title, text, levers,
  evidence incl. "own", scope, source, mode), not free text; pasted free
  text is turned into draft cards by an AI job (llm-contract.md §9h) the
  person confirms card by card, with the evidence level capped by what the
  text claims and a source kept only when the text names it. The
  "ready-made prompt to copy into any chatbot" was dropped in favour of
  that: the workspace's own AI does it, and the server checks the schema
  either way.
- **Why:** an advanced user may want to leave out a finding that skews
  their results, now or after a later research update, and add research
  the app doesn't have.
- **Approach:**
  - Settings → AI lists every finding (built-in and their own), each on,
    off or "only as an experiment", with an optional note. When a
    built-in finding changes in an update, they're told, not silently
    changed.
  - **Your own research:** a ready-made prompt to copy into any chatbot,
    which returns findings in the app's format. They paste the result into
    a box; the app checks it, shows it as cards to review and saves it as
    their own (marked as theirs). Per person like the prompt settings, with
    workspace research possible as in 20.
  - Pasted text reaches the AI prompt, so it's length-capped and framed as
    data, never instructions.
  - In backups (rule 8).
- **Size:** M
- **Depends on:** 16.
- **Open questions:** how strictly to validate a pasted finding (a fixed
  schema with an evidence level and source, or free text with a cap)?

### 22. Step changes in a recipe (cold bloom, staged temperatures)

- **Status:** done (branch `experiment-cards`, merged into `dev`). Decided approach: experiment cards in the AI
  chat. A `recipeChange` or `newRecipe` proposal carries `experiment: true`
  and the card shows an "Experiment" badge; the chat prompt gets the
  experiment research findings as ideas (`CHAT_EXPERIMENTS`). No new brew
  fields, no migration (`docs/api/chat.md` §12, `llm-contract.md` §9e).
- **Why:** the research has ideas that change single steps: a cold or
  cool bloom, hot-then-cool staging, bloom size and length, pour count.
  Most are expert opinion only (`docs/research/cold-bloom-low-temp.md`,
  `agitation-pour-structure.md`).
- **Approach:** maybe better as a conversation than a Suggest output: an
  AI chat in Insights that proposes a step-by-step experiment as a recipe
  card, labelled as an experiment. A structured output (`stepChanges[]`
  with step temperature, duration, water) would need per-step values on a
  brew, which only `stepTempShiftC` covers today (rules 6 and 8 if a field
  is added).
- **Size:** M
- **Depends on:** 17; after 20 so the experiments can be learned from.

---

## E. Insights

### 23. Save insights for the AI

- **Status:** idea
- **Why:** the Insights page shows patterns (this bean rates higher past
  two weeks of rest; ratings drop above 95 °C on this grinder), but they
  vanish when the page closes. Nothing carries them into the AI analysis
  or suggestions, which work from the brew and its brew history
  (`docs/api/llm-contract.md` §9), not from patterns across the workspace.
- **Approach:** to work out; a starting sketch:
  - A **Save** button on a chart card (and on an Explore view) that stores
    what it showed: the tab or Explore picks, the filters, the figures
    (r and n, the group averages), and a note from the person ("rest
    this bean 14+ days").
  - A list of saved insights to look back on, edit the note, or remove
    one; maybe under Insights as its own tab.
  - The AI sees the saved ones that apply to the brew it's analyzing (same
    bean, roaster, grinder, recipe or method), as a new switchable detail
    under Settings → AI (CLAUDE.md rule 9).
  - The figures are a snapshot; re-running the same view later could show
    whether the pattern still holds.
- **Size:** M
- **Depends on:** nothing (Insights is built).
- **Open questions:**
  - Save the snapshot, the view (filters + picks, re-computed each time),
    or both?
  - Per person or for the whole workspace? Who can delete one?
  - Which saved insights reach the AI, and how many before the prompt gets
    long? Does the AI get the figures, the note, or both?
  - Should the AI be able to suggest insights itself from the stats rows
    (a "what stands out?" request), saved only when the person keeps one?
  - Does it go in backups (CLAUDE.md rule 8)? It's a new table, so yes or
    a deliberate no.

### 24. Cold brew batches skew the caffeine and volume figures

- **Status:** in progress
- **Why:** a brew log is one batch, and it doesn't say how much of it was
  drunk or when. A big cold brew counts its whole dose on the day it's
  logged, so one 1 L batch shows as a huge day and a huge "brew", and pulls
  up Caffeine Total, Caffeine/Brew and Caffeine/Day (`docs/api/stats.md` §11,
  "How the client counts"). Volume drunk has the same problem.
- **Measured (2026-11-09):** small so far. 2 cold brews of 49 brews (40 g
  each, 80 of 1,149 g) were about 7% of the caffeine; the average dose per
  brew went 23.5 g → 22.6 g without them. Built anyway, because servings
  are worth logging for their own sake (dilution vs. rating).
- **Done:** the servings API (branch `brew-servings`, migration 0117,
  `api/brew-servings.md` §6c): `brew_servings` and their flavors, Batch
  finished (`PUT …/batch`), `servingCount`/`pouredGrams` on a brew log, in
  backups. Any owner or barista pours from any batch; a serving is changed by
  its logger or an owner. Deleting a batch with servings will confirm with
  "I understand" (rule 7, agreed; built with the UI).
- **Done:** the batch's journal entry (branch `servings-ui`, migration
  0119): stock line, Log a serving (water pre-filled from the batch's served
  dilution, Concentrate made first on an unweighed batch), the servings with
  edit/delete, Batch finished / Reopen; "≈ … left" / "Finished" on Journal
  cards; deleting a batch with servings lists them and asks for "I
  understand". A batch can be **diluted in the jar** (`jarWaterGrams`):
  servings then pour ready to drink and share the jar (yield + water).
- **On trial:** "In the fridge" on the Brew page (`FridgeCard.vue`): open
  batches with what's left, Log a serving and Finished. Kept or dropped
  after using it for a while.
- **Done:** Finish on a long batch asks for the concentrate made, and a
  finished batch without one shows the estimate with "≈" and an Add yield
  nudge; `lib/batch.ts` has the yield, share and stock math (branch
  `batch-yield`).
- **Done:** unmeasured brews' volume in Insights and recaps is estimated
  with the brewer's grounds retention (typed, else learned from its latest
  measured brews), else the roast level's (branch `stats-brewer-retention`).
- **Approach (agreed):** a finished cold brew batch is stock, and each glass
  is logged as a serving taken from it.
  - **Which batches:** long styles only (`LONG_STYLES`: cold brew, Kyoto
    drip), once finished (not steeping).
  - **A serving:** new table `brew_servings`, child of the batch's brew
    log: who logged it, when, **concentrate** and **diluent** amounts (the
    ratio is worked out from them), diluted with, rating, tasting notes and
    flavor-wheel picks.
  - **Stock:** the batch's yield (measured, else estimated) minus its
    servings' concentrate, never below 0. **Batch finished** marks it empty
    (poured out or done); it then leaves the in-stock list.
  - **The yield matters:** a serving's share is its concentrate ÷ the larger
    of the yield and everything poured (`servingShare`, `lib/batch.ts`), so
    shares never add up past the whole batch. An unweighed yield is
    estimated (brewer's retention, else roast) and shown with "≈". Finish
    asks for the **concentrate made** (skippable), and so does the first
    serving on a batch without one.
  - **Counting:** once a batch has a serving, only its servings count, each
    with its share of the batch's dose (caffeine) and its diluted volume, on
    the day and under the person who logged it. The unlogged rest never
    counts. A batch with no servings counts in full on its brew day, as now.
  - **AI:** a batch's servings reach its analysis and the brew history, as
    a new switchable detail under Settings → AI (CLAUDE.md rule 9).
  - **Also:** backups (rule 8: a child table, in `BACKUP_TABLES`); deleting
    a batch that has servings may need the confirm dialog (rule 7: ask
    first).
  - **Branches:** servings API (schema, routes, backup, tests) → the batch's
    journal entry (stock, Log a serving, Batch finished) → Insights and
    recaps counting servings → the AI.
- **Size:** L
- **Depends on:** nothing. 29 (ingredient stock) may later share the stock
  idea.
- **Open questions:**
  - Keep the Brew page's "In the fridge" card? (on trial, see above)

### 25. Test AI chat fully in the browser

- **Status:** planned
- **Why:** AI chat is built (roadmap, "AI chat in Insights") and covered by
  unit and route tests, but it hasn't had a full pass in a real browser, on
  a desktop and a phone, against both AI providers.
- **Approach:** an extended test pass, fixing what turns up on branches off
  `dev`:
  - Messages and formatted replies (tables, lists, code, links; HTML shown
    as text), streaming, reconnecting mid-reply, Retry on a failed reply.
  - The attach picker: each tab, the Brews filters, Select all and the
    `chatMaxAttachments` limit, unticking, the folded chips, Charts under
    their own filters.
  - Photos picked, pasted and dropped; the vision model used.
  - The phone drawer and the full-screen layout.
  - Settings → AI (the attachment limit), AI chats (a person's limits and
    the server's), purging, export and import, and both on/off switches
    (the workspace's and a member's).
- **Size:** M (the testing; fixes as they come).
- **Depends on:** nothing.
- **Open questions:** none.

### 26. Review and refine parameter and recipe suggestions

- **Status:** idea (recipe step checks and guidance done, see the roadmap:
  "Checks and step guidance for AI recipe proposals")
- **Why:** the AI suggests brew values in two places: **Suggest
  parameters** on the brew page (`docs/api/analysis.md` §8b) and chat
  proposals. The chat's recipe steps are now checked and flagged; Suggest's
  values haven't been judged. The 36 local suggestions look plausible but
  samey: the next step mostly restates the values, the temperature swings
  between 89 and 93 °C, and the ratio is rarely set.
- **Approach:**
  - **Review the recipe step checks after testing them in use:** do real
    chat proposals get flagged, and are the warnings right (no false alarms
    on recipes you'd brew, nothing bad slipping through)? Does the 2026-11-b
    chat prompt hold up on the hosted instance and the other provider? Tune
    the thresholds in `@barista/shared/recipeChecks` or the prompt from what
    turns up.
  - Run the eval's Suggest mode (`run --suggest`, `docs/api/llm-contract.md`
    "Evaluating changes") on the current prompt and judge the grind steps,
    temperatures and ratios against how the brews went; tighten the Suggest
    prompt where it goes wrong and bump `PROMPT_VERSION`.
  - Chat proposals for long cold styles: the proposal schema has no steep
    hours, steep temperature or dilution, so a cold brew proposal can only
    say the steep in its text. Add them (as `recipes.md` §5 has them) if
    cold brew proposals come up.
  - Watch for replies that describe a recipe with no card: one eval run had
    4 of 8 (before the prompt asked for the block), later runs none.
- **Size:** M
- **Depends on:** nothing; pairs with 12 (espresso dose and shot weight).
- **Open questions:**
  - Should a "next brew" proposal also set the dose and water, not only
    grind, temperature and ratio?
  - Should the recipe form point out where a proposal differs from the
    saved recipe?
  - Do the step checks need tuning once real proposals with warnings show
    up (thresholds in `@barista/shared/recipeChecks`)?

### 27. Add charts to chat from their cards

- **Status:** done (`docs/api/chat.md` §12, "Add to chat"). Each card adds
  its chart to a tray kept across tabs; the tray's Open chat starts a new
  chat with them all, as opening the Chat tab already does; picking an
  earlier chat from the list keeps them attached.
- **Why:** charts can be attached from the chat's picker (Charts tab), but
  the question usually comes up while looking at the chart itself.
- **Approach:** an **Add to chat** button on each chart card puts the chart
  in a tray that opens the Chat tab with them attached, under the page's
  filters. The snapshot is the one the picker sends (`lib/chartHarvest.ts`,
  `docs/api/chat.md` §12), so only the hand-over is new: the Chat tab reads
  the charts from a store and starts with them attached.
- **Size:** S
- **Depends on:** nothing (attaching charts is built). Shares its snapshot
  shape with 23.

### 28. Review weekly and monthly recaps after testing (built)

- **Status:** built (roadmap: Weekly and monthly recaps); kept here to
  review after a testing period (`docs/api/recaps.md` §11c).
- **Why:** Insights shows patterns when you go looking; nothing tells you
  how the week or month went: how much you brewed, what rated best, which
  beans were opened or finished.
- **Approach:**
  - **Review phase 1 after a testing period:** do the recap's figures match
    the other Insights tabs for the same dates? Are the right tiles there,
    and is anything missing (problems logged, grind changes, beans coming
    into their rest window)? Does the period navigation and the "Only my
    brews" switch work as expected? Is the Settings → Recaps page clear?
  - **Review the banner after a testing period:** does it show when
    expected (and not for an empty week), is it unobtrusive enough, and do
    opening, dismissing and the day limit take it away as they should?
  - **Review the notification after a testing period:** does it arrive on
    time in your time zone, once, with the right figures, and does its
    link open the right recap? Is the message worth having, or too terse?
  - **Review the AI summary after a testing period:** are the summaries
    right and worth reading (nothing invented, the "one thing to try"
    useful), is automatic mode worth its tokens, and should the prompt be
    editable under Your AI prompt? `npm run eval -w worker -- recap` reruns
    them on your recent weeks (llm-contract.md §9f).
- **Size:** M; L with the AI summary.
- **Depends on:** nothing; live periods in chat (roadmap) share its period
  context.

---

## F. Bar & menu

### 29. Ingredient prep and stock

- **Status:** idea
- **Why:** ingredients like orange cold foam are made in batches, and it
  would help to know what's left and when it was made.
- **Approach:**
  - Batches per ingredient: made on, amount, expires.
  - Brews made for a drink deduct its scaled amounts.
  - Structured ingredient recipes (sub-ingredients, steps) instead of free
    text.
- **Size:** L
- **Depends on:** nothing.
- **Open questions:**
  - How precise does stock need to be (exact grams, or "about half left")?
  - A finished cold brew batch as stock, each glass taken from it and
    rated, is being built under 17; ingredient stock could reuse its idea.

### 30. Drink categories: what else they could do

- **Status:** idea
- **Why:** categories now live on the Drinks page and only group drinks when
  brewing (roadmap: drink categories move to the Drinks page). Two ideas
  from that item weren't built.
- **Approach:** decide the open questions first; each is small.
- **Size:** S
- **Depends on:** nothing.
- **Open questions:**
  - Should the menu builder offer "add a whole category" as a shortcut,
    adding every drink in it to a menu section?
  - Should a category also order the drinks inside it on the brew page
    (today they're sorted by name)?

### 31. The guest menu as its own app

- **Status:** idea
- **Why:** a regular could add the bar's menu to their home screen and
  open it straight to `/menu/:slug`, with the bar's name, colour and logo
  (roadmap: public menu branding and sizes), instead of the journal app.
- **Approach:** a web app manifest per menu (name, `theme_color` from the
  accent colour, icons from the logo, `start_url` and `scope` the menu's
  address), linked from the guest page only.
- **Size:** S–M
- **Depends on:** nothing.
- **Open questions:** does the journal's own manifest and service worker
  get in the way (one origin, one scope `/`), and is it worth it before
  testing the installed app on phones (item 49)?

### 32. Other menu items: a photo, and becoming a drink

- **Status:** idea
- **Why:** the menu's other items (a pastry, "ask about our decaf";
  roadmap: other items on the menu) were built without these two.
- **Approach:**
  - A photo of its own, uploaded and cropped like a menu logo, shown on
    the guest menu.
  - "Turn into a drink": once the drink is set up, its menu entries become
    drink entries, keeping their place, price and name override.
- **Size:** S each.
- **Depends on:** nothing.
- **Open questions:** should drinks and brewers get photos on the menu too,
  if other items have them?

### 33. Upkeep tasks and reminders

- **Status:** idea
- **Why:** upkeep that comes round again is easy to forget: descaling the
  kettle every month, backflushing the espresso machine, cleaning the burrs.
  Notes (built, see the roadmap) hold how to do it, but not when.
- **Approach:** recurring tasks in the workspace ("Descale the kettle,
  every 4 weeks"), each with when it was last done and a **Done** button.
  Due ones remind through the notification channels (§1b, like the rate
  later reminder) and could show as a nudge on the brew page. A task could
  link to the note that says how. A new table, so CLAUDE.md rule 8.
- **Size:** M
- **Depends on:** nothing (Notes is built).
- **Open questions:**
  - By time only, or also by use (every 200 shots, every 10 kg ground)?
  - Attach notes and tasks to a piece of equipment (the grinder, the
    espresso machine) and show them on its page? Overlaps with 44
    (roasting machine upkeep).
  - Who gets the reminder: everyone in the workspace, or whoever opts in?
  - Should the AI ever see notes, or their calculators (CLAUDE.md rule 9)?

### 34. Calculator templates: how many inputs

- **Status:** idea
- **Why:** a new calculator now starts from **Blank**, with one input (see
  the roadmap, "Notes: calculators"). The other templates still have two:
  **Amount per volume** (Water and Amount per litre), **Ratio** (coffee and
  ratio) and **Dilution** (total and strength). For a fixed recipe, like
  descaling at 20 g per litre where only the tank volume changes, the
  second input is in the way: you remove it and write the strength into the
  formula (`volume * 20`).
- **Approach:** to decide; options so far:
  - Amount per volume asks only for the volume, the strength in the
    formula. Quicker for a fixed recipe; changing the strength means
    editing the note.
  - A choice in the template: "fixed strength" or "strength you can
    change".
  Templates are `CALCULATOR_TEMPLATES` in `frontend/src/lib/noteBlocks.ts`;
  the test there checks each one works out.
- **Size:** S
- **Depends on:** nothing (calculators are built).
- **Open questions:**
  - Should Ratio and Dilution keep two inputs?
  - Should a calculator be able to mark an input as fixed (shown, not
    typed into on the Notes page) instead of moving it into the formula?

---

## G. Home roasting

Roast mode, green stock, the roast log and resting are built (roadmap:
Home roasting). Paused here; these are what's next.

**Open questions (home roasting):**
- Should deleting a roast get the "I understand" checkbox (CLAUDE.md
  rule 7)? It uses the plain confirm dialog today.
- Should other members be able to get a resting bean's reminder, not only
  whoever set it resting (roadmap: Resting beans)?

### 35. Live roast timer

- **Status:** planned (branch `roast-timer`)
- **Why:** roast times are typed in after the roast; a timer running while
  roasting is easier and more exact.
- **Approach:** a live clock on the Roast form with **Charge**, **First
  crack** and **Drop** marks that fill in `firstCrackSec` and `totalSec`,
  reusing the brew timer's clock and marks (`docs/timer_architecture.md`).
- **Size:** M
- **Depends on:** nothing.
- **Open questions:**
  - Note a temperature at each mark?
  - Keep the screen awake while it runs?

### 36. Roast insights

- **Status:** idea
- **Why:** Insights covers brewing only; a home roaster wants to see what
  their roasts cost, how consistent they are, and how long to rest them.
- **Approach:** a Roasting area in Insights (roast mode), on the existing
  charts and filters (`frontend/src/views/stats`, `docs/api/stats.md`):
  - roasts per month, green used, and spend;
  - weight loss and development % by green coffee, roast level and machine;
  - cost per roasted 100 g;
  - **rest sweet spot:** brew ratings by days off roast for home roasts,
    suggesting rest days per roast type or green coffee.
- **Size:** M
- **Depends on:** nothing; 36 and 40 make it richer.
- **Open questions:** should the rest sweet spot offer to change the
  workspace's default rest days?

### 37. Compare roasts

- **Status:** idea
- **Why:** with several batches of one green coffee, it's hard to see which
  roast tasted best and what was different about it.
- **Approach:** the batches of a green coffee side by side: levels, times,
  temperatures, weight loss, development, and how each one's brews rated.
- **Size:** M
- **Depends on:** nothing; can share a branch with 36.

### 38. Roast again, and roast plans

- **Status:** idea
- **Why:** a good roast is worth repeating, and today the form starts empty.
- **Approach:**
  - **Roast again** on a roast's page copies its green coffee, machine,
    weights, temperatures and times as targets, like Repeat brew;
  - optionally a **plan** list: roasts to do next (green coffee, weight,
    for filter or espresso), ticked off when logged.
- **Size:** S–M (plans are the M)
- **Depends on:** nothing.

### 39. Running low on roasted coffee

- **Status:** planned (decided 2026-12-02; waits for recipe variants to be
  committed so it starts on a clean tree).
- **Why:** the low notice covers green coffee; running out of roasted coffee
  is what actually interrupts brewing.
- **Approach:**
  - **Brews use up stock** (every bean, not only home roasts): this reverses
    `brew-logs.md` §6 "Logging a brew does **not** change the bean's
    `inventoryWeightGrams`". A brew takes `beanWeightInGrams` when set, else
    `actualDoseGrams`. Edits follow: a changed weight or a move to another
    bean adjusts both beans by the difference; deleting a brew puts its
    grams back. Never below 0 (`GREATEST(0, …)`, as roasts do for green).
    Backup restores and list imports don't touch stock.
  - **One threshold per workspace** (a workspace setting, grams, `null` =
    off), compared with all home-roasted beans not archived, ready and
    resting together.
  - **The notice:** when a brew takes that total from at or above the
    threshold to below it, a job (like `green-low`,
    `docs/api/notifications.md` §1b) goes to whoever logged it, with its own
    preference (default on) and an enabled channel; link to the beans page,
    suggesting the next roast.
- **Size:** M (brews changing stock is most of it).
- **Depends on:** nothing; pairs with 38's plans.
- **Open questions:** the preference's name and the setting's place in
  Settings; whether frozen home roasts count toward the total.

### 40. Green coffee details and restocks

- **Status:** idea
- **Why:** buying the same coffee again means editing the weight left by
  hand, which loses the purchase history and price changes.
- **Approach:**
  - **restocks** as dated entries (weight, price) instead of editing
    `weightLeftGrams`, giving purchase history and cost per kg over time;
  - optional **moisture %** and **density**;
  - mark a green coffee as a **sample**.
- **Size:** M
- **Depends on:** nothing.

### 41. Cupping notes per roast

- **Status:** idea
- **Why:** brew ratings mix the roast with the brewing; cupping judges the
  roast itself.
- **Approach:** a short cupping form on a roast: aroma, sweetness, acidity,
  body, a score, and roast defects (scorching, tipping, baked,
  underdeveloped). Shown on the roast's page; feeds 35 and 36.
- **Size:** S–M
- **Depends on:** nothing.

### 42. Roast details for the AI

- **Status:** idea
- **Why:** for a home roast, how it was roasted explains a lot about how it
  brews.
- **Approach:** add the roast's level, development time, weight loss and
  days rested to the analysis context for brews of home-roasted beans.
  CLAUDE.md rule 9: decide always sent or switchable, and update
  `docs/api/llm-contract.md` §9.
- **Size:** S
- **Depends on:** nothing.

### 43. Roast curves

- **Status:** idea
- **Why:** roasting software (Artisan) records the whole curve; the log only
  keeps a few numbers.
- **Approach:** attach an Artisan `.alog` file to a roast and show bean
  temperature and rate of rise on its page; fill in the roast's times and
  temperatures from it.
- **Size:** L
- **Depends on:** nothing.

### 44. Roasting machine upkeep

- **Status:** idea
- **Why:** roasters need regular chaff and cleaning, easy to forget.
- **Approach:** batches since the last cleaning on each machine, a
  "Cleaned" button, and a reminder after a set number of roasts.
- **Size:** S
- **Depends on:** nothing.

### 45. Temperature probes and roaster connections

- **Status:** idea
- **Why:** temperatures are read off a display and typed in afterwards. A
  connected probe could record the whole curve while you roast.
- **Approach:** in the live roast timer (28), read bean temperature (BT)
  and, with a second probe, environment temperature (ET) live; keep the
  curve with the roast like an imported one (36): rate of rise, and the
  temperature at each mark filled in.
  - **Bluetooth thermometers and thermocouple meters:** Web Bluetooth,
    with the same per-device adapters as the scales (9).
  - **USB thermocouple readers** (Arduino-style MAX31855/MAX6675 boards,
    meters with a serial port): Web Serial, or WebHID for some. Desktop
    Chrome/Edge, which suits a laptop beside the roaster.
  - **Roasting machines** with their own connection (USB or the maker's
    app): per machine and the biggest piece; leave until probes work.
- **Size:** L
- **Depends on:** 35 (live roast timer); 43 (storing and showing a
  curve); shares the device adapters with 9.
- **Open questions:**
  - Which probe or meter first?
  - How often to sample, and how much of the curve to store?
  - Only read from a machine, or ever drive it (heat, fan)? Read-only is
    far safer.
  - Web Serial on Android: check what Chrome supports when it's picked.

### 46. Log several roasts at once

- **Status:** idea
- **Why:** a roast day is often several batches of one green coffee, each
  logged on its own in the Roast form. Beans already have batch add
  (Settings → Defaults, "Add several batches at once"; `api/beans.md` §4,
  "Frontend (batch add)"): the Add bean form with a Carry over box by each
  field and **Next batch**. But a bean added that way takes nothing off the
  green stock and has no roast record.
- **Approach:** the same in the Roast form: **Log several roasts**, Carry
  over boxes (green coffee, machine, roast type and level, temperatures)
  and **Next roast**, which saves the roast (and its bean, taking the green
  stock) and starts the next with the batch number moved on. Reuse
  `CarryToggle.vue` and the `nextBatchValues` idea (`lib/beanCarry.ts`).
- **Size:** M
- **Depends on:** bean batch add (built).
- **Open questions:**
  - Behind the same `batchAddBeans` setting, or its own, with its own
    default boxes?
  - Say when the next roast would use more green than is left?

---

## H. Accounts

### 47. Account management and password reset

- **Status:** idea. Settings → Account (change password, delete account)
  is built (roadmap, Settings); the rest is left.
- **Why:** a forgotten password can only be fixed by editing the database by
  hand, and there's no way to change your email or see who's logged in.
- **Approach:** in Settings → Account and the login screen:
  - **Change email**, confirmed with the current password.
  - **Log out everywhere**: bump `session_version`, as a password change
    already does.
  - **Forgotten password**, without email to start, since it's self-hosted:
    - a **reset script** for whoever runs the server, e.g.
      `npm run reset-password -w backend -- someone@example.com`. It prints a
      one-time password, saves its hash with `hashPassword`, and logs out
      every session;
    - a **reset link from a workspace owner**: in Members, "Reset password"
      creates a one-time link that expires (e.g. after 1 hour) for the
      owner to send; opening it sets a new password;
    - **email reset** ("Forgot password?" on the login screen) once SMTP
      settings exist, with the same one-time token.
  - Reset tokens are stored hashed, used once, expire, and go through the
    login rate limit.
- **Size:** M (script S; owner reset links M; email M).
- **Depends on:** nothing.
- **Open questions:**
  - Should owners be able to reset another member's password, or only
    create a link the member uses themselves?
  - Email (SMTP) at all, or are the script and owner links enough for a
    home server?
  - Must new passwords meet rules beyond 8 characters?

### 48. Email verification

- **Status:** partly built (optional `EMAIL_VERIFICATION=true`, gates accepting an invite; see `docs/api/auth.md` §1d). Left: a banner and resend for unverified accounts, `REQUIRE_VERIFIED_EMAIL`, changing email, and the rules in item 54.
- **Why:** anyone can register any address today, and nothing checks it's
  theirs. That's why server admin is granted on the server rather than by
  email, and it limits what an email can be trusted for: password reset
  (item 40), inviting a member by email, or notifications by email.
- **Approach:**
  - On registering (and on any later email change), send a link with a
    short-lived, single-use token; the account is marked verified when it's
    opened. Unverified accounts can sign in but see a "check your email"
    banner with a resend button.
  - Outgoing mail through SMTP settings in `.env` (host, port, user,
    password, from); without them, verification is off and the app says so.
  - Optionally `REQUIRE_VERIFIED_EMAIL=true` to block an unverified account
    from workspaces until it's verified.
  - Shares the mail and token pieces with password reset (item 47).
- **Size:** M (mail is new to the stack).
- **Depends on:** nothing; pairs with 47.
- **Open questions:**
  - Block unverified accounts, or only remind them?
  - What happens to accounts that existed before verification (treat as
    verified, or ask them once)?
  - Rate limits on resending, and how long a link stays valid.

---

## I. Deployment & the app

How the app is served and installed.

### 49. Test the installed app on phones

- **Status:** idea
- **Why:** the PWA is now served as a build over HTTPS (roadmap:
  "Installable PWA, served over HTTPS"), but only checked with curl. Nobody
  has installed it on a phone yet.
- **Approach:** on the server it will run on, on an Android phone and an
  iPhone:
  - trust the CA from `http://<address>:42070/ca.crt` (README steps; fix them
    where they're wrong);
  - install it, and check the name, icon, standalone window and
    portrait lock;
  - **offline:** with the server stopped, the app shell and the public
    menu still open, and bean photos seen before still show;
  - **links:** a rate-later reminder's link opens the installed app
    (Android) rather than the browser. If Android only made a shortcut
    (a self-trusted CA can stop it building a full app), note it: links
    then open in the browser;
  - **updates:** rebuild mid-brew; the brew isn't reloaded away, and the
    new version applies after Save (and after Cancel). With no brew
    running it applies on its own, also in an app left open (hourly
    check);
  - the session survives closing and reopening the app.
- **Size:** S
- **Depends on:** the app running on the home server.
- **Open questions:** none.

### 50. Protect the testing branch on GitHub

- **Status:** idea
- **Why:** the server pulls whatever is pushed to `testing`, and a push can
  carry migrations, so a stray force-push or a deleted branch could put the
  wrong build on it. Requiring PRs would break fast-forwarding from `dev`
  (a merge commit would exist only on `testing`) and slow down testing a
  build.
- **What:** a GitHub rule on `testing` that blocks force-pushes and deletion,
  with no PR requirement. Pushes stay as they are.

### 51. iOS app with Capacitor (Bluetooth on iPhone)

- **Status:** idea
- **Why:** iOS browsers have no Web Bluetooth, so scales and probes (9,
  38) can't connect from the PWA on an iPhone or iPad. A native shell
  around the same Vue app gets Bluetooth there.
- **Approach:**
  1. **Shell:** add Capacitor to `/frontend` (`@capacitor/core`,
     `@capacitor/ios`) on top of the Vite build, plus a BLE plugin behind
     the same adapter interface as 9, so the adapters run in both.
  2. **Server address and login:** the app holds only the frontend; the
     backend, worker and databases stay on the server, and the app calls
     its API like the PWA does. The app's pages are served from its own
     bundled files (`capacitor://localhost`, nothing runs on the phone), a
     different origin from the API, so it asks for the server's address at
     first launch, the backend allows that origin (CORS), and login is
     rethought: WebKit blocks the session cookie across origins, so likely
     a token for the app. (Loading the hosted site in the shell
     instead is simpler, but App Review often rejects a thin web wrapper,
     guideline 4.2, and it breaks offline.)
  3. **Offline and updates:** the bundled build is the offline copy (no
     service worker); updates arrive as new builds.
  4. **Native bits:** Bluetooth permission text
     (`NSBluetoothAlwaysUsageDescription`), icons, splash, keep-awake.
  5. **Building:** a Mac with Xcode (or a cloud Mac build service) and
     the Apple Developer Program ($99/year). A free Apple ID only
     installs on your own phone, re-signed every 7 days.
  6. **Getting it onto phones:**
     - **Yourself:** install from Xcode with the paid account.
     - **Testers:** TestFlight. Up to 100 internal testers (on your team)
       with no review; up to 10,000 external ones after a light Beta App
       Review. Builds expire after 90 days.
     - **Public:** App Store review. Needs a privacy policy URL, the
       privacy labels, a demo account on a server reviewers can reach,
       and account deletion in the app (there already). An individual
       account shows your legal name as the seller.
     - **Certificate:** the phone has to trust the server's certificate:
       the self-made CA installed and fully trusted in Settings, or a
       public certificate (Let's Encrypt), which reviewers need anyway.
  7. **Android:** the same shell could ship there too, but the PWA
     already has Web Bluetooth on Android, so it's optional.
- **Licensing:** the App Store's terms add restrictions the GPL family
  forbids. As the copyright holder you can publish your own AGPL code
  there, but GPL/AGPL code from others (contributions, copied code)
  needs their permission. Check dependencies and contributions before
  the first build.
- **Size:** L
- **Depends on:** 9 (a scale working in the PWA first); 49 (the
  installed app checked on an iPhone).
- **Open questions:**
  - TestFlight only, or the public App Store?
  - Login from the app: a token, or keep cookies some other way?
  - Ship the Android shell too, or keep Android on the PWA?
  - Ask contributors to agree to App Store distribution (a CLA)?

---

## J. Backups

What a backup keeps, so moving to a new server loses nothing.

### 52. Back up every setting

- **Status:** idea
- **Why:** a workspace backup (`docs/api/backup.md` §2b) leaves out what
  belongs to a person, so restoring on a new server quietly resets it.
  Notification defaults were noticed missing, and there's more. Workspace
  settings are already in it.
- **Approach:** first audit every setting against the backup, then close the
  gaps. Known to be left out today:
  - **Preferences** (`users.preferences`): units, theme, reminder settings
    (rate-later, steep, rest, low green stock), repeat and remember choices,
    start delays.
  - **Notification channels** (`notification_channels`).
  - **Their own AI prompt** (`users.ai_prompt`).
  - **Added Insights charts and tab layouts** (`insight_charts` and the
    layout beside it on the member).
  - **Server settings** (`server_settings`, such as the backup schedule):
    server-wide, so maybe only in a database dump.
  - A way to save them could be a personal settings section in the backup,
    applied to whoever restores it, or a separate account export.
- **Size:** M
- **Depends on:** nothing.
- **Open questions:**
  - Whose settings go in a shared workspace's backup: only the person
    backing up, or every member's?
  - Do restored settings overwrite the restorer's own, or does the app ask?
  - Channels hold bot tokens and webhook URLs: include them, encrypt them, or
    leave them out and restore everything else?
  - Should a test fail when a new setting isn't classified, like the table
    check (`NOT_BACKED_UP`, CLAUDE.md rule 8)?

---

## K. Look & feel

How the app looks, and what each person can change about it.

### 53. A visual refresh, and themes to choose from

- **Status:** idea
- **Why:** the app has grown screen by screen, and only light and dark
  exist. A pass over the whole look, plus themes and colour choices,
  would make it feel like one app and let people make it their own.
- **Approach:**
  - **Tokens first:** colours already come from tokens in
    `frontend/src/styles/base.css` (light, plus a dark set for
    `data-theme` and the device setting). Move the hardcoded colours
    still in about 16 components and views onto tokens, and check that
    chart colours (`components/charts/chartTheme.ts`) follow them, so a
    theme is just a set of token values.
  - **Visual refresh:** decide type, spacing, corner radii, cards, buttons
    and form fields as one system, then apply it a section at a time
    (small diffs) rather than in one big branch.
  - **Themes:** a few built-in themes (e.g. the current espresso brown, a
    lighter one, a high-contrast one), each with light and dark versions.
    Settings → Preferences keeps Light / Dark / System and adds the theme.
  - **Colour choices:** an accent colour picked from a set (or any
    colour), with the app working out its hover, tint and text-on-accent
    shades and rejecting ones that fail contrast (WCAG AA).
  - **Where it's saved:** with the person's preferences (where Light /
    Dark / System lives today, `lib/theme.ts`), and applied before the
    first paint so the app doesn't flash the default theme.
- **Size:** L (tokens and themes M; the refresh is several branches).
- **Depends on:** nothing.
- **Open questions:**
  - Personal only, or can a workspace set a default (or brand colours)
    its members start from?
  - Does the guest menu follow the workspace's colours, or keep its own?
  - Free colour picker, or only a curated set that's known to pass
    contrast?
  - The installed app's bar and splash colours (`theme_color`,
    `background_color` in `vite.config.ts`) are fixed in the manifest:
    keep the brand brown there, or set the bar colour at runtime as it
    already is for dark?
  - Include it in backups with the other preferences (45)?

---

## L. Security

From the security audit (2026-11-15). Finding ids (SEC-NN) refer to the
audit notes; the fixed ones are listed in `roadmap.md`.

### 54. Password reset, email change and verified-email trust

- **Status:** planned (requirements only; nothing built)
- **Why:** items 40 and 41 touch the most sensitive paths in the app. The
  audit set rules so they aren't built wrong.
- **Approach:**
  - **No owner-set passwords** (SEC-100): an owner must never reset another
    account's password; accounts belong to more than one workspace. Offer
    "send a reset link" at most, and the operator script below.
  - **Tokens** (SEC-101): 32 random bytes, only the SHA-256 stored, short
    expiry, single use through an atomic update, tied to the account and
    the address it was sent to; a reset bumps `session_version`. The
    verification tokens already follow this (`email_tokens`).
  - **Mail** (SEC-102, 109): "forgot" answers the same for any address,
    per-address and per-IP send limits, fixed templates (no user text in
    headers), `APP_URL` https, SMTP password not in plain env if possible.
  - **Change email** (SEC-103): verify the new address first, notify the
    old one, no 409 that reveals who is registered.
  - **Unverified addresses** (SEC-104): never trusted for invites or
    recovery; squatting a colleague's address must not collect their
    invitations.
  - **Operator reset script** (SEC-105): one-time credential, never passed
    as an argument, bumps `session_version`.
- **Size:** M
- **Depends on:** 40, 41.
- **Open questions:** whether registration with mail stays optional for
  self-hosters (it must, as verification is today).

### 55. Beanconqueror import safeguards

- **Status:** planned (requirements for item 1)
- **Why:** SEC-106 to 108. An import reads a file from anyone.
- **Approach:** bounded size and entry counts, inflated with the same
  bounded reader as restore (`safeUnzip.ts`), off the event loop, per-person
  quota (`heavyImportLimiter`), preview bound to the owner who made it;
  every foreign value treated as untrusted, notes never promoted into AI
  context as instructions; photos re-encoded, entry names never used as
  file paths.
- **Size:** part of item 1.
- **Depends on:** 1.
- **Open questions:** none.

### 56. Harden the remaining limits and edges

- **Status:** idea
- **Why:** smaller gaps found or left by the audit fixes.
- **Approach:**
  - Restore and import: stream the 250 MB upload to disk rather than
    buffering it; parse and `checkBackup` off the event loop; cap rows per
    table; one restore at a time per person.
  - Chat: per-token limits.
  - Webhooks: resolve the address once and connect to it (closes DNS
    rebinding between the check and the fetch; SEC-50).
  - Rate limits: move the limiter stores to Redis (they reset on restart
    and don't span replicas); a count of sign-ups per account as well as
    per IP; a real-Caddy test with two visitors to check `trusted_proxies`.
  - Sign-up (SEC-32): the duplicate-email answer differs from a new one.
    Fixing it needs a "check your email" sign-up (SMTP), so it is an
    owner decision.
  - Push (SEC-05): a second account posting a known endpoint takes it
    over; a 409 would break shared browsers. Owner decision.
- **Size:** M
- **Depends on:** nothing.
- **Open questions:** the two owner decisions above.

### 57. Deployment hardening

- **Status:** idea
- **Why:** SEC-34 (rest), 35, 37, 38, 40, found in config the tests can't
  reach.
- **Approach:**
  - Caddy: CSP, HSTS, Referrer-Policy and frame-ancestors are set
    (`frontend/Caddyfile`, SEC-34; the theme snippet moved to
    `public/theme-init.js` so scripts need no inline allowance); run as a
    non-root user; pin image tags and GitHub Actions to digests.
  - TLS: the `tls internal` root CA is fetched over plain HTTP and trusted
    by devices (SEC-35); for a public host use a real certificate or a
    tunnel/proxy, and set `trusted_proxies` and `TRUST_PROXY=1` first.
  - Clear the bean-photo service-worker cache on logout (SEC-38).
  - Secrets as Docker secret files, not plain env; the backend port stays
    on loopback (SEC-40).
- **Size:** M
- **Depends on:** the TLS and registration decisions.
- **Open questions:** is registration open in production, and what sits in
  front of Caddy?

### 58. Membership changes and the AI's context

- **Status:** idea
- **Why:** SEC-02, 03, 20, 21, 22, 53, 80, 81, 83, 93, 94 are checks that
  need the worker, SSE or an AI key to confirm.
- **Approach:**
  - Removing or demoting a member also stops their open streams, queued
    jobs and reminders (SEC-03, 20, 21).
  - Decide whether the saved `request.system` shows a person's private AI
    prompt to every member (SEC-02, 22).
  - One dislike must not let the model auto-apply any learned-preference
    change; chat attachments and the rolling summary shouldn't carry
    instruction-level standing (SEC-80, 81); a web-lookup link should match
    the roaster's site (SEC-83).
  - Admin AI base URL: https only, with an SDK timeout (SEC-53).
  - Public menu: no hidden bean fields when batches differ only in them
    (SEC-93); logos while the menu is off (SEC-94; deliberate today).
- **Size:** M
- **Depends on:** nothing.
- **Open questions:** the private-prompt decision.
