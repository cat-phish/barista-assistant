# Features

What the app does, briefly, kept up to date as features land. The contracts
are in `schema.md`, `api/` (index in `api/README.md`) and `timer_architecture.md`; upcoming work is in `BACKLOG.md`, and completed
work is in `roadmap.md`.

## Accounts & workspaces
- **Accounts:** email + password; the session is an httpOnly cookie. A
  **name** (Settings → Account) is what others see on brews and servings
  and in the members list; without one they see the email. Logging in
  stays by email.
- **Notifications:** each person sets up where their reminders go (Settings
  → Notifications): ntfy, Gotify, Pushover, Discord, Telegram, Slack or any
  webhook, each with its own on/off and a **Send test**.
- **Workspaces:** shared spaces (e.g. a household or café) with roles: owner,
  barista (can log and edit), viewer (read-only).
- **Workspace time zone:** Settings → Defaults lets owners set the
  workspace's time zone, overriding the server's `BREW_TIMEZONE`. Older brews
  logged without their device's time use it (roast age for the AI, times in
  reminders), and so do recap notifications for members who haven't set
  their own.
- **Field visibility:** Settings → Fields lets owners hide the optional brew,
  bean and recipe fields the bar doesn't use, for everyone. Hidden fields
  keep what's recorded (shown again when editing something that has a value)
  and still reach the AI.
- **What the AI sees:** Settings → AI lets owners switch off details the
  analysis sends (TDS, water, origin, recipe steps…, grouped by brew, bean,
  recipe and history), for the whole workspace. Switched-off details are left
  out of what's sent and the prompt stops mentioning them. Two history
  switches: send unrated earlier brews with "Suggest parameters", and
  analyze unrated brews at all.
- **Auto-analyze:** also under Settings → AI, off by default. Each rated brew
  gets an AI suggestion 5, 10, 15 or 30 minutes after it's saved (time to fix
  a typo or delete a mistake); one saved to rate later gets it once it's
  rated. Optionally capped at a number a day; asking for one yourself always
  works. Journal cards mark brews not analyzed yet ("Not analyzed") and
  ones on their way ("AI at 9:15"); a failed analysis says why, with Try
  again.
- **Backup and restore:** Settings → Data. Owners download the whole
  workspace as one JSON file (lists, beans, equipment, recipes, drinks, the
  menu, and every brew with its marks, prep, problems and AI suggestions),
  or with "Include bean photos" a .zip with the photos too.
  Anyone signed in can restore a backup, from Settings → Data or the
  workspaces page, as a **new** workspace they own: every brew becomes
  theirs, the public menu starts off, members are invited again.
