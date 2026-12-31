# Backlog

Everything we've decided is worth doing but haven't built. `docs/roadmap.md` is
the history of what was built and why; this file is what's next.

## Rules
- Format: `- B-<NNN> [idea|bug|debt|question] [high|medium|low] (YYYY-MM-DD, from <source>) Summary.`
  Detail goes on indented lines beneath the entry.
- The priority tag is optional; an entry without one counts as `medium`. Give
  every new entry a priority, `[medium]` unless there is a reason to pick
  `[high]` (blocks daily use or other work) or `[low]` (polish, unlikely edge cases).
- Start the summary with `Quick fix:` when the item fits the `quick-fix` lane
  (under an hour, 1–3 files). `next` lists open `Quick fix:` entries so parked
  fixes are not forgotten.
- Put the entry under **Ideas**, **Issues** (`bug`), **Tech debt** (`debt`) or
  **Questions**. The dev dashboard counts the entries in those four sections.
- Never reuse an ID; take the next number after the highest in the file. Never
  renumber.
- References such as "backlog 67", "item 67" or "Depends on: 67" mean `B-067`.
  Numbers in `docs/roadmap.md`, and some older ones elsewhere, predate an
  earlier renumbering, so check the title.
- Detail fields, when useful: **Area**, **Status** (`idea`, `planned`,
  `in progress`), **Why**, **Approach**, **Size** (S an afternoon, M a feature
  branch, L several branches), **Depends on**, **Open questions**.
- When an item is done, move it to **Done** and record the decisions in
  `docs/roadmap.md`. An item that's built and only needs trying in practice
  moves to `docs/testing-checklist.md` ("Built: try in practice").
- Filter or lint: `python3 scripts/spec.py backlog [--tag debt] [--priority high]` /
  `python3 scripts/spec.py lint`.

## Areas
- **Settings & configuration**: Where the app's choices live, and what you can switch on, off or take out.
- **Brewing & logging**: Recording a brew: what's measured, and how fast it is to log.
- **Recipes**: Building recipes: their steps, timings, target window and yield.
- **AI suggestions**: What the analysis worker sends to the LLM and what comes back.
- **Insights**
- **Bar & menu**
- **Home roasting**: Roast mode, green stock, the roast log and resting are built (roadmap: Home roasting). Paused here; these are what's next.
- **Accounts**
- **Deployment & the app**: How the app is served and installed.
- **Backups**: What a backup keeps, so moving to a new server loses nothing.
- **Look & feel**: How the app looks, and what each person can change about it.
- **Security**: From the security audit (2026-11-15). Finding ids (SEC-NN) refer to the audit notes; the fixed ones are listed in `roadmap.md`.
- **Maintenance**: These are ideas from the Sprint 1 closeout. The old PR numbers identify the original scope. Each entry can be picked up separately.

## Ideas

- B-001 [idea] (2026-10-23, from backlog) Import from Beanconqueror
  - **Area:** Settings & configuration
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

- B-002 [idea] (2026-11-01, from backlog) Mass editor for database entries
  - **Area:** Settings & configuration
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

- B-007 [idea] (2026-10-29, from backlog) Flavor wheel: intensity, and flavors in Insights
  - **Area:** Brewing & logging
  - **Status:** in progress. Insights → Beans ranks logged flavor picks per
    bean. Intensity, comparison with the roaster’s profile, and rating
    comparisons remain open.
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
    - Insights follow-ups: compare picks with the roaster's `flavorProfile`
      and compare flavors against rating.
  - **Size:** S–M each.
  - **Depends on:** nothing.
  - **Open questions:**
    - Intensity: worth the extra tap, or does it slow logging down for
      little gain? Decide from use.
    - Insights: a chart of its own, or a filter on the existing brew charts
      (Explore) like problems?

- B-008 [idea] (2026-11-07, from backlog) Water adjustment calculator
  - **Area:** Brewing & logging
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

- B-064 [idea] (2026-11-16, from backlog) Plan a possible Jev model integration
  - **Area:** AI suggestions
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

- B-065 [idea] (2026-11-17, from backlog) Coffee Wrapped: a year in review
  - **Area:** Insights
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
    - Settled 2026-12-02: a viewer gets the bar's year (no Only my brews
      box), with its banner and push, unless the owner turns off
      `yearInCoffeeForViewers` (Settings → Defaults).
    - Settled: the name, card minimums and members by name (Status above);
      only Your Year in Coffee is frozen (7 December); recaps stay live.

- B-067 [idea] (2026-11-17, from backlog) Guest linking: a guest's share in their own stats
  - **Area:** Brewing & logging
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

- B-068 [idea] (2026-11-17, from backlog) Year in Coffee video
  - **Area:** Insights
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

- B-069 [idea] (2026-11-17, from backlog) Year in Coffee: richer slide animations
  - **Area:** Insights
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

- B-071 [idea] (2026-10-29, from backlog) Cupping
  - **Area:** Brewing & logging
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

- B-072 [idea] (2026-11-30, from backlog) Experiments (Insights → Experiments)
  - **Area:** Insights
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

- B-010 [idea] (2026-12-02, from backlog) Grinder starting points: brewers, and follow-ups
  - **Area:** Recipes
  - **Status:** idea. Starting points per method/style and "Can't grind for"
    are built (roadmap: "Grinder starting points and methods it can't do";
    `docs/api/grinders.md` §3b); trying them in practice is on the testing
    checklist. What's left are these follow-ups.
  - **Open questions:**
    - Include brewers as well? E.g. a starting point per brewer (a V60 and a
      Switch on the same grinder), or marking which brewers a grinder can't
      be used with, beside or instead of whole methods. The prep tools'
      "offered for" (methods plus brewers, `OfferedFor.vue`) is a pattern to
      follow. Which order wins: brewer, style, method, general?
    - Typical settings for well-known grinders are now B-116. Left out for
      now: offering to update recipes still on an old
      filled-in value when a grinder's starting point changes.
  - **Size:** S–M
  - **Depends on:** nothing.

- B-011 [idea] (2026-10-23, from backlog) Build bar items from plain text (AI)
  - **Area:** AI suggestions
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

- B-013 [idea] (2026-11-01, from backlog) Review how flavor wheel inputs reach the AI
  - **Area:** AI suggestions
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

- B-014 [idea] (2026-11-08, from backlog) Test whether the usual grind adjustment helps
  - **Area:** AI suggestions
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

- B-023 [idea] (2026-10-28, from backlog) Save insights for the AI
  - **Area:** Insights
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

- B-026 [idea] (2026-11-02, from backlog) Review and refine parameter and recipe suggestions
  - **Area:** Insights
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
  - **Depends on:** nothing; pairs with the espresso dose and shot weight
    check on the testing checklist.
  - **Open questions:**
    - Should a "next brew" proposal also set the dose and water, not only
      grind, temperature and ratio?
    - Should the recipe form point out where a proposal differs from the
      saved recipe?
    - Do the step checks need tuning once real proposals with warnings show
      up (thresholds in `@barista/shared/recipeChecks`)?

- B-029 [idea] (2026-10-21, from backlog) Ingredient prep and stock
  - **Area:** Bar & menu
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

- B-031 [idea] (2026-11-06, from backlog) The guest menu as its own app
  - **Area:** Bar & menu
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
    testing the installed app on phones (on the testing checklist)?

- B-032 [idea] (2026-11-10, from backlog) Other menu items: a photo, and becoming a drink
  - **Area:** Bar & menu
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

- B-033 [idea] (2026-11-07, from backlog) Upkeep tasks and reminders
  - **Area:** Bar & menu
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

- B-034 [idea] (2026-11-07, from backlog) Calculator templates: how many inputs
  - **Area:** Bar & menu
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

- B-035 [idea] (2026-10-29, from backlog) Live roast timer
  - **Area:** Home roasting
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

- B-036 [idea] (2026-10-29, from backlog) Roast insights
  - **Area:** Home roasting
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

- B-037 [idea] (2026-10-29, from backlog) Compare roasts
  - **Area:** Home roasting
  - **Status:** idea
  - **Why:** with several batches of one green coffee, it's hard to see which
    roast tasted best and what was different about it.
  - **Approach:** the batches of a green coffee side by side: levels, times,
    temperatures, weight loss, development, and how each one's brews rated.
  - **Size:** M
  - **Depends on:** nothing; can share a branch with 36.

- B-038 [idea] (2026-10-29, from backlog) Roast again, and roast plans
  - **Area:** Home roasting
  - **Status:** idea
  - **Why:** a good roast is worth repeating, and today the form starts empty.
  - **Approach:**
    - **Roast again** on a roast's page copies its green coffee, machine,
      weights, temperatures and times as targets, like Repeat brew;
    - optionally a **plan** list: roasts to do next (green coffee, weight,
      for filter or espresso), ticked off when logged.
  - **Size:** S–M (plans are the M)
  - **Depends on:** nothing.

- B-040 [idea] (2026-10-29, from backlog) Green coffee details and restocks
  - **Area:** Home roasting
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

- B-041 [idea] (2026-10-29, from backlog) Cupping notes per roast
  - **Area:** Home roasting
  - **Status:** idea
  - **Why:** brew ratings mix the roast with the brewing; cupping judges the
    roast itself.
  - **Approach:** a short cupping form on a roast: aroma, sweetness, acidity,
    body, a score, and roast defects (scorching, tipping, baked,
    underdeveloped). Shown on the roast's page; feeds 35 and 36.
  - **Size:** S–M
  - **Depends on:** nothing.

- B-042 [idea] (2026-10-29, from backlog) Roast details for the AI
  - **Area:** Home roasting
  - **Status:** idea
  - **Why:** for a home roast, how it was roasted explains a lot about how it
    brews.
  - **Approach:** add the roast's level, development time, weight loss and
    days rested to the analysis context for brews of home-roasted beans.
    CLAUDE.md rule 9: decide always sent or switchable, and update
    `docs/api/llm-contract.md` §9.
  - **Size:** S
  - **Depends on:** nothing.

- B-043 [idea] (2026-10-29, from backlog) Roast curves
  - **Area:** Home roasting
  - **Status:** idea
  - **Why:** roasting software (Artisan) records the whole curve; the log only
    keeps a few numbers.
  - **Approach:** attach an Artisan `.alog` file to a roast and show bean
    temperature and rate of rise on its page; fill in the roast's times and
    temperatures from it.
  - **Size:** L
  - **Depends on:** nothing.

- B-044 [idea] (2026-10-29, from backlog) Roasting machine upkeep
  - **Area:** Home roasting
  - **Status:** idea
  - **Why:** roasters need regular chaff and cleaning, easy to forget.
  - **Approach:** batches since the last cleaning on each machine, a
    "Cleaned" button, and a reminder after a set number of roasts.
  - **Size:** S
  - **Depends on:** nothing.

- B-045 [idea] (2026-11-10, from backlog) Temperature probes and roaster connections
  - **Area:** Home roasting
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

- B-046 [idea] (2026-11-13, from backlog) Log several roasts at once
  - **Area:** Home roasting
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

- B-047 [idea] (2026-10-21, from backlog) Account management and password reset
  - **Area:** Accounts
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

- B-048 [idea] (2026-10-23, from backlog) Email verification
  - **Area:** Accounts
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

- B-050 [idea] (2026-11-01, from backlog) Protect the testing branch on GitHub
  - **Area:** Deployment & the app
  - **Status:** idea
  - **Why:** the server pulls whatever is pushed to `testing`, and a push can
    carry migrations, so a stray force-push or a deleted branch could put the
    wrong build on it. Requiring PRs would break fast-forwarding from `dev`
    (a merge commit would exist only on `testing`) and slow down testing a
    build.
  - **What:** a GitHub rule on `testing` that blocks force-pushes and deletion,
    with no PR requirement. Pushes stay as they are.

- B-051 [idea] (2026-11-10, from backlog) iOS app with Capacitor (Bluetooth on iPhone)
  - **Area:** Deployment & the app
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
    - (2026-12-13, from user) Sideload only, with no App Store or
      TestFlight? Then a free Apple ID re-signs every 7 days, or the paid
      account lasts a year. Android is B-088.

- B-053 [idea] (2026-11-10, from backlog) A visual refresh, and themes to choose from
  - **Area:** Look & feel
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

- B-054 [idea] (2026-11-15, from backlog) Password reset, email change and verified-email trust
  - **Area:** Security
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

- B-055 [idea] (2026-11-15, from backlog) Beanconqueror import safeguards
  - **Area:** Security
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

- B-088 [idea] (2026-12-13, from user) Android app
  - **Area:** Deployment & the app
  - **Status:** idea
  - **Why:** an app you install from a file or a store, instead of adding
    the PWA from Chrome.
  - **Approach:** the same Capacitor shell as the iOS app (B-051), or a
    Trusted Web Activity that wraps the hosted PWA. The PWA already has Web
    Bluetooth on Android, so the gain is mostly install and launch, plus
    reconnecting to a scale without a tap after the app restarts (wanted,
    2026-12-27). Only the Capacitor shell, with native Bluetooth, can give
    that: a Trusted Web Activity still runs in Chrome.
  - **Size:** M
  - **Depends on:** the login and server-address decisions in B-051, if it
    uses the Capacitor shell.
  - **Open questions:**
    - Sideloaded APK only, or Google Play?
    - Capacitor shell (shared with iOS) or a Trusted Web Activity?
    - What does it do that the installed PWA can't?

- B-092 [idea] (2026-12-14, from grill) One bean in several containers
  - **Area:** Brewing & logging
  - **Status:** idea
  - **Why:** a bag is often split, part in the freezer and part in a jar
    on the counter. Weighing by container (B-090) handles one container per
    bean.
  - **Approach:** let a bean sit in several containers, each weighed on its
    own, with stock as the sum. Could tie into freezing part of a bag.
  - **Size:** M
  - **Depends on:** B-090.
  - **Open questions:** does freezing part of a bag split the bean's stock
    today, or is it typed by hand?

- B-098 [idea] [low] (2026-12-21, from grill) Tag `main` Docker images with the release version
  - **Area:** Deployment & the app
  - **Status:** idea
  - **Why:** releases move to semver tags (`v0.1.0`, B-089). Images built
    from `main` are tagged only `latest` and `sha-<short>` today, so a
    server can't pin a release by its version.
  - **Approach:** in `.github/workflows/docker-publish.yml`, also run on
    `v*` tag pushes and add `type=semver,pattern={{version}}` to the
    metadata tags.
  - **Size:** S
  - **Depends on:** B-089 (semver tags); only useful once a server runs
    `main`.