- **Export and import by list:** each list page (beans, recipes, drinks,
  ingredients, brewers, grinders, water, vessels, prep items, brew problems,
  the journal) exports the items picked in "Select to
  export…" and imports into that list with "Import…". Settings → Data
  exports whole lists, several at once, and imports several at once. What
  items need comes along (a recipe's brewer and grinders, a drink's
  ingredients, a brew's bean). An import previews what's new and what's
  already here by name, and either uses what's here or adds copies
  ("House V60 (2)"); the same brew is never imported twice. Owners only.
- **Cut-off table text:** list tables keep each cell to one line. Hover a
  cell that's cut off for its full text; tap a row (on a phone too) and
  its cells show in full while it's open.
- **Spreadsheets (CSV):** the journal (one row per brew, names instead of
  IDs, with the worked-out ratio and extraction, and who it was for) or the beans, from
  Settings → Data. Owners only.
- **Guests:** Settings → Guests keeps the people you brew for besides
  yourself (a partner, friends, café regulars): a name and notes, archived
  when they stop coming (history keeps them). Owners and baristas edit it.
  Not linked to accounts yet: that waits for an invite the member accepts.
- **Scheduled server backups:** server admins (granted on the server with
  `npm run admin -- grant <email>`) get
  Settings → Server → Backups: a dump of the whole database every day or
  week at a chosen hour, keeping the newest N, in the `backups` folder;
  Back up now, the list with downloads, the last result or error, and how
  to restore one.

## Beans
- **Rating** with the brews' average beside it, and a **Review** of the coffee
  overall, apart from Notes; **Suggest with AI** drafts it, with a suggested
  rating, from the brews you pick.
- Roaster, coffee name, process, **roast level** (light → dark, optional),
  roast date and stock. Optionally the **roast weight loss** (%), which
  tells the AI how developed the roast is.
- **Variety and species:** a bean's varieties (Bourbon, SL28, Geisha…) as
  chips, suggested from a built-in list and the workspace's own while
  typing, and its species (arabica, robusta…; a blend can have several).
  The label read fills them; the bean list shows, filters and sorts by
  them; the public menu can show them; the AI sees them unless switched
  off under Settings → AI.
- **Name suggestions:** roaster, coffee, producer and green supplier
  suggest the workspace's names while you type (archived beans' too; the
  roaster's own coffees first). A roaster, producer or supplier spelled
  differently from one you have ("Proud Mary" for "Proud Mary Coffee
  Roasters" or the other way round, a typo, extra words) gets "You have:
  X · Use", as you type. A new bean of a coffee
  you've had offers **Start from your last bag**, like Duplicate. The
  website field suggests the web addresses your beans have and their home
  pages, the roaster's first; with nothing typed it offers the roaster's
  site.
- **Freezing:** freeze/thaw periods pause the bean's roast age, so "days off
  roast" stays meaningful for frozen coffee.
- **Photos:** up to 6 per bean (the bag, the label), taken with the phone's
  camera (**Take photo**) or picked (**Choose photos**) in the bean form;
  drag to reorder them; the first is the cover, beside the name in the bean list, and the bean's
  details show them all (tap one to see it large). Stored once, upright and
  at most 1024 px, without the photo's EXIF (location, camera). Seen ones
  show offline. Hideable under Settings → Fields. A Duplicate starts
  without them. (`docs/api/bean-photos.md` §4c)
- **Fill in with AI:** a card under the bean form's photos. Take or pick
  photos of the label just for the read (not kept), keep "Also read the
  bean's photos" ticked or not, and press Fill in: the AI fills in the
  empty fields:
  roaster, coffee, process (one of the workspace's), origin, altitude,
  tasting notes, roast date and level, bag weight, website. A field that
  already says something else gets "Label says: X · Use". Nothing saves
  until you save. Owners can turn it off under Settings → AI → Bean labels.
  With **Web lookups** allowed under Settings → AI (off by default), there is
  also **Also look it up on the web**: ticked
  for a read, it takes longer and searches the roaster's site for what the
  label leaves out; each find shows as "Web says: X · source · Use", never
  filled in by itself. **Look it up on the web** runs the search alone,
  from what the form says: to try again without reading the photos again,
  or from details typed in by hand. The pages it looked at are listed under the card,
  to look up by hand what it missed (often the altitude). You can leave the page while it reads (a notice
  says when it's done, "Back to the bean"); an unsaved new bean is kept
  until you're back.
  (`docs/api/bean-label.md` §4d)

## Bar setup
One **Bar setup** section with tabs: Brewers, Grinders, Water, Vessels, Prep, Problems, Notes and Menu.
Brewers and Grinders are tables like Recipes: filter brewers by type (pour
over, immersion, espresso) and grinders by hand or electric, with a **Show
archived** checkbox when there are archived ones (where Restore is); sort by
any column (name, type, category; power, burrs, adjustment; date added), unset
values last; tap a row to see details and edit or archive it. Filter and sort
are remembered. **Delete** is on the edit page (for brewers, grinders, water,
recipes, drinks, ingredients and prep items): it says what
would be unlinked or removed and asks for "I understand" first.
Adding and editing a brewer, grinder, ingredient or prep item happen on their own page
(the **Add** button sits at the top of each list, like Recipes and Drinks).
- **Notes:** what you look up again and again but isn't a brew, bean or
  recipe: a descaling routine, how much cleaning powder for a full tank, a
  burr-cleaning routine. A note has a title and blocks in any order:
  **text** formatted like chat replies (bold, lists, headings, tables), and
  **calculators**. A calculator has inputs (Water in tank: 1.8 L) and
  results worked out by formula (Descaler powder = `water * per_litre`, 36
  g); a new one starts blank with one input, or from a template (amount
  per volume, ratio, dilution).
  Anyone can type into a calculator's inputs: it's remembered on that
  device and doesn't change the note. Search titles, text and calculators;
  **Pin** keeps a note at the top for everyone. Notes are in backups and
  export by list; the AI never sees them.
- **Vessels:** carafes, mugs and cups, each a name and a weight. On the brew
  log, **Weighed** beside the yield or shot weight says how it was weighed:
  directly, or in a vessel. Pick a vessel and the box takes the total, and
  the vessel's weight comes off to make the yield. Past brews keep the weight
  they were saved with if a vessel is re-weighed. A recipe or brewer can set
  a default vessel. A new brew takes, first to last: a repeated brew's
  vessel (if Repeat brews keeps it), the recipe's default, the brewer's, the
  last one used (if remembered), else directly. Remembering or repeating the
  vessel are settings, off by default.
- **Grinders:** per workspace, with optional details: stepped/stepless,
  setting range and step size, burr type and size, hand/electric, and
  variable speed with an RPM range. The range and step let the AI talk in
  clicks; brews on a variable-speed grinder record the RPM too. Archive a grinder you've stopped using
  to keep its name in history; deleting it unlinks its brews.
  **Dial style** says how the grinder writes a setting: a plain number, turns
  and clicks (2.42 on a Kingrinder K6), or turns, numbers and clicks (2.1.0 on
  a 1Zpresso), also for dials whose numbers run backwards within a turn. The
  form shows a few settings from fine to coarse to check it against the
  grinder. The range and starting points are then typed the same way, with a
  line under each saying what was read ("2 turns, 4 clicks"). Brew setup, the
  log form, Quick entry and editing a brew take and fill in the grind setting
  the same way, and their −/+ buttons move it by 1 click. So do a recipe's
  grind starting points and an experiment's base grind, and the recipe list and
  an experiment's page show their settings like that too, and so do the Journal,
  the coffee's history above Suggest parameters, AI chat's proposal cards and
  Insights. Charts are spaced by total clicks with the dial's labels, and their
  tables show both: "2.42 (162 clicks)". The CSV export keeps the total clicks.
  Picking a grinder
  with another dial empties the box, so a setting is never read on the wrong
  dial.
  Under **Usual adjustment**, the page shows how far you usually move the dial
  for each method, learned from your own brews: "You usually move about 3
  clicks for filter". It appears after 5 changes of the grind between brews of
  the same coffee and recipe. When you haven't typed a usual adjustment, the AI
  sizes its grind changes by the learned one for the brew's method.
  Changing the dial of a grinder with saved settings opens a dialog that asks
  what the saved numbers are: settings as the old dial wrote them, which are
  converted (2.42 becomes 162 clicks), or already total clicks, which stay. It
  shows up to five settings before and after, how many brews, recipes and
  starting points it covers, and which can't be read. If an old "2.4" can mean
  40 clicks or 4, it asks which. It also lists every setting that comes out
  above 10 turns, since that one may already be total clicks. Converting needs **I understand**, and a
  barista can do it only when all the brews are their own. A setting that can't
  be read is shown as "2.75 (old setting)" until you edit it.
  **Typical settings** on a grinder's page is a list of the usual range for each
  brew method or style on that grinder model, such as 22–28 for filter on a C40.
  You type it yourself or use what the web lookup found; it's kept apart from
  Starting points, which are your own settings. Changing the dial converts the
  ranges, and Recalibrate leaves them.
  **Look up this grinder** on a grinder's page searches the web for its specs
  (dial style, range, step size, burrs) and typical settings. It lists what it
  found for boxes that are still blank, each with a link to its page and
  **Use**, which fills it in on the form. Nothing is saved until you save the
  grinder. Settings are shown the way your dial writes them: 1Zpresso's 2.3 is
  2.7.0 on a JX with backward numbers. A range in turns can be used once the
  clicks per turn are filled in. It's for owners and baristas, needs an AI
  model, and has to be allowed under Settings → AI → Web lookups. Leaving the
  page drops the results. (`docs/api/grinders.md` §3b)
  **Calibration offset** says how far your grinder sits from those typical
  settings: "Your grinder runs about 6 clicks coarser than typical, from 3
  well-rated brews by everyone in this workspace." It is learned once 3 brews
  rated 4 or more fit one typical setting, and follows the brews when they
  change. With an AI model set up you can type your own or turn it off, for
  everyone in the workspace.
  When a recipe has no brews and no starting point on a grinder, **Suggest
  parameters** picks a grind inside the typical range, shifted by the
  calibration offset: 22–28 with an offset of +2 becomes 24–30. Without a
  typical setting for the method, the grind stays blank.
  **Recalibrate** on a grinder's page shifts its saved settings after you moved
  its zero point: with − and 3, an old 20 becomes 17. It covers all brews or
  those between two days, and, unless you untick it, the recipes, starting
  points and open experiments. The dialog first shows some settings before and
  after, how many it covers and how many of the brews are other people's. It
  needs **I understand**, changes nothing if a setting would go below 0, and a
  barista can do it only when the brews and experiments it changes are their
  own. The
  opposite change with the same dates puts them back.
  **New burrs** on a grinder's page adds the grinder again with other burrs, such
  as "DF64 (SSP MP)", so settings from the two never mix. The new one gets the
  dial, range, step size, power, speed and the methods it can't grind for. Brews,
  recipe settings, starting points, typical settings, the calibration offset, the usual adjustment and notes stay with the
  old one, which is archived unless you untick that.
  The AI works with the total clicks on a grinder whose dial has turns: its text
  talks in changes ("4 clicks finer"), and a setting it suggests is shown the
  dial's way.
  In AI chat a setting is shown both ways, "1.9.1 (34 clicks)", and you can type
  one as your dial shows it; the reply repeats it, so a misreading is easy to see.
- **Brewers:** whatever makes the coffee (V60, French press, AeroPress, OXO
  Rapid Brewer, an espresso machine). Two separate ideas describe one:
  - **Brew method**, Filter or Espresso: decides the recipe fields, steps
    and timer, and which drinks the brewer can make. It can't change while
    recipes use the brewer.
  - **Category**: your own grouping for the brew page and the menu.
  How a cup is brewed (pour over, immersion, a soup shot) is the recipe's
  **style**, since one brewer can do several; a brewer's row lists its
  recipes' styles.
  Espresso brewers also record what they can do: pre-infusion (none /
  automatic / manual), flow control and pressure control (none / manual /
  programmable). A brewer has an optional category (where it's listed when
  brewing) and can go on the menu as the plain brew, under a menu name
  ("Espresso" for the machine). Archived like grinders once brews used it;
  deleting is refused while recipes use it.
- **Prep:** the prep checklist (WDT, a puck screen, a paper filter…), in
  the order the brew page lists it; drag to reorder or move with ↑/↓ on
  the list, with Archive/Restore and Delete on the edit page. Each item is **offered for** every brew, or for the methods
  and brewers ticked on its page (a paper filter sandwich for Espresso and
  the Oxo Rapid Brewer, not the V60); the list shows which.

- **Problems:** what can go wrong while brewing, the brew log's checklist,
  on its own Bar setup tab next to Prep and working the same way: reorder
  on the list, name, **offered for**, Archive/Restore and Delete on each
  problem's page ("Paper taste" for filter and the Oxo Rapid Brewer, not a
  moka pot).

Both checklists save their order immediately and restore it if saving
fails.

## Recipes
- **Style** (optional): how the recipe brews, from its brewer's method:
  Pour over, Immersion, Hybrid, Cold brew or Other for filter; Standard,
  Soup or Other for espresso. Descriptive (lists, the brew page, the AI, which judges
  a soup shot as a soup shot); moving a recipe to the other method clears it.
- **List:** a table (Name, Brewer, Style, Dose, Added), filtered by brewer and
  sorted by name, style or date added, from the headers or the Sort menu (phones use the
  menu); tap a row for windows, grind, steps and actions. The filter and sort
  are remembered. Recipes from before dates were tracked date from their
  first brew.
- A recipe belongs to one brewer. **Duplicate** copies one (steps and grind
  starting points included) to adapt it, e.g. for a second espresso machine,
  which is preselected when there is one.
- Dose, water (live coffee:water ratio), temperature, target finish window.
- **Expected yield** fills in automatically from an estimate: the brewer's
  grounds retention (typed on the brewer, or learned from your measured brews
  with it), else a light-roast default (grounds keep ≈ 2 g of water per g of
  coffee). Typing your own number keeps it; "Use estimate" switches back, and
  a saved yield that your brews with the brewer clearly beat says so.
- **Steps** run one after another, each with a time and how it moves on:
  **automatically**, **automatically with a "Log it" button** (to record when
  you really did it), or **when you tap Next** (the time is a guide; e.g. a
  bloom that waits for the kettle to reach temperature). Pour-over types:
  bloom pour, pour, swirl, stir, wait, press, other, with a "pour to" weight and
  an optional temperature ("pour at 93 °C"). A pour's rate in g/s is worked out
  from its grams and time unless you type one; the form warns when a typed rate
  is too slow, or when the time looks like it includes waiting. Each row shows when it's planned
  to start and end ("Starts at 0:30 · Ends at 1:15", ≈ after a step that
  waits for a tap), and a line under the steps shows where they end against
  the target finish window ("Steps end at 3:15 · Target finish 3:00–3:30",
  in the warning colour when outside it), with the target finish (shot
  time) box right under it to fix a mismatch; the form also warns when the
  window ends before the steps do, espresso included. Typing one end alone
  gives the other ±15 s (±3 s for an espresso shot). Drag to reorder, or
  insert between
  steps. The last step can run until you finish.
- **Step times that scale with the batch** (not espresso or long steeps):
  ticked, pour and wait steps take longer for a bigger batch and less for a
  smaller one, by time × (batch ÷ recipe)^the scaling factor (0.5 to start;
  1 is linear). Its hint shows what a double and a half batch's 1:00 step
  takes. The target finish window moves by what the steps gain or lose.
  Hideable under Settings → Fields.
- **Prep steps** (**Add prep step**, any method): what to do before the timer
  starts, such as rinsing the filter or warming the cup, with an optional
  countdown. They sit above the other steps and don't count toward the brew
  time. The timer page walks through them before Start, one card each with
  **Done**; a timed one has its own countdown that beeps at 0 and doesn't
  start the brew clock. Start works once they're all done; **Skip all** skips
  the ones left. A prep step can record a weight (**Records**: Beans in or
  Grounds out, each once per recipe): its card then has a box for it, which a
  connected Bluetooth scale fills in after you tare your cup. **Done** keeps the
  weight, and Grounds out also sets the dose. Above the cards are the recipe,
  the bean and this brew's amounts ("15 g → 250 g · 1:16.7"). Records is a field you can hide
  (Settings → Fields).
- **Grind starting points** per grinder, and an optional **default grinder**
  that's selected for you when you brew the recipe (otherwise the last
  grinder you used).
- **Default prep:** the prep items (offered for its brewer) that start
  ticked when you brew the recipe; a field you can hide (Settings → Fields).
- **Espresso recipes:** dose and target shot weight (ratio 1:2 style), target
  shot time and first-drop windows, temperature, and a **shot profile**: steps
  of pre-infusion, soak (pump off), pressure (bar) or flow (g/s or ml/s, set
  per recipe), each held or ramped ("9 → 6 bar", "4 → 2 g/s"), which can also
  end **at first drop**. E.g. 9 bar until first drop → soak 10 s → flow 4 → 2
  g/s until done; or pre-infuse 3 bar 10 s → soak 10 s → 9 bar.

## Drinks & ingredients
One **Recipes** section with three tabs: Recipes, Drinks, Ingredients.
- **Ingredients:** reusable preps that finish a drink: milk, foam, syrup,
  ice, water, other, each with free-text instructions (e.g. orange-infused
  cold foam: steep peel in cream overnight). Archived ingredients can't be
  added to drinks; deleting one takes it out of its drinks. The list is a table (Name, Type, Used in, Added), filtered by
  type or "Not in any drink", sorted by any column (most-used first, say);
  tap a row for its instructions, the drinks it's in (links) and the units
  they measure it in. Filter and sort are remembered.
- **Drinks:** what you serve. A drink needs a **brew method**, Filter or
  Espresso, not a particular device: any brewer of that method can make it
  (The Atlas on a V60, French press, AeroPress or OXO; a latte on any espresso
  machine), with that brewer's recipes (an optional default recipe is
  preselected when it fits), finished with ingredients in order, each with an amount (a
  number and a unit: fl oz, ml, g, or any typed unit like "pump", which is
  then suggested next time) and a note ("Orange cold foam · 40 g · spooned on
  top"). An optional **default size** (fl oz or ml) is what the amounts are
  for. Optional free-text **instructions** say how to make it. A plain "V60" isn't a
  drink: it's the brewer itself, which can go on the menu (Bar setup →
  Brewers: show on menu, menu name, description, category).
- **Variants:** like cocktail riffs, a drink can be a variant of another
  (Vanilla Latte of Latte, Iced Vanilla Latte of Vanilla Latte). **Make a
  variant** copies the drink into a new, independent one linked to it; later
  changes to either don't carry over. The list shows variants under their
  parent; deleting a drink moves its variants up a level.
- **Categories:** a managed, ordered list ("Espresso milk drinks", "Specialty
  drinks") at the bottom of the **Drinks** page, below the list: add, rename,
  reorder, delete (its drinks become uncategorised). They group drinks under
  "What are you making?" when brewing, after the brew methods, and filter
  the drinks list. The public menu has its own sections.
- **Drinks list:** a table (Name, Category, Method, Added), filtered by
  category and sorted by name (variants stay under their parent), category
  (in the categories' order), method or date added, from the headers or the
  Sort menu; tap a row for its recipe,
  ingredients, size and actions. The filter and sort are remembered.

## Brewing
- **Category → Drink → Brewer → Recipe**, the same for everything: pick a
  **category** (Pour Over, Espresso, Specialty Drinks…, then Other for
  uncategorised ones); then a **drink** (variants under their parent) or
  **Just filter coffee / Just espresso** for a plain brew of the category's
  brewers; then a **brewer**: any of the drink's brew method, or the
  category's own for a plain brew, with the default recipe's brewer, else the
  last one used for that method, preselected; then one of that brewer's
  **recipes**. A brewer with no recipes yet is still offered, with "No recipes
  yet: Add a recipe" (opening the recipe form for it). The last choices are
  remembered. Every category is listed: an empty one says so and links to
  adding a drink in it. A category can mix methods (Specialty Drinks: The
  Atlas is filter, Orange Truffle espresso); the drink list then names each
  drink's method. A drink with a default size gets a
  **Size** field: 12 fl oz on an 8 fl oz latte scales every ingredient ×1.5
  (rounded to whole ml/g, 0.1 fl oz, or half pumps/spoons). On a filter
  brewer the coffee batch scales too; an espresso shot stays as the recipe
  says. The size made is saved on the log and shown in the journal, and the
  AI sees the scaled amounts. **Something else (no recipe)** logs a brew
  without one. A drink's ingredients show as **Finish with** on setup; once
  the brew is done, a **Finish the drink** card shows them (scaled) with the
  drink's **instructions** ("Add the syrup to the cup…"), on the log screen
  and after saving. The brew is saved with the drink.
- **Tasting a drink:** for a drink with ingredients the log has two parts:
  **The brew** (optional rating and notes, if you tasted it on its own: the
  shot, or the V60 cup) and **The drink** (rating and notes). Brews served on
  their own keep one rating and notes.
- **Setup:** three cards. **What you're brewing** picks the bean, recipe and
  grinder; **AI suggestion** (Suggest parameters) sits above the batch, so a
  suggested ratio shows up right below it. It can offer up to three
  routes (say, more water or a finer grind), each with why and the research
  it follows; a route's grind, temperature and ratio go into the brew only
  when its **Use these values** is tapped, and the brew remembers which
  route it came from; **Dismiss** drops it; **Batch and starting point**
  holds the batch, temperature, grind and the rest, shown from the start
  (not only once a bean is picked). The grind pre-fills from your last brew
  of that recipe on that grinder, else the AI suggestion (once used), else the recipe's
  starting point. Start and Log stay disabled until the bean and the batch
  are set, with a line saying what's still missing ("Choose a bean.",
  "Enter a size.").
- **Easy mode:** a personal switch in Settings → Preferences, off by
  default, for people who only want to follow a recipe. Setup then shows the
  bean, what you're making, the brewer, the recipe, the size and the grinder,
  with one card for the scale slider, dose, water (espresso: the shot),
  yield, temperature and grind.
  - **More options** holds the rest: the ratio, prep, the target finish or
    steep window, where it steeps, RPM, beans in / grounds out, this bean's
    history, and what Suggest parameters asks with. It is closed each time
    setup opens, and its values are still saved with the brew. If one of them
    stops the brew from starting, it opens and shows what's wrong.
  - **Suggest parameters** shows only its main pick. **Only mine** stays
    beside it.
  - **Measure espresso by** (Settings → Preferences, under Easy mode): weight
    or volume. By volume, the shot is typed in ml on setup and is the timer's
    target in ml, for people without a scale. Measure it without the crema.
    1 ml counts as 1 g.
  - A brew can't start until the dose and the water (espresso: the shot) are
    amounts that can be saved. Without a recipe, setup asks for the dose and
    the water; normal mode asks for them on the log form.
  - **Finish** saves the brew at once and opens a short rating page; there
    is no log form. The shot weight and the filter water come from a connected
    scale, else from setup. A filter brew's yield stays blank.
  - If saving fails, or the server doesn't answer within 15 seconds, the page
    says "Not saved yet" with **Try again**. Trying again never saves the brew
    twice.
  - A mistyped water temp, grind, RPM, beans in or grounds out shows an error
    on setup but doesn't stop the brew. If it isn't fixed, the brew is saved
    without it, and the page after says so, with **Edit entry**.
  - **The rating page** has stars, quick tastes and who it's for. For a drink
    with ingredients, such as a latte, the stars rate the finished drink; for
    plain coffee they rate the brew.
    - The quick tastes are **Just right** and four pairs, such as **Too
      strong** and **Too weak**. One side of each pair can be picked. Just
      right clears them all.
    - Who it's for is one folded line ("For you"), hidden when Settings →
      Fields hides it.
    - **Done** saves what was picked, and **Not now** skips it. Both go on to
      the "Brew saved" page, with the AI suggestion when there is a model.
    - **Undo** deletes the brew without asking, puts its beans back in stock
      and returns to setup with the same choices.
  - **Log a brew without the timer** (a cold brew: **Log a finished one**)
    opens the rating page first, with one extra box for the time (the steep
    time), which has to be filled in. **Done** saves the brew, and **Back to
    setup** keeps the choices. After a failed save you can still change
    something; the brew is then saved with the change.
  - A cup for an experiment uses the normal setup.
  - **Insights** has fewer tabs: Overview, Brews, Beans, Methods, Recipes, Recap
    and Chat. Explore, Experiments, Prep and Grinders are hidden, with the
    charts and totals they put on the Overview, and so is **Finish time
    against the window**. Your added charts and layout are kept, and come back
    when Easy mode is off.
  - **Turning it off** changes no brews by itself. If you have brews with quick
    tastes, a dialog offers to turn those into taste scores, such as **Too
    strong** into body 4 of 5, and says how many brews would change. It fills
    only blank scores on your own brews, in every workspace where you can still
    log, and keeps the quick tastes. The scores are estimates and can't be told
    apart later from ones you typed, so it needs **I understand**.
- **Start delay:** Settings → Brew setup → Timer start offers no delay,
  3 seconds or 5 seconds for each brew type (Filter, Espresso, Stovetop,
  Other), per person. Custom methods follow their underlying type. The timer
  counts down before starting, with Start now to skip it and a beep/vibration where
  supported. Cancel clears it; long cold brews start immediately.
- **Prep on setup:** a **Prep** card above Start lists the prep items
  offered for the recipe's method or brewer, to tick as you get ready.
  The recipe's **default prep** starts ticked; without any, what you last
  ticked with that brewer (if remembered), else nothing. The ticks go to
  the log form, where they can still be changed. Hidden with the Prep field
  (Settings → Fields).
- **Remembered from last time:** a new brew starts with what you chose last
  time on this device: what you're making, the brewer for each method, the
  recipe for each brewer, the bean, the grinder and your last grind with it.
  **Settings → Brew setup** (per person) switches each off, or on for the
  water, the prep checklist (for each brewer) and the drink size (for each
  drink). Archived ones are skipped; a drink's default brewer and recipe
  come first.
- **Batch scaling:** the **ratio** (the 15 in 1:15) starts at the recipe's.
  Typing the dose or the water keeps the other and changes the ratio;
  typing the ratio changes the water; typing the approximate yield (in fl
  oz, ml or both, by your preference) sets dose and water at the ratio.
  Each change updates the yield estimate, and whatever you typed last is
  held. Pour targets scale with the water; step times stay the same unless
  the recipe scales them (above), when pour and wait times and the target
  finish follow ("+0:37 in all"). A much bigger or smaller
  dose than the recipe suggests a coarser or finer grind. "Reset to recipe"
  undoes it all.
- **Scale slider:** above the batch (filter and espresso), from ×0.5 to ×2
  in steps of 0.05. It sets the dose as a multiple of the recipe's at the
  ratio as it is, so water, ice, yield or shot weight and the pour targets
  follow; the drink size stays. Typing an amount moves it to match (past
  either end it stays there, and its label shows the real factor, "×3").
  Hideable under Settings → Fields.
- **Espresso shots:** the same setup shows dose, ratio and shot weight
  instead. The dose and the ratio move the shot weight; typing the shot
  weight keeps the dose and changes the ratio. The brew records its recipe's
  brewer, so the espresso machine comes with the recipe.
- **Repeat a brew:** setup can be filled from an earlier brew of your own: quick
  buttons for the latest brew of each of the last 3 things you made (a drink,
  or a plain brew of a method; each shows its recipe, bean and date),
  **Pick a brew…** for any other (filter by bean, recipe or brewer; only
  your own brews, in both), and **Brew
  again** on your own journal entries. It fills the bean (the newest bag of the
  same coffee if that one is archived), what you're making, brewer, recipe,
  drink size, dose and water (espresso: the dose, at the recipe's ratio),
  temperature, grinder, grind and RPM, and the water, and always ticks the
  prep that brew used (not the recipe's default prep). Grinder weights,
  results, ratings and notes start blank, and anything archived since is
  skipped and named. The timer starts when you press Start.
  **Settings → Brew setup** (per person) chooses what's copied: each of
  those but what you're making, the brewer and the prep, plus beans in /
  grounds out, and the earlier tasting notes shown as a reminder on the log
  form. With the bean off, setup keeps the bean it had (to repeat with the
  bag you just opened); with the recipe off, the brewer's last recipe.
- **Rate later:** the log form has a **Rate later** box. Tick it and save
  without a rating, and a reminder ("How was it? Rate your brew") arrives
  after your delay (15 min by default), unless you've rated it by then.
  - Its link opens the brew, where any unrated brew has a quick **Rate this
    brew** card; the AI suggestion is offered once it's rated. The card also
    has who it's for, which can be saved without a rating.
  - Settings → Notifications sets the delay and whether the box starts
    ticked. Turning reminders off hides the box; with no service on it's
    greyed out.
  - In Easy mode there is no box: Finish on the timer asks for the reminder
    if the box is set to start ticked, unless the brew is for a guest. A quick taste also stops it. Your own
    unrated brew then has Easy mode's short form in place of **Rate this
    brew**.
- **For a guest:** the log form's **For a guest** box opens who it's for:
  **Me** plus named guests and a count of unnamed ones. It starts on one
  unnamed guest without you; naming a guest replaces that one. The
  journal entry and card say "For Me and Sam". Ticking it unticks Rate
  later, and adding a guest to a saved brew cancels its reminder. A brew field (Settings → Fields) and a repeat option, off by default:
  a repeat is just for you. **Quick entry**
  can ask it too, once **Who it's for** is ticked in its list.
- **Abandoning a brew:** during the timer or before the log is saved,
  leaving the page, reloading, or tapping **Brew** again asks "Abandon this
  brew?" first; abandoning goes back to setup with your choices kept. After
  a brew is saved, tapping **Brew** goes straight back to setup.
- **Cold brew:** three cold styles.
  - **Cold brew** and **Kyoto drip** steep or drip for hours. Their
    recipes set a steep window (e.g. 12–18 h), fridge or room, and how it's
    served (e.g. 1 : 1 with water); steps are a checklist.
  - **Start steep** saves the brew as steeping, and the journal shows
    "Steeping since …". Before it starts, the steep window can be changed
    for this brew (the recipe's to begin with); the brew keeps it. A
    reminder comes when the brew's window opens (Settings → Notifications →
    Cold brew). **Finish** on the entry adds the steep time, yield, TDS,
    dilution served and the rating.
  - In Easy mode your own steeping brew has **It's ready** in place of
    Finish. It saves the time since the start as the steep time (at most 7
    days) and opens the rating page, without asking for the yield. **Undo**
    there sets the brew back to steeping. If saving fails, the brew stays
    steeping and the page says so. An experiment's cup and someone else's
    brew keep Finish.
  - **Rapid cold brew** (e.g. an OXO Rapid Brewer) uses the normal timer.
    Its target finish can be changed on setup for this brew, and the brew
    keeps it.
  - Both windows are a brew field (Settings → Fields) and a repeat
    option (Settings → Brew setup).
  - All three ask on setup whether it's steeping in the fridge or at room
    temperature (the recipe's, for cold brew and Kyoto drip).
  - Each serving of a batch says **who drank it** (Me, a guest or another
    guest), starting from who the batch was for.
  - All three ask for the dilution served. The AI judges them as served,
    and knows a concentrate's TDS runs high.
- **Iced, brewed hot:** two ways.
  - **Flash chilled** (Japanese iced): ticking it on a filter recipe asks
    for the ice in the server it's brewed onto, in place of the dilution. The ratio and yield count the ice, the pours
    don't, and there's no TDS reading.
  - **Concentrate**: any filter recipe can be served diluted (e.g. 1 : 0.7
    over ice). Its brews ask for the dilution, the TDS is the concentrate's
    and extraction yield works as usual; the AI judges the cup as served.
- **Timer** (pour over and espresso): Previous / Current / Up next cards on
  top, then the buttons, then the clock; the
  current one shows the instruction ("Pour to 150 g (+100)", "9 → 6 bar",
  "Pump off"), the temperature and how it ends, with **Next** or **Log it**
  buttons for steps that need them. Each step starts when the previous one
  really ended. Espresso adds a big **First drop** button (judged against the
  recipe's window), and notes when your machine can't set the pressure or
  flow a step asks for. With no steps it's just the clock (+ First drop).
  A timed step running slow (a pour, a drawdown) can be **held**: its
  countdown stops ("Held · +0:12") while the brew clock carries on, and
  the later steps move with it; **Resume** goes on with the time left, or
  **Next** ends the step now. The target finish window stays put, so a
  held brew can finish late.
  The real times (taps, logs, holds, first drop) are saved with the brew, shown in
  the journal and sent to the AI. The log asks for the shot weight, shot
  time and an optional **first drop** you can type in if you didn't tap.
- **Yield estimate:** water − retention × dose. Retention comes from your
  measured brews of this bean with this recipe (median), else the recipe's
  expected yield adjusted for the bean's roast, else the brewer's grounds
  retention (typed on the brewer, else the median of your measured brews with
  it, any bean or recipe), else a roast-level default. A pressed brewer (OXO,
  AeroPress) keeps about 1 g/g where a drip cone keeps 2+, so the brewer's
  figure matters. When the recipe's yield is the source but your brews with
  the brewer point well away from it, the brew page suggests updating the
  recipe.
  Fluid ounces assume brewed coffee weighs about 1 g per ml.
- **Finish & Save** is available throughout; the screen stays awake.
- **Log:** dose, water, measured yield, temperature, grind, time, rating and
  tasting notes; can also be logged without the timer.
- **Problems:** a checklist on the log form and journal edit of what went
  wrong while brewing (slow drawdown, channeling, a gushing shot, an untared
  scale…), the ones offered for the recipe's method or brewer. The list is
  editable in Bar setup → Problems (add, rename, reorder, choose where it's
  offered, archive or delete). The journal shows them, the AI reads them
  as the clearest clues, and Repeat brews never copies them.
- **Flavor wheel:** the coffee's flavors, picked on a wheel next to the
  rating (fruity → berry → blueberry, nine categories including off flavors
  like papery or rubber). Tap a segment to zoom in, tap the centre to pick
  it; outer flavors pick at once. Segments that open more have an arrow at
  their edge, and holding one picks it without zooming in. Picks show as
  chips; a search box and a plain list do the same without the wheel.
  Tasting notes stay alongside.
  The journal shows them as coloured chips, the AI reads them with the
  tasting, Repeat brews never copies them, and Settings → Fields can hide
  the wheel. Owners can replace the built-in wheel with their own JSON file
  (Settings → Lists → Flavor wheel; how to build one:
  `custom-flavor-wheel.md`); brews keep their picks' names when it
  changes.

## Journal & AI
- **Journal:** every brew, newest first, filterable by bean; entries can be
  edited or deleted.
- **Grinder retention (Insights):** the Grinders tab shows how much coffee each
  grinder keeps on average (beans in minus grounds out), with the number of
  brews and, in the table, the percentage of the beans. **Grind setting
  against retention** plots it for the three most used grinders, and Explore
  has it as a number. Only brews with both weights count. Hidden with Beans in
  / grounds out (Settings → Fields).
- **How your coffee tasted (Insights):** the Brews tab counts the brews with
  each quick taste, for the page's filters and Only mine. Without Easy mode it
  shows only when the period has some.
- **Who drank it (Insights):** a brew's volume and caffeine are split
  among who it was for, equally, or by the concentrate poured when a cold
  brew batch has logged servings (only logged servings count). Volume
  drunk and caffeine are your share; **Volume brewed** is the whole lot,
  and **Brewed for guests** the guests' share. The Brews tab's **Who drank
  it** chart lists each drinker's brews, volume and caffeine. Brews,
  ratings and the best brew stay with whoever logged it.
- **Recaps:** Insights → Recap shows a week or month at a glance: brews and
  days brewed, average rating, the best cups, caffeine and volume (your share),
  brewed for others (and who), coffee used, beans brewed, bought and finished, new recipes, and the most brewed recipe
  and brewer, each next to the period before. It's yours by default, or
  everyone's in the workspace, and steps back through earlier weeks and
  months. Under Settings → Recaps: weekly, monthly or both, the day weeks
  start (Insights' weekly charts follow it), and switches for the brew-page
  banner, the notification and the AI summary. The banner at the top of a
  new brew says when a weekly or monthly recap you brewed in is ready, and
  goes once you open it, dismiss it, or after the days you choose (3 by
  default). Turned off, a recap still shows when you ask for it. With AI, a
  recap can have a short AI summary (how it went, what changed, one thing
  to try): written when you ask, or automatically when the week or month
  ends, or never; it leaves out what Settings → AI hides.
- **AI analysis:** after a brew, ask for a suggestion; a background worker
  asks the LLM for grind and temperature changes with reasoning, plus one
  next step and how confident it is. For espresso it can also change the
  dose and the shot weight (the ratio). It analyzes that one brew on
  its own: the bean's roast level and age, the recipe, the grinder's details
  and, for espresso, the machine's capabilities and the shot timer's taps;
  earlier brews aren't sent. The brew says how it was served (straight, or
  the drink and its ingredient types), with the brew and drink tastings
  apart. The AI treats the brew's own notes (tasted on its own) as the
  clearest sign of extraction and drink notes as weaker evidence (milk and
  syrup soften sourness and bitterness).
- **Suggest parameters:** on the brew page, before brewing, pick which
  earlier brews the AI compares (this bag's, or this bean's across every
  bag of it whatever the roast date or batch, each with any recipe, this
  recipe or on this brewer; or this brewer's or this recipe's with any
  bean) and up to how
  many (1–20). Each goes with the analysis it got, so the AI sees whether
  that advice helped. It suggests the grind for the grinder chosen, the
  temperature and the ratio, with its reasoning, and fills them in. The
  batch size stays yours: espresso keeps its dose (the shot weight moves),
  and a filter batch keeps what you typed last, or the recipe's water, so
  the cup stays about the same size. **Also suggest** can ask for another
  recipe or brewer for this bean, or another bean in stock for this
  recipe; they show as **Or try**, and tapping one switches the brew page
  to it. Owners pick which are ticked by default under Settings → AI.
- **What was sent to the AI:** every analysis and suggestion keeps the
  instructions and brew details it was sent; "What was sent to the AI" on
  its card shows them. Backups and exports ask whether to include them.
  "Preview what's sent" shows the same before asking, without sending
  anything. Owners set the default under Settings → AI.
- **Your AI prompt:** under Settings → Your AI prompt, each person adds
  their own instructions (taste, kit quirks), and with Advanced rewrites any
  part of the built-in prompt, with Reset to default. It's yours in every
  workspace: your brews' analyses use it, whoever asks, and so does your
  Suggest parameters. "Add a note for the AI" adds a one-off note to one
  request.

## Public menu
- An optional public page per workspace listing beans, plus plain
  **brewers** (under their menu name) and **drinks** marked as shown, in
  sections by category order (name, description, brewer, the parent it's a
  variant of, ingredients; no recipe details).

## App
- Installable PWA, works on phones, offline-cached public menu.

## Planned
Features and ideas not built yet (Settings, editable styles, units, ingredient
stock, the public menu page and more) live in [`BACKLOG.md`](../BACKLOG.md).