- B-104 [idea] [medium] (2026-12-27, from grill) Bluetooth refractometer (DiFluid R2)
  - **Area:** Brewing & logging
  - **Status:** idea, blocked on DiFluid
  - **Why:** Brix is read off the R2 PP's screen and typed in. The reading
    could go straight into the brew.
  - **Tried (2026-12-27, R2 PP, nRF Connect):** service `0xA0FF` has
    characteristics `0xFF01` and `0xAA01`. DiFluid's docs call them the
    encrypted and the cleartext channel. Measuring on the device sent data
    on `FF01` that doesn't match the documented packets; `AA01` only showed
    `FF`. The documented "single test" command (`DF DF 03 00 00 C1`) did
    nothing on either one. So the cleartext channel looks switched off on
    this model or firmware.
  - **Next:** update the R2 PP in DiFluid's app and test again; ask DiFluid
    whether the R2 PP supports the cleartext channel and how to turn it on.
    Protocol: https://github.com/DiFluid/difluid-sdk-demo.
  - **Approach (agreed in the grill):**
    - The latest reading fills an empty Brix box by itself. If the box has a
      value, a "Use 1.62 °Bx" button offers it instead. Also in Quick entry
      and when editing a saved brew.
    - A **Measure** button that starts the test, if the device accepts it.
    - Include the R2 Extract as untested: service `0x00FF`, also `AA01`. Its
      readings go in the TDS box.
    - Same per-device setting and connection code as the scale (B-009).
  - **Size:** S once a reading can be decoded.
  - **Depends on:** B-009; an answer from DiFluid.

- B-105 [idea] [medium] (2026-12-27, from grill) More Bluetooth scale brands
  - **Area:** Brewing & logging
  - **Status:** idea
  - **Why:** the first version only supports Bookoo scales (B-009). The aim
    is to support as many as possible.
  - **Approach:** one adapter per brand from published protocol notes, tested
    against recorded packets, and labelled "untested" in the app until
    someone confirms it on a real scale. Beanconqueror (GPL-3.0) is a
    reference for behaviour, not a source to copy from.
  - **Size:** S per brand.
  - **Depends on:** B-009.
  - **Open questions:** which brands first?

- B-106 [idea] [medium] (2026-12-27, from grill) Use the scale's weight for more: brew curve and steps
  - **Area:** Brewing & logging
  - **Status:** idea
  - **Why:** left out of the first version (B-009). Brews logged before the
    curve is saved never get one.
  - **Approach:** save the weight over time with the brew and chart it in the
    journal; move to the next step when the pour reaches its target; mark an
    espresso's first drop from the scale.
  - **Size:** L
  - **Depends on:** B-009.
  - **Open questions:** where the curve is stored, whether backups include it
    (rule 8) and whether the AI sees it (rule 9).

- B-130 [idea] [medium] (2026-12-30, from cycle audit) A note on an AI chat card when its grinder was recalibrated after the message
  - **Area:** AI suggestions
  - **Status:** planned (decided 2026-12-30), as its own small PR.
  - **Why:** Recalibrate doesn't shift the grind settings on old chat cards, so
    an old card gives a setting from before the shift.
  - **Approach:** store when a grinder was last recalibrated (a new column on
    `grinders`, a migration and the workspace backup). A card whose message is
    older than that shows a small note. The setting on the card isn't changed,
    and AI suggestions get no note.
  - **Size:** S

- B-135 [idea] [medium] (2026-12-30, from user) Remove **Who it's for** as something a repeated brew can copy
  - **Area:** Brewing & logging
  - **Status:** idea. Off by default since 2026-12-30.
  - **Why:** nothing says a repeat will be for a guest when you pick the brew.
    **Pick a brew…** doesn't show who a brew was for (`BrewLogRow.vue`), so the
    guest is copied without you noticing.
  - **Approach:** take `forWho` out of `REPEAT_KEEPS` and `REPEAT_OPTIONS`, with
    a migration that drops it from saved choices (as 0073 did for `prepTools`),
    and out of the easy mode code and spec that copy a repeat's guests.
  - **Size:** S
  - **Open questions:** remove it, or keep it and show who each brew was for in
    the picker and on setup?

## Issues

- B-132 [bug] [low] (2026-12-30, from PR 28 of B-115) Quick fix: Start steeping does nothing when a value on setup is mistyped, in normal mode
  - **Area:** Brewing & logging
  - **Status:** idea
  - **Why:** `startSteep` in `frontend/src/views/BrewView.vue` returns without a
    message when, say, the water temp is "9x". Setup shows the error beside the
    box, but the Start the steep page doesn't. Easy mode saves without the value.
- B-133 [bug] [low] (2026-12-30, from PR 28 of B-115) Quick fix: Easy mode can't save from a device whose clock is more than 5 minutes fast
  - **Area:** Brewing & logging
  - **Status:** idea
  - **Why:** Finish sends the brew's `timestamp` from the device, and the server
    refuses one more than 5 minutes ahead. The page says "Not saved yet" until
    that time has passed. The log form sends no `timestamp`, so it isn't affected.
- B-134 [bug] [low] (2026-12-30, from PR 29 of B-115) Quick fix: a brew logged without the timer can start with the last shot's first drop
  - **Area:** Brewing & logging
  - **Status:** idea
  - **Why:** the timer fills `draft.firstDrop` in `frontend/src/views/BrewView.vue`,
    and **Log a brew without the timer** doesn't clear it. After going back from
    the log form to setup, or Easy mode's Undo, the next log form can show the
    last shot's First drop. **Brew again** clears it since `5e5492e`.
- B-111 [bug] [low] (2026-12-28, from B-110) Report to Chromium: Vanadium connects to the scale but often passes no packets on
  - **Area:** Brewing & logging
  - **Status:** not urgent. The app works around it by connecting again
    (B-110), which can take up to about 45 seconds.
  - **Seen on:** Pixel 7 Pro, GrapheneOS (Android 17), Vanadium 159.0.8154.112,
    Bookoo Themis Ultra. 12 of 15 connections, even the first after a reboot.
    Not tried in Chrome itself.
  - **What the log shows:** connecting and service discovery succeed, and
    `setCharacteristicNotification` runs for `0xFF11`, but `onDescriptorWrite`
    never comes, so `startNotifications()` never answers. Each packet then
    throws a `NullPointerException` in Chromium's `onCharacteristicChanged`.
  - The scale asks for an MTU change too, so Chromium gets `onMtuChanged` twice
    and discovers the services twice. That also happens when it works, so it
    isn't the whole cause.
  - **To do:** see if it happens in Chrome, record a Bluetooth HCI snoop log
    (Developer options), then report it at https://issues.chromium.org. The
    logs from 2026-12-27 are on the user's own computer; take Bluetooth
    addresses out first.

- B-109 [bug] [medium] (2026-12-27, from pr-implement) The timer needs scrolling on a phone when a step has a lot to show (`frontend/src/components/BrewTimer.vue`)
  - **Area:** Brewing & logging
  - `docs/timer_architecture.md` §3 says everything fits 390×844. Measured in
    Chromium on a desktop (with a wider font than a phone's), a plain pour and
    an espresso fit. These don't, with or without a scale: a pour with notes
    and a temperature change after it (the page is about 960 px tall, and the
    clock is cut off), the same with a kettle setting, a pour style and Log it
    (1050 px, and Finish & Save is cut off too), and a prep step with notes
    and a kettle setting (about 900 px).

- B-015 [bug] (2026-11-11, from backlog) What isn't working well in the analysis and suggestions
  - **Area:** AI suggestions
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
    - **A Soup suggestion used a Zuppa Lunga grind** (2026-12-05, checked on
      `jordbux-12-09-26`, suggestion `86a490c3`, prompt `2026-12-b.r3`).
      Soup (100 ml) on the Oxo Rapid Brewer with a bag of Tarrazu that had
      never been brewed as Soup. Suggest offered grind 80 ("a little finer")
      and 85. The recipe's starting grind is 65, and Soup brews of other
      coffees used 67. The cup ground at 85 was very sour (2 stars).
      Cause, from rebuilding the request: the source was "this bag, this
      recipe", so no brews were sent. The only grind for this brewer was in
      `history.brewers`, whose best brew was a Zuppa Lunga (220 g water) at
      85. That row covers every recipe on the brewer and doesn't name the
      recipe (`shared/src/brewHistory.ts` `rowsBy`), so the AI read it as a
      comparable brew. **Fixed (2026-12-09, `2026-12-c.r3`):** each brewer
      row's best brew names its recipe, and `suggestHistory`
      (`shared/src/aiPrompt.ts`) says another recipe's grind doesn't carry
      over when this recipe has a starting grind for the grinder.
      **Eval** (16 suggestions from `jordbux-12-09-26`, `--suggest
      bagRecipe`, `eval/leak-*.json`): this setup, run 5 times, put the
      main route at 80 or coarser in 5/5 on `gpt-6.1-terra` and 4/5 on
      `gpt-6-luna` before, and at 65 in 5/5 on both after. The same leak on
      Soup (80 ml) went from 84 to 65. Setups with brews of their own recipe
      stayed within a step or so. **No saved starting grind** (`2026-12-d`):
      the recipe's best brew on the grinder is sent as one; with Soup's
      removed, 5/5 went from 84–87 to 67 on `gpt-6.1-terra`. A recipe
      never brewed on the grinder with none saved gets no grind
      (`grindUnknown`, `2026-12-e`; 5/5 blank on `gpt-6.1-terra`).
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

- B-097 [bug] (2026-12-15, from morning-plan) `/setup` wizard route has no
  owner/editor guard
  - Non-owners can fill in the wizard and get a 403 on save. Check whether
    the Settings → Data button is hidden for them
    (`frontend/src/router/index.ts:41`,
    `frontend/src/views/SettingsDataView.vue:171`).

- B-131 [bug] [low] (2026-12-30, from pr-implement) Quick fix: The note for the AI under Suggest parameters stays filled in after Brew again, although its label says "This time only", so the next request sends it again unless you clear it (`suggestForm.note` in `frontend/src/views/BrewView.vue`). The saved page's note is cleared since `5e5492e`.

## Tech debt

- B-056 [debt] (2026-11-15, from backlog) Harden the remaining limits and edges
  - **Area:** Security
  - **Status:** idea
  - **Why:** smaller gaps found or left by the audit fixes.
  - **Approach:**
    - Restore and import: stream the 250 MB upload to disk rather than
      buffering it; parse and `checkBackup` off the event loop; cap rows per
      table; one restore at a time per person.
    - Chat: per-token limits. Document the per-user chat stream cap and the AI
      check, chat summary and preference-update hourly caps in the API guides.
      Expose the four existing overrides in both Compose files and the env example.
    - Rate limits: move the limiter stores to Redis (they reset on restart
      and don't span replicas); a count of sign-ups per account as well as
      per IP; a real-Caddy test with two visitors to check `trusted_proxies`.
    - Sign-up (SEC-32): the duplicate-email answer differs from a new one.
      Fixing it needs a "check your email" sign-up (SMTP), so it is an
      owner decision.
  - **Size:** M
  - **Depends on:** nothing.
  - **Open questions:** the sign-up decision above.

- B-057 [debt] (2026-11-15, from backlog) Deployment hardening
  - **Area:** Security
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
    - Encrypt notification channel credentials in `notification_channels.config`
      with `shared/src/secrets.ts`. Read existing rows during migration and test
      delivery, credential updates and backup/restore (maintenance item 76).
    - Secrets as Docker secret files, not plain env; the backend port stays
      on loopback (SEC-40).
  - **Size:** M
  - **Depends on:** the TLS and registration decisions.
  - **Open questions:** is registration open in production, and what sits in
    front of Caddy?

- B-058 [debt] (2026-11-15, from backlog) Membership changes and the AI's context
  - **Area:** Security
  - **Status:** idea
  - **Why:** SEC-02, 03, 20, 21, 22, 53, 80, 81, 83, 93, 94 are checks that
    need the worker, SSE or an AI key to confirm.
  - **Approach:**
    - Removing or demoting a member also stops their open streams, queued
      jobs and reminders (SEC-03, 20, 21).
    - Check legacy saved AI requests and imports against the personal-prompt
      redaction rules (SEC-02, 22). The Sprint 1 Cooldown covers this check.
    - One dislike must not let the model auto-apply any learned-preference
      change; chat attachments and the rolling summary shouldn't carry
      instruction-level standing (SEC-80, 81); a web-lookup link should match
      the roaster's site (SEC-83).
    - Admin AI base URL: https only (SEC-53). Coordinate SDK timeouts with
      item 77 so the worker finishes within the backend request deadline.
    - Public menu: no hidden bean fields when batches differ only in them
      (SEC-93); logos while the menu is off (SEC-94; deliberate today).
  - **Size:** M
  - **Depends on:** nothing.
  - **Open questions:** the private-prompt decision.

- B-073 [debt] (2026-12-07, from backlog) Share browser-safe domain logic (2.1)
  - **Area:** Maintenance
  - Move the 19 pure modules from `shared/src`, schema enums and settings defaults, from `shared/src/schema.ts`, and DTOs from `shared/src/jobs.ts` into a browser-safe `@barista/domain` workspace with zero runtime dependencies. Keep shared-package imports working for the server.
  - Wire the new workspace into the root and frontend manifests and the frontend Docker build.
  - Replace mirrors in `frontend/src/lib` (recap periods, roast age, chat periods, flavors, AI details, bean carry, extraction, scaling, recap and year figures) and `frontend/src/api/types.ts`. Cover ice in extraction yield, the `RepeatKeep` options and `PromptSectionText.prompts`.
  - Replace the seven raw-source parity checks and duplicate roast-age test with behavioral coverage against the shared implementation. Retain the yearly figures parity guarantee.
  - Remove the worker local-date shim, unify zone helpers, consolidate serving units, water ratios, duration and month formatting, and move eval entry points into `worker/scripts`.
  - **Depends on** existing shared exports. **Accept when** all five workspaces and the frontend Docker image build and root tests pass.

- B-074 [debt] (2026-12-07, from backlog) Consolidate catalog routes and transactions (2.2)
  - **Area:** Maintenance
  - Export the transaction type from `backend/src/db.ts` and replace repeated grouping by array spread with linear grouping.
  - Share checklist CRUD between prep tools and brew problems. Share catalog CRUD, next-position and single-statement reordering where behavior matches across roasting machines, vessels, guests, ingredients, drink categories, bean processes, notes, brewer methods, recipe styles, water profiles, brewers and grinders.
  - Align create-schema strictness, archive updates, UUID/date, unique-array, slug and currency validation in `backend/src/validation.ts` and the routes. Test status codes for missing records, invalid input and insufficient roles.
  - Review transaction and row-lock coverage for research, AI preferences, brew servings, menu currency, default water profiles, invites, email verification, roasts, bean process membership, clearing rest dates on thaw, and notification-kind updates.
  - **Depends on** route contracts in `docs/api/`. **Accept when** backend build and tests pass, including competing writes to single-default and ordering fields.

- B-075 [debt] (2026-12-07, from backlog) Share tasting controls, checklist forms and styles (2.3)
  - **Area:** Maintenance
  - Extract `BrewTastingFields.vue` for `BrewFields.vue` and `JournalEntryView.vue`. Preserve quick-rating saves, field visibility and entry details.
  - Consolidate eight matching workspace CRUD clients in `frontend/src/api`, the prep-tool and brew-problem lists/forms, native dialog handling and blob downloads. Keep file downloads independent of the zip library.
  - Consolidate repeated small text, button, filter and drag-handle CSS and dark-mode tokens in `base.css`. Remove duplicate or unused rules in MenuBuilderView, RecipeFormView, BrewView and YearInCoffeeView, and stale ExportBar comments.
  - **Depends on** the existing rating and field registries. **Accept when** frontend build/tests pass and both rating forms honor the same settings.

- B-076 [debt] (2026-12-07, from backlog) Split the database schema and index common queries (3.1)
  - **Area:** Maintenance
  - Split `shared/src/schema.ts` by domain, keeping its public exports. Standardize index declarations and narrow enum-backed varchar types.
  - Generate and inspect one composite-index migration under `backend/drizzle` for brew logs, beans, experiments, recipe steps, bean photos, bean freezes, analyses, parameter suggestions and roasts.
  - Coordinate the notification credential migration and old-row compatibility with item 57 (`backend/src/routes/notifications.ts`, `shared/src/notify.ts`).
  - **Depends on** settling the pure exports in item 73 if both touch the schema. **Accept when** shared/backend/worker build, the migration applies to existing data, and backup and notification tests pass.

- B-077 [debt] (2026-12-07, from backlog) Bound AI requests and batch worker reads (3.2)
  - **Area:** Maintenance
  Start in `worker/src/{context,periodContext,suggestContext,brewProfile,chat,chatPeriodInput,chatSummary,processor,research}.ts`, `worker/src/ai/`, and the prompt builders.

  - Batch the four per-bean lookup loops in context, period, suggestion and brew-profile loading. Pass loaded settings down, build each AI input once, and batch recap membership queries. Bound recap-summary enqueue waits during Redis outages and make pending rows recoverable. Include returned year-freeze failures in the tick total.
  - In the worker AI clients, align job, SDK and backend wait deadlines (item 58), disable stacked SDK retries, handle truncated output and accumulate Anthropic pause turns. Fix hidden experiments in `chatPeriodInput.ts`.
  - Bound chat, chat-summary and period-context input size. Record token usage consistently across jobs.
  - Split `worker/src/{llm,prompt}.ts` by responsibility, share a provider-neutral request interface, derive compatible strict schemas from Zod, and resolve unused `experimentFindings`. Check processor and research callers.
  - **Depends on** provider contracts and queue wait limits. **Accept when** worker build/tests pass, query count stays bounded as bean count grows, and timeout, pause, truncation and hidden-field cases have coverage.

- B-078 [debt] (2026-12-07, from backlog) Separate backend services and bound exports (3.3)
  - **Area:** Maintenance
  - Break the menu/public-menu import cycle. Extract menu loading, brew log, recipe, bean, chat and experiment services plus common coffee schemas. Keep route wiring in `app.ts`. Move chat stream lifecycle handling with the chat service.
  - Split `backup.ts` into registry, upgrades, validation, export and restore. Export from a repeatable-read snapshot, validate a copy of input, and coordinate photo writes outside the insert transaction with rollback cleanup.
  - Stream zip output in `backupZip.ts` and `chatExport.ts`, limit export requests, chunk large ID filters in CSV/backup, and narrow list export to selected records. Review the chat pair lookup (`theTwo`) and filter the year-song sweep by non-null MIME.
  - **Depends on** the backup/restore contract and item 56's work on incoming files. **Accept when** backend build/tests pass, concurrent writes yield a consistent backup, and large exports stay within SQL parameter limits.

- B-079 [debt] (2026-12-07, from backlog) Reduce frontend view size and redundant work (3.4)
  - **Area:** Maintenance
  - Split `BrewView.vue` into selection and plan application, batch scaling, suggestion, steeping and saved stages, and session guard. Replace the chained render ticks with explicit plan application.
  - Separate bean-form state, recipe step editing, chat streaming/composition/messages and bean dialogs in BeanFormView, RecipeFormView, StatsChatView and BeansView.
  - Support cancellation in `api/client.ts`, deduplicate AI-availability fetches, scope stats loading to its consumers, and cache workspace catalogs. Guard AI and flavor-wheel caches against old requests completing after logout, workspace changes or refresh.
  - Limit Workbox precaching to the shell and brew/timer, cache secondary chunks at runtime, and review chunk boundaries in `vite.config.ts`. Update StatsChart in place and share the chart theme observer.
  - **Depends on** offline brew/timer behavior and workspace invalidation. **Accept when** frontend build/tests pass, a late response cannot replace newer state, offline brewing works, and the generated service worker precaches substantially fewer chunks.

- B-080 [debt] (2026-12-07, from backlog) Cover shared, worker and backend boundaries (4.1)
  - **Area:** Maintenance
  Use `shared/tests/`, `worker/tests/{worker,llm,composeParity}.test.ts` (shared fixtures in `worker/tests/helpers.ts`), and `backend/tests/{helpers.ts,analyze.test.ts,settings.test.ts}`.

  - Add shared tests for outbound address classification and pinned DNS, secret-file loading in `env.ts`, and notification delivery in `notify.ts`.
  - Share worker seeders and a typed AI mock. Cover reminder dispatch, failure handlers and real Redis publishing in worker tests. Check SDK errors, retries and streaming against concrete invariants in `llm.test.ts`.
  - Add backend analysis-route coverage, share binary parsing, test-worker setup and limiter reset helpers, and consolidate repeated settings fixtures.
  - Extend Compose parity coverage to fail when an expected option is missing from both manifests. Check the four overrides in item 56 using resolved service environments.
  - **Depends on** existing isolated and integration test projects. **Accept when** root tests run these cases with database setup confined to integration suites.

- B-081 [debt] (2026-12-07, from backlog) Exercise frontend components and browser journeys (4.2)
  - **Area:** Maintenance
  - Add Vue Test Utils and a DOM test environment to frontend Vitest. Cover the API client, guest/role/admin router guards and safe redirects, auth/workspace stores, BrewTimer, tasting and quick-rating forms, and RecapSummaryCard.
  - Add five to seven Playwright journeys under `e2e/` spanning login, bean/recipe creation, pour-over timer, save and quick-rate, repeat brew, public menu and Insights/chat.
  - **Depends on** item 75 for the shared tasting component cases. **Accept when** frontend tests and the documented browser smoke command pass.

- B-082 [debt] (2026-12-07, from backlog) Correlate logs and bring reference docs up to date (4.3)
  - **Area:** Maintenance
  - Add structured request/job logging through `@barista/shared/logger`, pino and pino-http in backend app/startup and worker startup, with correlation IDs and `LOG_LEVEL`.
  - Replace the long schema copy in `docs/schema.md` with a short relationship and invariants guide pointing to the schema modules.
  - Remove obsolete timer component and Vite snippets from `docs/timer_architecture.md` and resolve its conflicting layout descriptions.
  - Check the API index, workspaces, auth, brew logs, backup and LLM contract guides against their implementation, including the duplicate §2d reference.
  - Archive the historical roadmap under `docs/archive/`, repair the duplicated backlog contents and retire agent rules once shared code/tests enforce them.
  - **Depends on** items 73, 75 and 76 for the parity rules and schema references. **Accept when** shared/backend/worker build, root tests pass, request/job logs can be correlated and doc references resolve.
- B-085 [debt] (2026-12-11, from morning-plan) Comment the two early returns that keep the AI charge record on purpose so the stale sweep refunds it (worker/src/recapSummary.ts:32, worker/src/processor.ts:143)
- B-087 [debt] (2026-12-13, from brief-plan) Add "deleted during setup" and "two workers race" tests to suggestion tests to match recap test coverage (worker/tests/suggest.test.ts:404)

- B-094 [debt] (2026-12-14, from slop-audit) Batch container queries and skip unchanged containerId writes in POST /inventory (`backend/src/routes/inventory.ts:57`, `backend/src/routes/inventory.ts:72`, `backend/src/routes/inventory.ts:99`).
  - **Area:** Brewing & logging
  - **Status:** idea
  - **Why:** `POST /inventory` queries `activeContainer()` inside a per-row loop before reading container weights a second time, updates beans one row at a time, and sets `containerId` even when omitted (taking parent FK shared locks on `containers` without `lockContainerSettings`).
  - **Approach:** lock and load referenced containers once with `inArray`, omit `containerId` from `.set()` when `c.containerId === undefined`, and test concurrent container deletion against an omitted-container count.
  - **Size:** S

- B-095 [debt] (2026-12-14, from slop-audit) Guard unadded custom brewer input on Step 1 of `/setup` (`frontend/src/views/SetupView.vue:41`, `frontend/src/views/SetupView.vue:127`).
  - **Area:** Settings & configuration
  - **Status:** idea
  - **Why:** typing a name in "Another brewer" and pressing Next without clicking Add silently discards the entry, and Add is only disabled on blank name rather than missing `customMethodId`.
  - **Approach:** auto-add or prompt before leaving Step 1 when `customName.trim()` is non-empty, and disable Add when `!customMethodId`.
  - **Size:** S

- B-096 [debt] (2026-12-14, from slop-audit) Share leave-confirmation composable between BrewView and InventoryView and list containers in API archiving conventions (`frontend/src/views/InventoryView.vue:79`, `frontend/src/composables/useAbandonGuard.ts:11`, `docs/api/README.md:76`).
  - **Area:** Maintenance
  - **Status:** idea
  - **Why:** `InventoryView.vue` repeats `BrewView.vue`'s `onBeforeRouteLeave` + `beforeunload` dialog state, and `docs/api/README.md` §0 ("Archiving and deleting") omits `containers` and its `?confirm=1` in-use delete requirement.
  - **Approach:** extract a small `useLeaveConfirm` composable used by both views and update `docs/api/README.md` §0.
  - **Size:** S

- B-099 [debt] [low] (2026-12-22, from slop-audit) Drive `/setup` wizard offers from `starter.json` instead of duplicating starter lists in `frontend/src/lib/setup.ts:13-45` (`backend/src/starter/starter.json:44`).
  - **Area:** Settings & configuration
  - **Status:** idea
  - **Why:** `F-STARTER-EXTRAS.md` Extensibility specifies that adding a named recipe or extra should be a content change in `starter.json`, not a code change, whereas `frontend/src/lib/setup.ts` maintains a second copy of the brewers, named recipes, water profiles, and drink categories.
  - **Approach:** expose the offered names and summaries from `starter.json` (either shared as source like `whatsNew.ts` or via a small setup-offers read endpoint) and remove the duplicated arrays in `frontend/src/lib/setup.ts`.
  - **Size:** S

- B-102 [debt] [low] (2026-12-22, from retro) Move shared helpers out of route modules, then make route-to-route imports fail lint (`backend/src/routes/`, `biome.json`).
  - **Area:** Maintenance
  - **Status:** idea
  - **Why:** two Cooldown audits running (2026-12-14, 2026-12-22) found new imports of one route module from another, or from a service module into a route. The fix each time was moving the shared piece to a non-route module by hand. About 15 such imports are left today, e.g. `routes/server.ts` -> `./auth.js` (`loginLimiter`), `routes/analyze.ts` -> `./aiPrompt.js` and `./aiPreferences.js`, `csv.ts` -> `./routes/brewLogs.js`, `photos.ts` -> `./routes/yearSong.js`.
  - **Approach:** move each shared export into a non-route module under `backend/src/` (as `insightCharts.ts` and `notificationChannels.ts` did), then add a Biome `noRestrictedImports` override (`patterns`) so files in `backend/src/routes/` can't import sibling routes and other `backend/src/` files except `app.ts` and `index.ts` can't import `routes/`.
  - **Size:** M

- B-117 [debt] [low] (2026-12-30, from slop-audit) Quick fix: Don't lock AI suggestions and chat messages for a dial preview, and write only the rows whose settings change (`backend/src/grinderRewrite.ts:71`, `backend/src/grinderRewrite.ts:112`).

- B-118 [debt] [low] (2026-12-30, from slop-audit) Quick fix: On a dial with turns, the grinder API should refuse a usual adjustment that isn't whole clicks and clear the step size, also after "keep the total clicks" (`backend/src/routes/grinders.ts:93`, `backend/src/dialConvert.ts:113`).

- B-119 [debt] [low] (2026-12-30, from slop-audit) Quick fix: `publishedToSetting` should treat 0 turns like any other turn, not as "nothing given" (`shared/src/grindDial.ts:94`).

- B-120 [debt] [low] (2026-12-30, from slop-audit) Quick fix: Limit the dial setups sent with each chat reply: no archived grinders that aren't attached, no examples above 9999 clicks (`worker/src/chatGrind.ts:24`).

- B-121 [debt] [low] (2026-12-30, from slop-audit) Quick fix: Learn the calibration offset without copying the list for every brew, and skip it when a typed offset is used or it is off (`shared/src/calibrationOffset.ts:42`, `worker/src/typicalGrind.ts:21`).

- B-122 [debt] [low] (2026-12-30, from slop-audit) Quick fix: Wait until typing stops before the Recalibrate dialog asks for a new preview (`frontend/src/components/RecalibrateDialog.vue:73`).

- B-123 [debt] [low] (2026-12-30, from slop-audit) Editing a brew and changing its grinder's dial take their locks in opposite orders, so one of two requests at the same moment can fail with a server error (`backend/src/routes/brewLogs.ts:1043`, `backend/src/brewGrinder.ts:31`).

- B-124 [debt] [low] (2026-12-30, from slop-audit) A list import checks a grinder's dial without locking it, so a dial change at the same moment could give imported settings another meaning (`backend/src/listImport.ts:193`).

- B-125 [debt] [low] (2026-12-30, from slop-audit) Quick fix: Stop a grinder lookup after 120 seconds in the browser too, for a stalled connection or a proxy with a shorter limit (`frontend/src/components/GrinderLookup.vue:28`).

- B-126 [debt] [low] (2026-12-30, from slop-audit) Return only the published parts from the grinder lookup, since the page converts them itself (`worker/src/grinderWeb.ts:109`, `frontend/src/lib/grinderLookup.ts:41`).

- B-127 [debt] [low] (2026-12-30, from slop-audit) Keep the dial's column list, dial comparison and median in one shared place each (`backend/src/grindDial.ts:18`, `worker/src/equipment.ts:19`, `shared/src/statsRows.ts:225`, `frontend/src/lib/dialForm.ts:50`, `shared/src/usualMoves.ts:20`).

- B-128 [debt] [low] (2026-12-30, from slop-audit) Quick fix: Expect exactly 404 for an outsider in the grinder lookup test, and give the Web lookups settings test a complete AI configuration so it mounts without Vue warnings (`backend/tests/grinder-lookup.test.ts:81`, `frontend/src/views/SettingsAiView.test.ts:17`).

- B-129 [debt] [low] (2026-12-30, from slop-audit) Quick fix: On a plain dial, a setting between 9999 and 10000 can be shifted down by Recalibrate but not back up (`backend/src/recalibrate.ts:49`).

- B-136 [debt] [low] (2026-12-30, from slop-audit) Quick fix: Reset Preferences checkboxes in the DOM when saving fails (`frontend/src/views/SettingsPreferencesView.vue:41`, `frontend/src/views/SettingsPreferencesView.vue:105`, `frontend/src/views/SettingsPreferencesView.vue:142`, `frontend/src/views/SettingsPreferencesView.vue:174`, `frontend/src/views/SettingsPreferencesView.vue:184`).

- B-137 [debt] [low] (2026-12-30, from slop-audit) Quick fix: Flag reversed converted ranges on forward dials in `dialConvert` instead of swapping them (`backend/src/dialConvert.ts:77`, `backend/src/dialConvert.ts:122`).

- B-138 [debt] [low] (2026-12-30, from slop-audit) Quick fix: Keep a pinned `brews.tastes` card visible or unpinnable on Insights Overview in normal mode when the period has no quick tastes (`frontend/src/views/stats/StatsBrewsView.vue:144`, `frontend/src/views/stats/StatsOverviewView.vue:34`).

- B-139 [debt] [low] (2026-12-30, from slop-audit) Quick fix: Move `newUuid` out of `insightCharts.ts` and include `remindToRate` in `useEasySave`'s `POST_ONLY` list (`frontend/src/lib/insightCharts.ts:28`, `frontend/src/composables/useEasySave.ts:10`, `frontend/src/composables/useEasySave.ts:69`).

- B-140 [debt] [low] (2026-12-30, from slop-audit) Quick fix: Handle duplicate primary-key errors on client-supplied brew log `id`s when concurrent requests lock different beans (`backend/src/routes/brewLogs.ts:923`, `backend/src/routes/brewLogs.ts:962`).

- B-141 [debt] [low] (2026-12-30, from slop-audit) Quick fix: Add a `Quick tastes` column to the journal CSV export (`backend/src/csv.ts:58`, `docs/api/backup.md:439`).

- B-142 [debt] [medium] (2026-12-31, from morning-plan) The Biome "no cross-workspace imports" rule misses `.vue` files and `@barista/*` package imports, so either passes local builds but breaks the frontend image; add `@barista/*` to the group and cover `.vue` (`biome.json:9-17`, `biome.json:40-61`, `frontend/Dockerfile:10-18`).

## Questions

- B-003 [question] (2026-11-01, from backlog) Review which settings belong to the workspace and which to the person
  - **Area:** Settings & configuration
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

- B-066 [question] (2026-11-17, from backlog) Review per-person privacy inside a workspace
  - **Area:** Accounts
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

- B-083 [question] (2026-10-29, from backlog) Should deleting a roast get the "I understand" checkbox (CLAUDE.md rule 7)? It uses the plain confirm dialog today.
  - **Area:** Home roasting

- B-084 [question] (2026-10-29, from backlog) Should other members be able to get a resting bean's reminder, not only whoever set it resting (roadmap: Resting beans)?
  - **Area:** Home roasting

- B-086 [question] (2026-12-13, from brief-plan) Decide whether refundDeletedAiCharge / markAiChargeStarted should log and continue instead of throwing, especially inside failSuggestion / failRecapSummary (worker/src/producer.ts:41-47)

- B-103 [question] [medium] (2026-12-26, from release-promote) Decide when `testing` is released to `main`
  - **Area:** Deployment & the app
  - **Status:** idea
  - **Why:** `main` is what end users get and `testing` is where changes are
    tried first. Nothing says when `testing` should go to `main`, so releases
    happen at random. The first What's new entry (0.1.0) went to `testing`
    on 2026-12-26 ahead of any `main` release, so its items cover everything
    since `2026.12.01`.
  - **Open questions:**
    - A fixed schedule (for example every two weeks), or a release once the
      checklist items for a cycle are ticked?
    - How long a change stays on `testing` before it can go to `main`.
    - Which version number each release gets (0.1.0, 0.2.0, ...) and who
      edits the What's new entry for changes that land on `testing` before
      the release (WHATS-NEW-20, -21).
  - **Size:** S to decide; the steps then go in `docs/testing-checklist.md`.

## Done

- B-115 [idea] (2026-12-29, from grill) Easy mode for people who don't want to log data
  - **Area:** Brewing & logging
  - **Status:** done (2026-12-30): a personal setting. The Brew page shows only
    the main choices, Finish saves the brew by itself, and a short page asks
    for stars and quick tastes. Insights has fewer tabs. Turning it off can
    convert the quick tastes to taste scores. See
    [F-EASY-MODE](docs/specs/features/F-EASY-MODE.md).

- B-116 [idea] (2026-12-29, from grill) Typical grinder settings from the web, and recalibrating a grinder
  - **Area:** AI suggestions
  - **Status:** done (2026-12-30): a grinder's page looks up its specs and
    typical settings on the web, or you type them. A suggestion uses the
    typical range when there are no brews or starting point, shifted by an
    offset learned from well-rated brews. Recalibrate shifts saved settings
    after the zero point moved, and New burrs adds the grinder again. See
    [F-GRINDER-DATA](docs/specs/features/F-GRINDER-DATA.md).

- B-006 [idea] (2026-11-08, from backlog) Usual grind adjustment: per method, or learned
  - **Area:** Brewing & logging
  - **Status:** done (2026-12-30): a grinder's page shows how far you usually
    move the dial for each method, learned from your own brews, and the AI uses
    it when no usual adjustment is typed. See
    [F-USUAL-GRIND](docs/specs/features/F-USUAL-GRIND.md).

- B-005 [idea] (2026-10-23, from backlog) Grind settings for multi-ring grinders
  - **Area:** Brewing & logging
  - **Status:** done (2026-12-30): a grinder has a dial style, the stored
    setting on a dial with turns is its total clicks from zero, and every
    place that takes or shows a setting uses the dial's way of writing it.
    The AI works in total clicks. See
    [F-GRIND-DIAL](docs/specs/features/F-GRIND-DIAL.md).

- B-052 [idea] (2026-10-30, from backlog) Back up every setting
  - **Area:** Backups
  - **Status:** done (2026-12-22): workspace backups (version 7) carry each
    member's Insights charts, layout and research in a `members` block;
    Settings → Account exports and imports a person's own settings with
    secrets blanked. See
    [F-SETTINGS-BACKUP](docs/specs/features/F-SETTINGS-BACKUP.md).

- B-089 [idea] (2026-12-13, from user) "What's new" pop-up after an update
  - **Area:** Deployment & the app
  - **Status:** done (2026-12-22): releases are semver tags, the What's new
    card shows unseen entries once per person, and Settings → What's new
    lists them all. Versioned image tags are B-098. See
    [F-WHATS-NEW](docs/specs/features/F-WHATS-NEW.md).

- B-093 [idea] (2026-12-14, from grill) Starter data extras: named recipes, water, drinks
  - **Area:** Settings & configuration
  - **Status:** done (2026-12-22): first-time setup offers six named recipes
    under their brewers, two starter water profiles and three drink
    categories. See
    [F-STARTER-EXTRAS](docs/specs/features/F-STARTER-EXTRAS.md).

- B-030 [idea] (2026-10-23, from backlog) Drink categories: what else they could do
  - **Area:** Bar & menu
  - **Status:** closed with no change (2026-12-21, grill). The menu
    builder's add dialog already has a per-category Select all. A
    linked section that picks up new drinks in a category by itself
    was rejected: most people want a hand-picked menu, and it adds
    sync rules. Drinks stay sorted by name inside a category on the
    brew page.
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

- B-004 [idea] (2026-11-09, from backlog) Starter data for a new workspace
  - **Area:** Settings & configuration
  - **Status:** done (2026-12-14): the skippable workspace setup adds
    selected brewers, a starter recipe per brewer, and a grinder. Owners
    can rerun it from Settings → Data. Extras are B-093.

- B-090 [idea] (2026-12-13, from user) Inventory by weighing the container
  - **Area:** Brewing & logging
  - **Status:** done (2026-12-14): save empty container weights, assign them
    to beans, and count stock in the inventory list, one bean at a time,
    or from a bean’s Weigh action. Split stock is B-092.

- B-091 [idea] (2026-12-13, from user) Log a brew for another member
  - **Area:** Brewing & logging
  - **Status:** dropped (2026-12-13): left over from setting up guest
    brews. Brews made for someone are "Who it's for" (built); a member's
    share in their own stats is B-067.

- B-061 [idea] (2026-11-16, from backlog) More than one species on a bean
  - **Area:** Brewing & logging
  - **Status:** done (migration 0078: `varieties` and `species` are lists,
    `docs/api/beans.md` §4). Percentages: not planned, roasters rarely give
    them. The suggestion list grew with World Coffee Research and national
    selections, and the form rewrites known spellings ("SL-28" to "SL28").

- B-062 [idea] (2026-11-16, from backlog) Bean stock count that includes resting coffees
  - **Area:** Brewing & logging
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

- B-063 [idea] (2026-11-16, from backlog) Batch number as its own optional column on beans
  - **Area:** Brewing & logging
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

- B-070 [idea] (2026-11-30, from backlog) Quick entry page for logging brews
  - **Area:** Brewing & logging
  - **Status:** done (branch `quick-entry`; roadmap: "Quick entry after
    Finish"). Left for later: reading a value from a Bluetooth scale on a
    step (item 9).

- B-016 [idea] (2026-11-14, from backlog) Research-based suggestions: a living research list
  - **Area:** AI suggestions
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

- B-017 [idea] (2026-11-14, from backlog) Several routes per suggestion, and recording which was used
  - **Area:** AI suggestions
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

- B-018 [idea] (2026-11-14, from backlog) Like or dislike a suggestion
  - **Area:** AI suggestions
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

- B-019 [idea] (2026-11-14, from backlog) Brew profile: running figures for the AI
  - **Area:** AI suggestions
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

- B-020 [idea] (2026-11-14, from backlog) Learned preferences
  - **Area:** AI suggestions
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

- B-021 [idea] (2026-11-14, from backlog) Research settings, and adding your own research
  - **Area:** AI suggestions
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

- B-022 [idea] (2026-11-14, from backlog) Step changes in a recipe (cold bloom, staged temperatures)
  - **Area:** AI suggestions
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

- B-027 [idea] (2026-11-30, from backlog) Add charts to chat from their cards
  - **Area:** Insights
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

- B-039 [idea] (2026-10-29, from backlog) Running low on roasted coffee
  - **Area:** Home roasting
  - **Status:** done (branch `roasted-low`; roadmap: "Brews use up bean
    stock, and low roasted stock"). Left open: a threshold per green coffee,
    and the notice suggesting a roast plan once 38 exists.

- B-114 [debt] [low] (2026-12-29, from slop-audit) Quick fix: Scope worker Vitest `globalSetup` to integration projects so pure unit suites run without MariaDB or Redis (`worker/vitest.config.ts:30`, `worker/vitest.config.ts:56`, `worker/vitest.config.ts:67`). -> fixed 2026-12-29
  - `globalSetup` now sits on the `integration-shared` and `integration`
    projects, as in `backend/vitest.config.ts`. Checked by running the unit
    projects with no network: they failed on MariaDB before and pass now.
- B-100 [debt] [low] (2026-12-22, from slop-audit) Quick fix: Gate channel re-entry notice on imported channels, disable What's new dismiss while saving, and add component tests (`frontend/src/components/AccountSettingsBackup.vue:118`, `frontend/src/components/WhatsNewCard.vue:40`). -> fixed 2026-12-27
  - **Area:** Settings & configuration
  - **Status:** done (2026-12-27): `frontend/src/components/` now has mounted component tests (the `components` project in `frontend/vitest.config.ts`).
  - **Why:** importing account settings without `Notification channels` ticked still prints the disabled-channels warning, `WhatsNewCard.vue` leaves `×` enabled during `setPreferences`, and neither component has a mounted Vue component test.
  - **Approach:** show the channel sentence in `AccountSettingsBackup.vue` only when `notificationChannels` was imported and non-empty, add a `saving` guard on `WhatsNewCard.vue` dismiss, and add component tests for both.
  - **Size:** S

- B-101 [debt] [low] (2026-12-22, from slop-audit) Quick fix: Decouple `settings-backup-guard.test.ts` from DB-backed modules so classification guards run without `DATABASE_URL` (`backend/tests/settings-backup-guard.test.ts:4`, `backend/vitest.config.ts:32`). -> fixed 2026-12-27
  - **Area:** Maintenance
  - **Status:** done (2026-12-27): the lists are in `backend/src/accountBackup.ts`, the roles in `backend/src/auth/roles.ts`, and the guard runs with `npx vitest run --project guard`.
  - **Why:** `settings-backup-guard.test.ts` only checks static column and preference lists, but importing `accountSettings.ts` and `backup.ts` evaluates `db.ts` (`requireEnv("DATABASE_URL")`) and runs under `setup-shared.ts`.
  - **Approach:** `MEMBER_COLUMNS_BACKED_UP` and `MEMBER_COLUMNS_NOT_BACKED_UP` already moved to `backend/src/backupMembers.ts` (no `db.ts` import, 2026-12-22 Cooldown). Move `ACCOUNT_BACKED_UP` and `ACCOUNT_NOT_BACKED_UP` out of `accountSettings.ts` the same way, then run the guard outside the DB-backed Vitest project.
  - **Size:** S
- B-113 [debt] [low] (2026-12-28, from quick-fix) Quick fix: Clear the Vue compiler warning about `v-model="draft"` on a `const` reactive object (`frontend/src/views/BrewView.vue:2180`, `frontend/src/views/BrewView.vue:2181`, `frontend/src/views/JournalEntryView.vue:507`). -> fixed 2026-12-28
  - The forms change the draft's fields and never replace it, so both views
    pass `:model-value`.
- B-112 [debt] [low] (2026-12-28, from slop-audit) Quick fix: Add mounted tests for `SettingsBrewSetupView` and `BrewView` setup `Use weight` buttons, support mounted view tests under `src/views/`, and match `UseWeightButton` `aria-label` to dynamic yield labels (`frontend/src/views/SettingsBrewSetupView.vue:107`, `frontend/src/views/BrewView.vue:1924`, `frontend/src/components/BrewFields.vue:256`, `frontend/vitest.config.ts:10`). -> fixed 2026-12-28
  - Mounted view tests are named after their view (`src/views/**/*View.test.ts`),
    so helper tests beside them stay without jsdom. The yield button is named
    after the label the box has at the time.
- B-108 [bug] [high] (2026-12-27, from pr-implement) Quick fix: Grounds out in Quick entry doesn't set the dose (`frontend/src/components/QuickEntryDialog.vue`) -> fixed 2026-12-28
  - One `setGroundOut` in `frontend/src/lib/brewDraft.ts` now holds the rule
    for brew setup, the log form and Quick entry.
- B-110 [bug] [high] (2026-12-27, from testing) The scale couldn't be connected again after walking out of range, until the phone was rebooted (`frontend/src/stores/scale.ts`). -> fixed 2026-12-28
  - Two causes. GrapheneOS had turned Bluetooth off by itself: a page can't see
    or prevent that, so the bar now says to check Bluetooth. And Vanadium often
    connects without passing packets on (B-111): the app now notices within 2
    seconds and connects again.
- B-107 [bug] [high] (2026-12-27, from pr-implement) Quick fix: Finish & Save showed a blank page when Quick entry had no fields, which is the default (`frontend/src/components/QuickEntryDialog.vue`). -> fixed 2026-12-27
  - With no steps the pop-up read the label of a missing field, so the log
    form failed to draw and the brew couldn't be saved. It now draws only
    when it has steps.
- B-009 [idea] (2026-11-10, from backlog) Bluetooth scales
  - **Area:** Brewing & logging
  - **Status:** done (2026-12-28; roadmap: "Bluetooth scales"). Spec:
    [F-BT-SCALE](docs/specs/features/F-BT-SCALE.md). Bookoo Themis Ultra, plus
    the Themis Mini as untested. Left for later: more brands (B-105), the
    weight curve and moving on by weight (B-106).
