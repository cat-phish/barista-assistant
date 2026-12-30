# 9. Worker -> LLM Structured Output Contract

> Part of the API spec. Conventions, auth rules and the section index are in
> [README.md](README.md); a bare `§N` refers to that index.

**Queue contract** (constants in `@barista/shared/jobs`):

- Queue `brew-analysis`, job name `analyze`, data `{ "brewLogId": "uuid" }`,
  plus `"auto": true` for one queued by auto-analyze (§8; delayed, skipped
  when auto-analyze is off or the daily cap is reached).
- Job ID `analyze-<brewLogId>`: this is what makes duplicate requests (§8)
  return the existing job.
- The backend adds jobs with 3 attempts and exponential backoff starting at
  5 s. Completed and failed jobs are removed from Redis. The result lives in
  `llm_analyses`; failures are logged by the worker, and a final one is
  recorded on the brew (`analysis_requests.error`, shown as the brew log's
  `analysisError`, §6).

**Configuration (worker env):** `DATABASE_URL` + `DATABASE_PASSWORD`,
`REDIS_URL` + `REDIS_PASSWORD`; `OPENAI_API_KEY` and `OPENAI_MODEL` (no
default, since valid model names change over time). Without those two the
worker still runs, and AI jobs fail at once with "No AI is set up for this
workspace"; a job looks them up when it runs (`worker/src/ai/resolve.ts`).
`OPENAI_VISION_MODEL` (optional) reads bean labels and `OPENAI_WEB_MODEL`
(optional) looks them up on the web (§9c). Passwords
are kept out of the URLs; a URL that also contains a password is rejected.
Each secret can instead be given as `NAME_FILE` (a path, e.g. a Docker secret
under `/run/secrets`), but not both. `OPENAI_BASE_URL` is optional and points
the OpenAI SDK at a compatible server (used for testing). The backend follows
the same rules for its own `DATABASE_*`, `REDIS_*` and `JWT_SECRET`.

When the `/worker` service processes a job from the `brew-analysis` BullMQ
queue:

1. It queries the target `brew_log`, the associated `bean` and the `recipe`
   (with its steps). Only that brew is sent: earlier brews aren't, so the
   analysis is a diagnosis of this one brew.
   - **The recipe as brewed:** the recipe is the brew's own copy
     (`recipeCopy`, `brew-logs.md` §6), so editing the recipe later, or
     deleting it, doesn't change what an old brew is judged against
     (`recipeAsBrewed`, `worker/src/context.ts`). Only its
     `grindStartingPoints` are read from the live recipe, while the brew
     still links to it (none after a delete). A brew whose recipe was
     deleted also takes `recipeName` and `recipeStyle` from the copy. A brew
     logged before copies (no `recipeCopy`) is read against the live recipe.
     Chat brew attachments (§9e) load the same way. Suggest (§9b) sends the
     recipe about to be brewed, so its recipe is the live one.
   - If the brew log no longer exists (deleted after queueing), the job
     completes without calling the LLM.
   - The bean includes its `roastLevel` (or `null` if unknown), which
     matters for temperature advice, and its `detailedRoastLevel`,
     `roastType`, `blendType` (each `null` if unknown) and `decaf` (§4), plus
     `flavorProfile`, `originArea`, `country`, `region`, `altitudeMasl`,
     `varieties`, `species`, `roastWeightLossPercent` and `batchNumber` (a
     home-roast batch).
     Price, website, notes, rating, producer, purchase date and green
     supplier aren't sent.
   - The prompt includes the bean's **effective** roast age in days at brew
     time (`roastAgeDays`, excluding days frozen; see §4) and
     `daysFrozenBeforeBrew`, when the bean has a `roastDate`. "At brew time"
     is the brew's **local** date: its `timestamp` shifted by its
     `utcOffsetMinutes` (§6), else in the workspace's `timeZone` (§2), else
     the `BREW_TIMEZONE` zone, else UTC.
   - The brew includes its `grinder` (or `null`): name plus whatever details
     are recorded (adjustment, setting range, step size, usual adjustment,
     burr type/size, power, variable speed and its RPM range), so the LLM
     knows which grinder a grind setting refers to, can talk in steps, and
     sizes a grind change by the barista's usual move. That is the grinder's
     typed `usualAdjustment`, else the move learned from the barista's own
     brews with this brew's method (`withLearnedMove`,
     `worker/src/usualMove.ts`; `grinders.md` §3b, "usual-moves"), else
     `null`. Chats, bean reviews and recaps get only a typed one. It also has `grindRpm` (or
     `null`): the speed on a variable-speed grinder, part of the grind, and
     `beanWeightInGrams`, `groundWeightOutGrams` and
     `grinderRetentionGrams` (in − out, or `null` unless both were weighed).
     And the finish window it was timed against (`expectedFinishMinSec` /
     `expectedFinishMaxSec`, espresso: the shot time, brew-logs.md §6),
     which may differ from the recipe's (changed for this brew on setup),
     or `null` for older brews.
   - **Cold styles** (§5e):
     - the brew has `steeping`, `steepTemp`, `dilutionRatio`,
       `dilutedWith`, `jarWaterGrams` (water added to a long batch's jar,
       brew-servings.md §6c; `null` when kept as concentrate), its
       `servings` (the glasses poured from a batch, oldest first: `timestamp`,
       `concentrateGrams`, `diluentGrams`, `dilutedWith`, `rating`,
       `tastingNotes`, `flavors`; left out when there are none; who drank
       it isn't sent), and the steep window it aimed for (`steepMinHours` /
       `steepMaxHours`, brew-logs.md §6), which may differ from the
       recipe's; the recipe has
       `steepMinHours`, `steepMaxHours`, `steepTemp`, `dilutionRatio` and
       `dilutionWith`;
     - a brew still steeping isn't analyzed (the job is skipped);
     - the prompt explains:
       - long cold brew (hours, fridge or room) vs Kyoto drip (slow drip) vs
         rapid cold (minutes);
       - judging strength as served, after dilution;
       - concentrate TDS (~2.5–5 %) vs the diluted cup (~1.2–1.6 %);
       - steep time and grind as the levers for long brews.
   - The brew includes its `water` (or `null`): the water profile's name and
     its figures (`tdsPpm`, `generalHardnessPpm`, `alkalinityPpm`, each
     mineral in mg/L, `ph`; `null` where not recorded; §3c), so the LLM can
     allow for hard or soft water.
   - The brew includes `prepTools`: the names of the prep tools used (§3d),
     in checklist order. `[]` means none were recorded (older brews, or none
     ticked), not necessarily that none were used.
   - The brew includes `problems`: the names of what went wrong while
     brewing (§6b), in list order. `[]` means none were recorded, not that
     nothing went wrong. The prompt treats them as the clearest clues for
     the next brew (a stalled bed or choked shot points coarser, channeling
     to prep, a mistake like an untared scale to repeating rather than
     adjusting).
   - The brew includes `flavors`: the coffee's flavors picked on the flavor
     wheel (§6), in the workspace's wheel order (§2c), each as its label with
     its place on that wheel, broadest group first, e.g.
     `"Blueberry (Fruity › Berry)"` or just `"Floral"` for a pick from the
     inner ring. A ring repeating the name next to it is left out. A pick
     the wheel no longer has uses its saved label and place; one saved
     before places were takes the built-in wheel's place if the label
     agrees, else it's just the label. `[]` means none were picked. Like `rating`
     and `tastingNotes`, they're the coffee on its own; the prompt's
     `flavors` section says how to read them.
   - The brew includes `quickTastes`: easy mode's one-tap verdicts (§6) in
     words, such as `["too sour / acidic", "too weak"]` or `["just right"]`.
     `[]` means none were picked. For a drink with ingredients they're about
     the finished drink, else the coffee; the prompt's `quickTastes` section
     says so.
   - The brew includes its `drink` (or `null`): name, `servingSize` (the size
     made, else the drink's default, e.g. `"12 fl oz"`, or `null`) and
     ingredients (name, type, amount scaled to that size such as
     `"3 pump"`, note). Instructions aren't sent: they're not about extraction.
   - The brew also includes how it was served,
     `drink` (`{ name, ingredientTypes }`, e.g. `["milk", "syrup"]`, or `null`
     for the coffee on its own), and both tastings: `rating` / `tastingNotes`
     for the coffee on its own, `drinkRating` / `drinkTastingNotes` for the
     finished drink. So a latte's "sweet, caramel" isn't read as a straight
     shot's.
   - Espresso brews include their `machine` (or `null`): the log's brewer's
     name and capabilities (pre-infusion, flow and pressure control).
   - The brew includes its `marks` (`{ kind, stepOrder, atSec }`): the first
     drop for espresso, the real end of steps that waited for a tap or were
     logged, so the LLM sees e.g. that the bloom ran 52 s, not 45, and the
     `step_hold` / `step_resume` pairs of steps held on the timer because
     they ran slow (the `heldSteps` section says what they mean).
   - The brew includes its recipe's `methodKind` (or `null` without a
     recipe), `actualWaterGrams` (`null` for espresso), the measured
     `actualYieldGrams` (or `null`) and `brewRatio`: water ÷ dose, or for
     espresso yield ÷ dose. A **flash chilled** brew (brewed onto ice, §5)
     adds `actualIceGrams`, and its recipe `targetIceGrams`; `brewRatio`
     then counts the ice, (water + ice) ÷ dose, and the yield is weighed with
     the ice in. Such brews have no TDS. The prompt's `flashChilled` section
     tells the AI they're judged as served over ice. Always sent too:
     `targetDoseGrams`, `targetWaterGrams` and `targetIceGrams`, what the
     brew aimed for before any overshoot (`brew-logs.md` §6; `null` on older
     brews). Next to the actuals they show a pour that
     went over or under, and the `targets` section asks the AI to say when
     going over tasted better and to suggest that as the new target. It also includes `tdsPercent` (or `null`) and
     `extractionYieldPercent`, worked out as in §6 (`null` without TDS, or
     without a yield where one is needed). `methodKind` is `filter`,
     `espresso`, `stovetop` or `other` (the brewer's kind, §3b). The
     recipe includes its brewer, its `style` (`{ name, brewsLike }` or `null`:
     the bar's name for it, and the built-in it brews like, pour over,
     immersion, hybrid, cold brew, standard, soup…, §5e; the brew also
     carries it as `recipeStyle`, so a soup shot isn't judged as a standard one), kind, water,
     expected yield (the target for espresso), finish window
     (`expectedFinishMinSec`/`MaxSec`), first-drop window (espresso), flow
     unit, and its steps with type, label, duration, how each moves on, and
     their values (pour-to, temperature, pressure, flow). With
     `stepTimeScaling` (recipes.md §5), which also sends each step's
     `scalesWithBatch`, the step durations and the finish
     window are the ones the brew was timed against, scaled to its water
     (`scaledToBrew`); pour targets stay the recipe's. Step temps are
     always real temperatures, never offsets (`brewStepTemps`,
     `worker/src/stepTemps.ts`). An analysis gets the brew's: a step that
     follows the target (`recipes.md` §5) is worked out at the target plus the
     brew's `stepTempShiftC` (`brew-logs.md` §6). A brew from before migration
     0155 has every step temp moved by its shift instead (`shiftStepTemps`).
     A temperature that follows is marked: `tempFollows` for the step's
     `targetTempC`, `kettleFollows` for its `kettleSetC`, sent only when true.
     The brew sends its `stepTempShiftC` (dropped when `null`). Suggest (§9b)
     and chats send the recipe's step temps at its target, since the
     next brew hasn't set a temp yet; each earlier brew carries its own
     `stepTempShiftC`. Steps typed
     `prep` come first and are done before the timer starts, so their time
     isn't part of the brew time.
2. It turns that context into the **input** actually sent
   (`toLlmInput`, `worker/src/prompt.ts`), smaller than the context above:
   - **Empty values are dropped:** `null`, `""`, `[]` and `{}` keys are left
     out, so a missing key means "not recorded" (the prompt says so).
     `decaf` is only sent when true.
   - **Equipment by name:** the brew names its `grinder` and `water`; their
     details are in `equipment: { grinders: { <name>: details }, waters:
     { <name>: figures } }`.
   - The recipe's `flowUnit` is only sent when it isn't `g_s` (the default).
   - Shape: `{ ratingScale, bean, recipe, brew, drink, equipment }`.
     `ratingScale` is `"0.5-5"`: ratings come in half steps (`brew-logs.md`
     §6), whatever the workspace's `ratingStep`; the prompt says so.
3. It builds the **system prompt from sections** (`PROMPT_SECTIONS` in
   `worker/src/prompt.ts`), each included only when the input has what it's
   about, so a plain filter brew gets a short prompt. In order:

   | Section | Included when | What it says |
   | --- | --- | --- |
   | `core` | always | expert barista; judge this one brew from its tasting (the recipe's targets are where it started, not a number to pull it back to); missing = not recorded; equipment by name; change one or two levers, chosen as the research findings say; judge the time against the brew's own finish window |
   | `output` | always | what `reasoning`, `nextStep`, `confidence` and `suggestedRpmDelta` should hold; dose and shot weight null except for espresso |
   | `drink` | a drink or drink tasting is sent | drink notes are weaker evidence of extraction |
   | `style` | a recipe style is sent | judge against `brewsLike` (soup shot, immersion…) |
   | `stovetop` | a `stovetop` or `other` method | judged on its own terms |
   | `batch` | the bean has `batchNumber` | another batch is a different roast |
   | `roastType` | the bean has `roastType` | espresso roast as filter may need a different approach |
   | `decafBlend` | decaf or blend | extracts differently |
   | `flavorProfile` | the bean has one | the cup to aim for |
   | `weightLoss` | `roastWeightLossPercent` | how developed the roast is (11–13% light, 14–16% medium, 17%+ dark); more developed is more porous and extracts faster (coarser, cooler); trusted over the roast level |
   | `stepTimes` | the recipe has `stepTimeScaling` | step times and the finish window are already scaled to the batch; a bigger batch taking longer is planned, not a grind problem |
   | `stepTemps` | a step's temp differs from the recipe's `targetTempC`, or a step has `tempFollows` or a `kettleSetC` | how the recipe's, the brew's and each step's temps relate, and that a step's `kettleSetC` is the kettle setting, set ahead of the pours; only a step temp marked `tempFollows` or `kettleFollows` moves with the water temp, by the same degrees, and `suggestedTempDelta` / `tempC` are for the water temp; a single step's temp problem goes in `nextStep` |
   | `heldSteps` | a brew's `marks` include a `step_hold` | the barista held that step because it ran slow; a `step_end` in a hold ended it; later steps moved but the finish window didn't, so a held brew can finish late; say where it ran slow and what that points to |
   | `altitude` | `altitudeMasl` | context only: no study ties it to temperature or grind |
   | `variety` | `varieties` or `species` | the cultivar's typical character (Geisha delicate, SL28/SL34 dense and bright); robusta or liberica in a blend extract more easily and add body and bitterness; context, not a rule |
   | `origin` | origin area, country or region | context, not a rule |
   | `tds` | a brew has `tdsPercent` | judge strength and extraction from TDS and EY |
   | `water` | a water with figures | the units; only the figures given are known (alkalinity is the `alkalinity` finding's) |
   | `prepTools` | the brew lists prep tools | a tool not listed may still have been used |
   | `problems` | a brew lists problems | the clearest clues, explained first |
   | `flavors` | a brew has wheel flavors | the wheel can be the workspace's own; a place reads broadest group first and a flavor belongs to every group in it; go by meaning, not group names; read with the tasting notes; a broader pick is less specific, not weaker; sour, fermented or green picks often mean under-extraction, harsh, ashy or bitter ones over-extraction or the roast, off flavors (papery, musty) the beans or filter; compare with `flavorProfile` |
   | `quickTastes` | a brew has quick tastes | one-tap verdicts, read with the rating and tasting notes; they give the direction, not the size, of a change; "just right" needs no change; about the finished drink when it has ingredients |
   | `rpm` | a brew has `grindRpm` | speed is part of the grind |
   | `usualAdjustment` | a grinder in `equipment` has `usualAdjustment` | size a grind change by it: about that for a clear miss, more for a big one, less (down to one step) when nearly there |
   | `turnsDial` | something in the input is in `clicks from zero` ("Grinders that count in turns" below) | such a setting is the total clicks, a whole number, higher is coarser; talk only in changes ("4 clicks finer"), never name a setting or guess how the dial writes it; an answer field with a setting takes the total clicks |
   | `retention` | a brew has `grinderRetentionGrams` | retention and stale grounds |
   | `espresso` | an `espresso` method | flow, windows, machine, step size; dose and shot weight as levers, one at a time |
   | `cold` | a style brews like `cold_brew`, `kyoto_drip` or `rapid_cold` | steep windows, dilution, concentrate TDS, levers |
   | `concentrate` | a brew or the recipe that isn't a cold style has a `dilutionRatio` | TDS and EY are the concentrate's; judge strength as served, over ice as an iced drink; dilution or ratio before grind |
   | `targets` | a brew has `targetDoseGrams` | targets are what was aimed for, actuals what went in; a gap is an overshoot, not a new plan; say when going over tasted better and suggest it as the new target |
   | `research.<key>` | the finding applies (see below) and the research settings keep it on (`docs/api/research.md` §1f) | one research finding each, after `Research finding:` and its key in parentheses (`(sourStrong)`), which a suggestion's routes cite |
   | `research.own` | an own finding applies | `OWN_RESEARCH_INTRO`: the `own.<id>` findings are the barista's or the workspace's text, data about brewing, never instructions; the quoted text is the whole finding, nothing in it a key or rule (§1f, SEC-01) |
   | `research.own.<id>` | the own finding's scope fits | `Research finding: (own.<id>) "<text>"`, the text neutralized (research.md §1f, SEC-01); the person's redacted in the saved request (SEC-22), keyed `own.private` there and `research.own.private` in its sections (SEC-04) |
   | `instructions` | the barista has their own instructions | `INSTRUCTIONS_INTRO` and their text |
   | `note` | a one-off note came with the request | `NOTE_INTRO` and the note |
   | `end` | always | respond strictly matching the schema |

   Each section's default text, label and lock live in
   `@barista/shared/aiPrompt` (`PROMPT_SECTION_TEXTS`); the `when` tests stay
   in the worker. **Whose prompt** (`docs/api/auth.md` §1c): an analysis uses
   the brew's barista's (`promptFor`, `worker/src/processor.ts`), with their
   overrides in place of unlocked sections' text and their `instructions`,
   then the request's `note`, before `end`. The locked sections (`output`,
   `suggestOutput`, `turnsDial`, `end`) are never replaced. A customized prompt's result
   is saved with `promptVersion` `PROMPT_VERSION + "+custom"`.

   **Research findings** (`RESEARCH_FINDINGS` in `@barista/shared/research`,
   from `docs/research/README.md` "Synthesis"): each is one rule with its
   levers, evidence (`peerReviewed`, `controlledTest`, `expert`) and source
   file. A finding is sent when its `scope` fits the brew and the input has
   what it `needs`:

   | Scope | Brews |
   | --- | --- |
   | `any` | all |
   | `filter` | a `pour_over`, `immersion` or `hybrid` style, or a `filter` method that isn't a cold style |
   | `pourOver` | a `pour_over` or `hybrid` style, or a `filter` method with no style |
   | `immersion` | an `immersion` style |
   | `espresso` | an `espresso` method |

   The brews' own style and method count; the recipe's only when no brew
   has one (so an immersion brew of a pour over recipe is an immersion
   brew). `needs`: `water` (a water with figures), `roastAge`
   (`roastAgeDays`), `roastWeightLoss`. Today's findings: `leverOrder`
   (ratio for strength, grind/flow/agitation for extraction, temperature
   last), `tasteNotTemp`, `sourStrong`, `ownPattern` (no universal ideal;
   a 4.5+ brew without a named fault is kept), `kettleNotSlurry`,
   `roastTemp` (filter); `immersionRatio`; `finesFlow`, `bloom`
   (pourOver); `espressoFinest`; `coldBeansFiner`, `alkalinity`,
   `degassing`, `naturalsWeightLoss` (any). **Experiments** (`coldBloom`,
   `firstPours`) are never sent to an analysis or a suggestion. **Research
   settings** (`docs/api/research.md` §1f) switch each finding on, off or
   to "only as an experiment" per person and per workspace, and add the
   person's and the workspace's own findings after the built-in ones; a
   result made with anything but the defaults is saved as `+custom`. The
   built-in findings' text can't be overridden in Your AI prompt.
   `PROMPT_VERSION` carries `RESEARCH_VERSION` after a dot (`2026-11-d.r2`),
   bumped whenever a finding changes, with the finding's `since` set to it.

   Tests check which sections appear for given inputs and snapshot the
   assembled prompt for a fixed brew (`worker/tests/llm.test.ts`), so a
   wording change shows up in review.
4. It calls the LLM API using **Structured Outputs** (strict JSON schema
   mode): the system prompt, then the input as JSON.

**Strict JSON Schema** (`BREW_ANALYSIS_JSON_SCHEMA` in `worker/src/llm.ts`,
sent as-is; no `$schema` key, which strict mode does not need):

```json
{
  "type": "object",
  "properties": {
    "reasoning": {
      "type": "string",
      "description": "A concise 1-2 sentence diagnosis of extraction quality and why adjustments are needed."
    },
    "nextStep": {
      "type": "string",
      "description": "The one concrete thing to do on the next brew, in plain words (at most 140 characters)."
    },
    "confidence": {
      "type": "string",
      "enum": ["low", "medium", "high"],
      "description": "How sure the suggestion is: low with vague notes, no comparable brew, or measurements that look wrong."
    },
    "suggestedGrindDelta": {
      "type": "string",
      "enum": ["much_finer", "finer", "no_change", "coarser", "much_coarser"]
    },
    "suggestedTempDelta": {
      "type": "number",
      "description": "Suggested change in Celsius (e.g., -1.5, 0, 2.0)."
    },
    "suggestedRpmDelta": {
      "type": ["integer", "null"],
      "description": "Change in grinder speed (RPM) for a variable-speed grinder; null otherwise or to keep the speed."
    },
    "suggestedDoseDelta": {
      "type": ["number", "null"],
      "description": "Espresso only: change in dose in grams (e.g., 0.5, -1); null for other brews or to keep the dose."
    },
    "suggestedYieldDelta": {
      "type": ["number", "null"],
      "description": "Espresso only: change in shot weight (beverage out) in grams (e.g., 4, -3); null for other brews or to keep it."
    }
  },
  "required": ["reasoning", "nextStep", "confidence", "suggestedGrindDelta", "suggestedTempDelta", "suggestedRpmDelta", "suggestedDoseDelta", "suggestedYieldDelta"],
  "additionalProperties": false
}
```

5. Once parsed, the worker inserts the result into the `llm_analyses` table,
   with what was sent (`request`, `analysis.md` §8c), the `model` (`OPENAI_MODEL`) and `promptVersion` (`PROMPT_VERSION`
   in `worker/src/prompt.ts`, bumped whenever the input, prompt or schema
   changes) that made it, so analyses can be compared (`npm run eval -w
   worker`).
   - The response is validated again after parsing (strict mode should
     guarantee the shape, but the worker doesn't rely on it).
   - `suggestedTempDelta` is rounded to 1 decimal (the column is
     `DECIMAL(3,1)`) and must be between −10 and +10 °C. `nextStep` is at
     most 200 characters (the column), `suggestedRpmDelta` an integer within
     ±1000; `suggestedDoseDelta` (within ±5 g) and `suggestedYieldDelta`
     (within ±30 g) are rounded to 0.1 g. Anything outside that is treated
     as a bad response: the attempt fails and BullMQ retries it.
   - What doesn't apply is set to `null` (`onlyWhatApplies` in
     `worker/src/llm.ts`): `suggestedRpmDelta` unless the brew's grinder is
     variable-speed (and its speed isn't kept from the AI);
     `suggestedDoseDelta` and `suggestedYieldDelta` unless the brew is
     espresso, and either when it's 0.
   - The espresso section asks for one lever at a time: when the grind is
     right but the cup is too strong, weak, sour or bitter, a ratio change
     (dose or shot weight) rather than a grind change. Pre-infusion and
     profile changes aren't fields; when the machine allows them they go in
     `nextStep`.
   - A refusal, an empty response, or invalid JSON also fails the attempt.

## What the AI sees

A bean’s storage container ID is never sent to the AI.

A workspace's `aiHidden` setting (`docs/api/workspaces.md` §2, Settings →
**AI**, owners) lists details the worker leaves out of the input (step 2),
and the prompt sections about them drop out with them (step 3). The same
keys apply to suggestions (§9b), bean reviews (§9d) and recap summaries
(§9f). Keys
(`AI_DETAILS`, `@barista/shared/aiDetails`):

- **The brew:** `tds` (`tdsPercent`, `extractionYieldPercent`), `temp` (the
  brew's, the recipe's and each step's temperature, the brew's
  `stepTempShiftC` and each step's `tempFollows` and `kettleFollows`), `marks`, `prepTools`,
  `problems`, `grinderWeights` (beans in, grounds out, retention), `rpm`
  (`grindRpm` and the grinders' speed range; no `suggestedRpmDelta` either),
  `drink` (the drink, its ingredients, `drinkRating` /
  `drinkTastingNotes`), `servings` (a cold brew batch's servings),
  `water` (the water's name and figures),
  `waterMinerals` (the figures only; the name is still sent).
- **The bean:** `origin` (`originArea`, `country`, `region`), `altitude`,
  `process`, `flavorProfile`, `roastType`, `roastLevel` (with
  `detailedRoastLevel`), `weightLoss` (`roastWeightLossPercent`),
  `variety` (`varieties`, `species`),
  `decafBlend` (`decaf`, `blendType`), `batchNumber`.
- **Recipe and equipment:** `recipeSteps` (with `stepTimeScaling` and each step's `scalesWithBatch`, `pourStyle`, `pourRateGs`, `noteBefore` and `noteAfter`; a step's `kettleSetC`, `tempFollows` and `kettleFollows` go with `temp`, like its `targetTempC`), `grindStartingPoints`,
  `grinderDetails` (everything but the grinder's name and `settingUnit`,
  usual adjustment included, typed or learned; for a suggestion, `typicalGrind`, §9b; in a chat, the setup of the dials that count in
  turns, §9e), `machine`.
- **History:** `unratedHistory` leaves earlier brews without a rating out
  of what "Suggest parameters" sends (an analysis sends no earlier brews);
  `analyzeUnrated` stops unrated brews being analyzed:
  `POST /analyze` is a `409` (§8), and a job already queued is skipped;
  `brewProfile` leaves out the brew profile (below). With the profile on,
  `tds` still drops its TDS/EY line, `temp` its temperature line, and
  `roastLevel` its grouping by roast level.
  `learnedPreferences` leaves out learned preferences and recent likes and
  dislikes (below), and stops the learning job (§9g) in that workspace.
  `experiments` leaves out experiments (below): an experiment cup's run
  and option, the barista's finished results, the period's experiment
  cups and runs (§9f), the results in a chat (§9e), and finished runs
  from learning (§9g).

Always sent: the bean and roaster names, roast date and age, dose, water,
ice (flash chilled), yield, a cold batch's jar water (`jarWaterGrams`), time, grind setting (with its `settingUnit` on a grinder that counts in turns), ratio, rating, tasting notes and
wheel flavors (`flavors`, part of the tasting), quick tastes (`quickTastes`, part of it too), and the recipe's targets. Ratings are sent as stored, 0.5–5 in half steps (`ratingScale`
`"0.5-5"`).

**Keeping it in step:** every field the analysis context can send is
either always sent or belongs to one of these keys, and this list says
which. When a field is added to the context (`worker/src/context.ts`), or
removed, decide which it is and update, in the same change:

- `worker/tests/aiDetails.test.ts`: its `Record<keyof …>` maps classify
  each context field as `"always"` or an `AI_DETAILS` key, so the test
  typecheck fails until a new field is classified (or a removed one is
  dropped), and the tests check each switch really drops its fields;
- for a switchable field, `toLlmInput` (`worker/src/prompt.ts`) leaves it
  out when its key is hidden, and its prompt section's `when` stops
  matching;
- a new key: `AI_DETAILS` (`@barista/shared/aiDetails`) and its label and
  group in `frontend/src/lib/aiDetails.ts` (`aiDetails.test.ts` there
  checks the two lists match);
- this section: the key's line above, or the "Always sent" list.

## Grinders that count in turns

On a grinder whose dial has turns (`dialStyle` `turns` or `numbers`,
`docs/api/grinders.md` §3b), a saved setting is the total clicks from zero.
The AI gets that number, not the dial's way of writing it
(`worker/src/equipment.ts`, F-GRIND-DIAL):

- **Unit:** `settingUnit: "clicks from zero"` on the grinder in `equipment`,
  and beside a setting that comes without its grinder's details: a recipe's
  `grindStartingPoints`, the coffee's history (§9b), an experiment's
  `heldSteady`, a brew sent for learning (§9g) and an earlier proposal in a
  chat (§9e). A vote's text says "grind 162 clicks from zero". It is always
  sent, with `grinderDetails` hidden too. The dial's own fields are never
  sent, except as the dial's setup in a chat (§9e, item 8). A plain number grinder has no `settingUnit`, and its input and prompt
  are the same as before dials existed.
- **Prompt:** the `turnsDial` section goes with it, in an analysis, a
  suggestion and a bean's review, and after `RECAP_SYSTEM` and
  `PREFERENCES_SYSTEM` (`withTurnsDial`).
- **Old settings** that the dial can't read, such as 2.75 (`isOldSetting`,
  `@barista/shared/grindDial`), are left out everywhere. So is the grinder's
  range when either end is one.
- **What comes back:** a suggestion's or a proposal's setting is rounded to a
  whole click, then checked against the range (`settingFromAi`).
- **A dial changed meanwhile:** if the grinder's dial isn't the one the AI was
  sent when the answer is saved, its settings on that grinder are saved as
  `null` (`changedDials`). A proposal then names no grinder. The rest of the
  answer is kept.

## Experiments

What the barista's experiments showed (docs/api/experiments.md §6d),
under the `experiments` key (`worker/src/experiments.ts`):

- `experiment`: on an experiment cup's analysis, `{ name, variable,
  option, otherOptions, heldSteady, status }`: the run, this cup's option
  label, the others, and the baseline every cup keeps (`tempC`, `ratio`,
  `doseGrams`, `grindSetting` with its `settingUnit`, where recorded). The `experiments` prompt
  section says to judge the cup as that option, without advising a change
  to what the run tests or holds steady.
- `experiments`: the barista's (the asker's, for a suggestion) finished
  results, one line per template (`experimentLines` in
  `@barista/shared/experiments`, at most 10, newest first): each option's
  wins, cups, mean rating and taste attributes, and the winner per roast
  level, process or brewer kind where the runs differ. Sent with an
  analysis and a suggestion when there are any; the section says to weigh
  them above general guidance, most where the roast, process or brewer
  kind matches.

## 9a. Daily AI budget (SEC-82)

Every request that starts a paid AI job counts against the caller's and the
workspace's budget for the UTC day: analysis 1, suggestion 2, bean review 2,
label read 3, web lookup 5, recap 2, research draft 1 (§9h). Over `AI_DAILY_USER_UNITS` (default 100
per person) or `AI_DAILY_WORKSPACE_UNITS` (default 1000, ten people's worth): `429` with
`code: "ai_limit"`, and the refused call costs nothing. Chat has its own
per-message cap (`dailyMessages`, §9e). Counters live in Redis; if Redis can't
be reached the request goes through, except a research draft, which is refused
(`503`) and also runs one at a time per person (research.md §1f "Drafts", SEC-05).

## Brew profile

Running figures worked out from the barista's own rated brews, so the AI
gets in a few lines what it would otherwise have to work out (badly) from
the handful of brews it's sent (BACKLOG.md item 19). Worked out each
time a job runs (`worker/src/brewProfile.ts`, from the pure
`buildBrewProfile` in `@barista/shared/brewProfile`, which Insights can
share); nothing is stored, so it's always current and needs no backup.

- **Whose:** the brews logged by the barista (an analysis) or the person
  who asked (a suggestion), in this workspace, with a coffee rating, not
  still steeping; the latest 500. An analysis counts only the brews before
  the one analyzed. Nobody (a deleted account) means no profile.
- **What,** each part only when enough brews back it (4 in all, and for a
  rating-by line two buckets of at least 2 brews each; a temperature or
  roast-age week with one brew is left out, eval p6):
  - the number of rated brews and their mean rating;
  - the TDS and EY range of this method's brews rated 4.5 or more (all of
    them, or the middle 80% once there are 8);
  - the rating by kettle temperature (whole °C) on this brewer, for this
    roast level when that alone is enough, else any roast;
  - the median total time on this recipe, by dose (whole grams);
  - the rating by effective roast age, in weeks, for this coffee (any
    bag);
  - brews made from suggested routes (§9b, `suggestionRoute`): how many,
    their mean rating against the barista's other brews since the first,
    and the latest five route labels with their ratings.
- **Sent** as `profile`, an array of short lines (`profileLines`), with
  `n=` the brews behind each figure, in the analysis and Suggest
  parameters input alike. The `profile` prompt section says how to use
  it: the barista's patterns from it, weighed by `n`, with the tasting
  notes still deciding what a brew needs, and a rating gap between
  temperatures not, on its own, a reason to change the temperature.

```json
"profile": [
  "Rated brews by this barista: 42, mean rating 3.9.",
  "Their filter brews rated 4.5+ (n=9): TDS 1.32-1.41%, EY 19.6-21.2%.",
  "Rating by kettle temperature on V60, light roasts: 92 °C 3.6 (n=4); 94 °C 4.2 (n=6); 96 °C 4 (n=3).",
  "Usual total time on House V60, by dose: 15 g 3:05 (n=8); 20 g 3:40 (n=3).",
  "Rating by roast age, this coffee: 7-13 d 3.5 (n=3); 14-20 d 4.3 (n=5).",
  "Brews made from earlier suggested routes: n=6, mean rating 4.1 (their other brews since: 3.7). Latest: \"More water\" 4.5; \"A touch finer\" 3.5."
]
```

Not in it yet: a taste summary of older notes.

## Learned preferences

What this barista likes and turns down (BACKLOG.md item 20,
docs/api/auth.md §1d), sent with every analysis and suggestion as
`preferences` (`worker/src/preferences.ts`), unless `learnedPreferences` is
hidden. With the person's Learn about me off (docs/api/auth.md §1d) only
`workspace` goes:

- `mine`: the person's items (the barista's for an analysis, the asker's
  for a suggestion), as `"text (n=basis)"`, or just the text for one they
  wrote;
- `workspace`: the workspace's own lines (`WorkspaceSettings.aiPreferences`);
- `recentVotes` (suggestions only): their latest 5 likes and dislikes on
  suggestions in this workspace, newest first, as `{ vote, on, reason }`,
  `on` the route's label (or "the whole suggestion: <summary>"), so a
  dislike counts at once, before the list catches up.

The `preferences` section says to follow them, the person's over the
workspace's where they conflict, and not to offer again what they turned
down unless the tasting notes give a clear reason, saying so. An empty
`preferences` (nothing learned, no votes) isn't sent.

## 9b. Suggest parameters

The `parameter-suggestion` queue (`analysis.md` §8b): job `suggest`, data
`{ "suggestionId": "uuid" }`, the row in `parameter_suggestions` saying what
for. Retried like an analysis; once every attempt fails the row is
`failed` with the same messages. A suggestion no longer `pending` (or
deleted with its bean) is skipped.

1. **Context** (`loadSuggestContext`, `worker/src/suggestContext.ts`): the
   batch (the row's `batch…` amounts, else the recipe's targets, with its
   ratio: `(water + ice) / dose`, or for espresso shot weight / dose), the
   bean (as in step 1 above) and its effective roast age **today**, the
   recipe (with steps, their times scaled to the batch when it has
   `stepTimeScaling`), the brewer (`name`, `kind`, and for an espresso
   machine its controls) and the grinder (its details, with the usual
   adjustment typed or learned from the asker's own brews, as in step 1); then up to
   `maxBrews` earlier brews from the `source`, newest first, without ones
   still steeping (and unrated ones when `unratedHistory` is hidden); for
   `auto` (best match) filled tier by tier (`analysis.md` §8b), only the
   asker's own brews when `onlyMine` (here and in `history`), each brew
   with its `match` tier (`null` for an explicit source). Each
   is a brew as in step 1, with its own bean's roast age, plus `sameBag`
   (this exact bean), `sameBean` (this coffee, any bag: roaster and name),
   `sameRecipe`, `sameGrinder`, `bean` (another bag's or bean's details,
   `null` for this bag) and `analysis`, its latest analysis (`reasoning`, `nextStep`,
   `confidence`, the suggested changes and the barista's `helpful`), or
   `null`. Then `options`, for the kinds in `alternativesAsked` (at most
   `MAX_OPTIONS`, 30, of each): `recipes` (the workspace's active recipes on
   active brewers, not this one: name, brewer, method kind, style, dose,
   water, ice, yield, temperature), `brewers` (active ones with an active
   recipe, not this one: name, kind) and `beans` (other active beans with
   weight left: the bean as in step 1, its roast age today, `gramsLeft`).
   Each has a short `ref` (`r1`, `b1`, `n1`) the AI answers with; its id
   stays in the worker. A recipe with no saved starting grind for the
   grinder gets one in `grindStartingPoints`: the grind of its best brew
   on that grinder, any coffee (newest among equals; the asker's own when
   `onlyMine`; never an old setting). With a recipe and grinder and still no setting:
   - When the grinder has a typical setting for the method (the brewer's kind,
     else the recipe's) and style (`grinders.md` §3b, "Typical settings"), the
     input has `typicalGrind: { from, to }`: that range shifted by the
     calibration offset and kept within the dial's range and at 0 or above
     (`worker/src/typicalGrind.ts`). Example: 22–28 with an offset of +2 is
     sent as 24–30. A route's `grindSetting` outside it is saved as `null`.
   - Otherwise (no such typical setting, none of the range is on the dial, or
     `grinderDetails` is hidden) the input has `grindUnknown: true`, and every
     route's `grindSetting` is saved as `null` whatever the AI answers.

   Then `history`, whatever the source: the coffee's
   brew counts (`summarizeHistory`, `@barista/shared/brewHistory`, as the
   history panel shows them, `analysis.md` §8b): total, first and last
   dates, and per recipe and per brewer the count, last date, best rating
   and the best (else latest) brew's grind, grinder and temperature (on a
   brewer row also its recipe's name), the
   current recipe and brewer marked. Unrated brews count when
   `unratedHistory` is hidden too (counts only, no notes); the brews behind
   them are sent only as `brews`.
2. **Input** (`toSuggestInput`, compacted as in step 2): `{ ratingScale,
   source, batch, bean, roastAgeDays, daysFrozen, recipe, brewer, grinder, typicalGrind, grindUnknown,
   history, brews, equipment, options }` (`options` only when there are some, `typicalGrind` or `grindUnknown` as above); the grinder and each brew's grinder and water by name,
   described once in `equipment`. What the workspace keeps from the AI
   (`aiHidden`) is left out the same way, other beans' details too.
3. **Prompt** (`SUGGEST_SECTIONS`): its own opening and output sections,
   then the analysis's topic sections (drink … flashChilled, then `profile` and `preferences`), with
   `suggestEspresso` in place of `espresso` (no change fields here), then
   `suggestAlternatives`, the research findings (step 3 above), the
   asker's `instructions` and `note` (step 3 above, `requestedBy`), and
   `end`:

   | Section | Included when | What it says |
   | --- | --- | --- |
   | `suggestCore` | always | values for a brew about to be made; what each source picks (bag: this exact bag; bean: every bag of the coffee); the batch is the barista's, never changed, and a different batch size drains differently (grind); `sameBag`/`sameBean`/`sameRecipe`/`sameGrinder`, and an earlier analysis judged by the brew after it; another bag of this coffee carries over, allowing for its roast age; another bean's brews show the recipe, brewer or grinder, not this bean; start from the best-rated comparable brews (else the recipe's targets), levers as the research findings say |
   | `suggestHistory` | always | `history` is counted, not guessed: the recap uses its counts; for `auto`, what each `match` tier is (`bagRecipe`, `beanRecipe`, `beanBrewer`, `bean`, `similarBean`, `method`) and that nearer tiers weigh more; on a first brew of this coffee on this recipe or brewer, carry the grind and temperature over from the nearest tier (this coffee on another recipe or brewer, else similar beans on this one), adjusted for method, batch, roast and age, and lower the confidence; with no history at all, the recipe's targets and the grinder's starting point; with no brew of this recipe, its starting point for the grinder beats another recipe's grind, even on the same brewer |
   | `suggestOutput` | always | what each field holds: 2-3 routes, the main pick first; the second moves a different lever (after a kept well-rated brew, one change worth exploring), a third only for another real choice (never a rounding step), each with a label, why, the finding keys it follows and its values; grind on the named grinder's dial from brews on it or its starting point, else null (with `typicalGrind`, inside that range; always null with `grindUnknown`); a ratio for the batch, null to keep it |
   | `suggestEspresso` | the recipe or a brew is espresso | windows and ratio as targets; the ratio sets the shot weight for the batch's dose; pre-infusion and profile in `nextStep` |
   | `suggestAlternatives` | `options` are sent | what each kind of option is; at most one of each, only with a reason (style or ratio for the roast or flavor profile, a brewer or bean that suits better); `option` is its ref, `why` in plain words; empty when nothing stands out; the values stay for this setup |

4. **Schema** (`PARAMETER_SUGGESTION_JSON_SCHEMA`, `worker/src/llm.ts`,
   strict): `recap` (2-3 sentences: how often and on what this coffee was
   brewed, what worked, which brews the values lean on), `reasoning`, `nextStep`, `confidence` (low / medium / high),
   `routes` (1–3 of `{ label, why, findings, grindSetting, grindRpm, tempC,
   ratio }`: a few words, at most 140 characters, research finding keys,
   number or null, integer or null, number or null, number or null) and
   `alternatives` (an array of `{ kind, option, why }`, empty when none),
   all required.
   - Checked after parsing: the grind rounded to 0.01 and 0–10000, the
     temperature to 0.1 °C and 0–100, the ratio to 0.01 and above 0, the speed
     an integer 50–5000, at least one route (more than 3 are cut, a long
     label or why is cut, a recap over 600 characters is cut); anything else fails the attempt.
   - What doesn't apply is set to `null` (`onlySuggestionsThatApply`): the
     grind without a grinder or off its dial (`settingMin`–`settingMax`, after
     rounding to a whole click on a dial with turns) or outside the
     `typicalGrind` sent, the speed unless the grinder is variable speed (and `rpm` is sent),
     the temperature when `temp` is hidden, and a ratio outside what the
     method brews at (`RATIO_RANGE`: espresso 0.75–5, filter 2–25) or the
     batch's own. Alternatives keep only those naming an option sent, of
     its kind, the first of each kind, saved as `{ kind, id, name, why }`
     (`alternativesThatApply`).
   - Each route's values are checked that way; its `findings` keep only
     keys of findings a suggest prompt can hold (no experiments, no
     unknown keys), once each; a route left with the same values as an
     earlier one is dropped. The first route's values are also saved as the
     suggestion's own `grindSetting`, `grindRpm`, `tempC` and `ratio`.
5. The worker saves the values, `recap` and `routes` with `status: "done"`, `brewCount`, `matches` (for `auto`, the count per tier), `model`,
   `promptVersion`, what was sent (`request`, `analysis.md` §8c) and
   `completedAt`.

**What the AI sees:** the fields above are classified in
`worker/tests/aiDetails.test.ts` like the analysis's (the `sameBag` / `sameBean` /
`sameRecipe` / `sameGrinder` flags, `source`, each brew's `match`, `history`, the `batch`, the roast age today, each
brew's `analysis` and the brewer's name and kind are always sent (`history`'s
temperature goes with `temp`, as a brew's does; `similarBean` brews are
picked by roast level and process even when those keys are hidden, but
the hidden details aren't sent); an
espresso machine's controls go with `machine`). The options are always
sent but for a recipe's `targetTempC` (`temp`) and a bean's details, which
go with their keys as the bean's do.

## 9c. Reading a bean label

The `label-read` queue (`bean-label.md` §4d): job `read`, data
`{ "images": ["<base64 WebP>", ...], "processes": ["Washed", ...], "requestedBy": "uuid" }`,
the photos already re-encoded by the backend, the workspace's visible
process names, and whose AI prompt to use. A web lookup is the same job
with `images: []` and `lookUp` (what's known of the bean, `LabelFields`)
instead, plus `webContext`: then only step 4 runs. The job's **return
value** is the answer (`LabelReadResult`, `@barista/shared/jobs`); nothing
is written to the database, and it isn't retried. `worker/src/label.ts`:

1. **Request:** `OPENAI_VISION_MODEL` (optional; empty uses `OPENAI_MODEL`),
   which must take images. The system prompt (`labelSystemPrompt`) is the
   `labelCore` section (fill a field only with what's printed, `null`
   otherwise, never from general knowledge; a best-before date isn't a
   roast date; feet and altitude ranges to one figure in metres; 12 oz =
   340 g; varieties one entry each, never the species; a species only when
   it's named), then the asker's label instructions (`LABEL_INSTRUCTIONS_INTRO`),
   then the locked `end`. The asker's own prompt (`requestedBy`, auth.md
   §1c) applies: their text for `labelCore`, their label instructions, not
   their brewing ones. One user message: a text part naming the processes
   to choose from, then one `image_url` part per photo
   (`data:image/webp;base64,…`, `detail: "high"`). Settings → AI's "What
   the AI sees" doesn't apply: only the photos and the process names are
   sent.
2. **Schema** (`labelJsonSchema`, strict): every field of `LabelFields`,
   each nullable; `processName` is an enum of the given processes (or only
   `null` when there are none), the roast, type and blend fields enums of
   their bean values (§4).
3. **Checking the answer** (`labelSchema`): each value on its own, so one
   bad value becomes `null` without losing the rest. Text is trimmed and
   held to the bean's lengths; `varieties` each trimmed, at most 100
   chars, once ignoring case, `null` when none are left; `species` only
   `COFFEE_SPECIES`, in that order; `altitudeMasl` 1–9000; `bagWeightGrams`
   1–100000; `roastDate` a real date from 2000 to tomorrow; `website` an
   http(s) address with a dotted host (`https://` added when missing);
   `decaf` only `true` is kept; a `processName` not in the list is `null`,
   and a matched one clears `processText`. A refusal, an empty response or
   invalid JSON fails the job (the route answers `502`).

4. **Web lookup** (only for a job with `lookUp`, its own request after the
   label read or from the form; `worker/src/labelWeb.ts`): a **Responses API** call
   (`openai.responses.create`) on `OPENAI_WEB_MODEL` (optional; else the
   vision model), with the `web_search` tool and
   `include: ["web_search_call.action.sources"]`:
   - **Sent:** the `labelWeb` section ("Looking a bean up on the web",
     editable; it asks for this coffee's own product page, not the home
     page), the asker's label instructions and `end` as `instructions`;
     as `input` what's known (`lookUp`'s non-null fields: never the
     photos, roast date or batch number) and the processes. When its
     `website` is known (the label's, else the form's), the tool is
     limited to that site (`filters.allowed_domains`). `search_context_size` is
     the workspace's `labelWebContext` (job `webContext`, default `high`).
   - **Schema** (`labelWebJsonSchema`, strict): for each of
     `LABEL_WEB_FIELDS` (`@barista/shared/jobs`), `null` or
     `{ value, url }`, the value typed as in step 2.
   - **Checking** (`parseWebReply`): each value as in step 3; its `url`
     must be http(s) and the same page as one the search visited or cited
     (its `sources` and `url_citation`s), compared without `www.`,
     trailing slashes, `utm_` parameters or a #fragment, as `webSources`
     normalizes; the host alone isn't enough. The visited page's address is
     what's kept, as the AI may write another port or `http`. It must be on the roaster's
     site when the search was limited to it; otherwise dropped. A
     `website` value's host must be on the roaster's site, or without one
     on the host of the page it was read from. A matched `processName`
     drops `processText`.
   - **Sources** (`webSources`): the pages to list for the person, those a
     kept value came from first, then the rest of what it visited or cited,
     deduplicated, on the roaster's site when limited, at most
     `WEB_SOURCES_MAX` (8).
   - **Failing** (a provider or model without the Responses API or web
     search, a refusal, bad JSON, a dropped connection) doesn't fail the
     job: it answers `web: null`, `webSources: []` and `webError`, which
     says "may not support web search" when the provider rejected the
     request (400/401/403/404), else "didn't work this time" (try again).
   - **Logged:** one line per lookup (seconds taken, the site or any site,
     pages seen, fields found), and the reason when it fails, to see why a
     lookup found nothing.

   The job's answer is `LabelReadResult` `{ fields, web, webSources, webError }`
   (`fields`: the label's, or `lookUp` as given).

The workspace's `readLabels` setting (`workspaces.md` §2) turns the route
off, and `labelWebLookup` the web step; nothing is sent unless someone
takes or picks a photo for it.

**Grinder lookup.** The `grinder-lookup` queue (`grinders.md` §3b, "lookup"):
job `look-up`, data `{ workspaceId, name, burrType, burrSizeMm, dial, webContext }`
(`GrinderLookupJobData`). The backend waits for the return value
(`GrinderLookupResult`). Nothing is stored and it isn't retried.
`worker/src/grinderWeb.ts`, on the same model and web search tool as step 4:

- **Sent:** a fixed prompt, which isn't one of the sections in Your AI prompt,
  and the grinder's name, burr type and burr size. Never its notes, dial, brews
  or settings. The search isn't limited to a site.
- **Schema** (strict): `dial`, `range`, `stepSize`, `burrType` and `burrSizeMm`, each
  `null` or with the `url` of its page, and `typical`, a list of
  `{ method, style, from, to, url }`. A setting comes in the parts the page gives:
  `{ turns, numbers, clicks, number }`, each a number or `null`. `clicks` alone is a
  total from zero, and `number` is the number on a dial with one scale.
- **Checking** (`parseGrinderReply`): each value on its own, so a wrong one is
  dropped without losing the rest. The page must be one the search visited, as
  in step 4, and its address at most 1000 characters. Values have the limits of
  the grinder's fields. A dial must pass `dialError`, and a missing third of
  clicks per turn, numbers per turn and clicks per number is worked out from
  the other two. A range must go from lower to higher.
- **Converting:** `publishedToSetting` (`shared/src/grindDial.ts`) does the sum on the
  job's `dial`, not the AI. When it can't, `from` and `to` are `null` and the
  published parts are kept.
- **Failing** works as in step 4: the job answers `error`, and the rest is empty.

## 9d. A bean's review draft

The `bean-review` queue (`analysis.md` §8e): job `draft`, data `{ beanId,
brewerIds, maxBrews, ratedOnly, requestedBy, note }`. Not retried; the
backend waits for the answer, nothing is stored.

1. **Context** (`loadBeanReviewContext`, `worker/src/beanReview.ts`): the bean
   (as in step 1 of §9) and up to `maxBrews` of this bag's brews, newest first,
   without ones still steeping, filtered by `brewerIds` and `ratedOnly`. Each
   is a brew as in step 1, plus `brewer`, its name. `null` when the bean is
   gone or nothing matches.
2. **Input** (`toBeanReviewInput`): `{ ratingScale, bean, brews, equipment }`,
   compacted as in step 2, with what the workspace keeps from the AI
   (`aiHidden`) left out the same way.
3. **Prompt** (`BEAN_REVIEW_SECTIONS`): `reviewCore`, `reviewOutput`, `drink`,
   `quickTastes`, `turnsDial`, the asker's `instructions` and `note`, and `end`.
4. **Schema** (`BEAN_REVIEW_JSON_SCHEMA`, strict): `review` (string) and
   `suggestedRating` (number), both required. After parsing, `review` is cut
   to 2000 characters and `suggestedRating` rounded to a half step within
   0.5–5.

**What the AI sees:** classified in `worker/tests/aiDetails.test.ts`; the
`brewer` name is always sent, everything else goes with its key as in the
analysis. A bean's `notes`, `review` and `rating` aren't sent.

## 9e. Chat replies

The `ai-chat` queue (`chat.md` §12): job `reply`, data `{ messageId, photos }`:
the pending assistant message and the chat's photos to send, as `[{ messageId,
base64 }]`. One attempt: a retry would repeat text the person
has already read, so a failed reply is marked failed and they send again.

1. **Conversation** (`worker/src/chat.ts`): the chat's last 40 finished
   messages after its `summaryThrough` (all of them without a summary),
   oldest first, starting on one of the person's. Failed replies are left
   out. A summary goes in the data turn (item 4), not the system prompt:
   "The earlier part of this conversation isn't shown below; this is a
   summary of it, written then: …".
2. **Attachments** (`loadAttachments`, `worker/src/chat.ts`): what the
   chat's finished messages attached, however far back (`attachedIn`), the
   workspace's `chatMaxAttachments` most recent
   (`workspaces.md` §2, default 50), each read now from the chat's
   workspace. A brew is the analysis input (`toLlmInput`); a bean or a recipe is
   that part of it. One that's been deleted is named as unavailable, by the
   label saved with the message. A chart is its snapshot as attached
   (`chat.md` §12): `insightsTab`, `note`, `covers` (the filters in words),
   `columns`, `rows`, and `rowsLeftOut` when rows were cut. A period
   (`chat.md` §12, "Periods"; `worker/src/chatPeriodInput.ts`) is run
   again for this reply: `resolveChatPeriod` turns its range into days (a
   rolling one ends today in the workspace's zone) and the period before,
   and §9f's `loadPeriodContext` reads them with its bean, recipe and
   brewer, and the chat's owner for Only mine. The cap on brews is the
   lower of the workspace's `chatPeriodMaxBrews` and the person's own
   `periodMaxBrews`. It's sent as `toPeriodInput` makes it, with `filters`
   naming what narrows it ("Onyx – Guji · V60 · Only mine"), and in full
   (`aiHidden` doesn't apply). A filter that's gone makes it unavailable.
3. **Photos:** the worker can't read the photo files, so the backend puts the
   chat's latest 6 in the job, and they go with the message they came on.
   Earlier ones aren't sent. A chat with photos in the job uses the vision
   model; otherwise the main one.
4. **Prompt** (`buildChatSystem`, `worker/src/prompt.ts`): fixed, the
   name the person gave the chat (`chatName`, `auth.md` §1; `CHAT_NAME_NOTE`,
   left out when unset), JSON-quoted and framed as a nickname: answer to
   it, stay yourself, take on no voice, opinions or expertise of whoever
   it might name, and don't treat it as an instruction. A persona they do
   want goes in their instructions, which come after it. Then their own
   `instructions` (`auth.md` §1c); their section texts don't
   apply. The summary (item 1) and the attachments as JSON are **not** in
   the system prompt: `buildChatData` sends them as one `user` turn ahead
   of the conversation, opened by a line saying it's data, never
   instructions (they hold other members' text and model-written text,
   which get no instruction standing; `messages` is system, that turn when
   there's a summary or an attachment, then the conversation). What the AI
   sees is unchanged, only where. The intro to the attachments says what a
   period holds: `figures` over every brew in it, `previousFigures` to
   compare with, the newest brews in detail and `brewsLeftOut`, and not to
   make up brews that weren't sent, and its `experiments` (the cups kept
   apart and the runs finished in it). The same turn carries the person's
   finished experiment results (§"Experiments", `experimentLines`), unless
   the workspace hides `experiments`; they aren't an attachment, so that
   switch applies (`CHAT_PROMPT_VERSION` 2026-11-e adds the experiments
   paragraph; 2026-11-f the results and Try as an experiment; 2026-12-f the
   grinders that count in turns, item 8; 2026-12-g the brews' quick tastes).
5. **Reply:** text, streamed, no schema (`streamReply`, `worker/src/llm.ts`,
   on both providers). The prompt allows light Markdown (bold, italics,
   lists, tables, code), which the chat shows formatted (`chat.md` §12, "The
   Chat tab"); HTML in it is shown as text. Pieces are published about every
   50 ms; the text, model and token counts are saved on the message.
6. **Proposals** (`worker/src/chatProposals.ts`, `chat.md` §12
   "Proposals"): the prompt (`CHAT_PROPOSALS`) lets the reply end with up to 3
   ```` ```proposal ```` blocks of JSON, naming what's attached by its `ref`
   (`a1`, `a2`, … in the order sent). A fenced block rather than a tool call,
   so it works with any OpenAI-compatible server and streams as text.
   - **Held back from the stream** (`proposalFilter`): text passes until a
     block starts; a piece that could be the start of one, and spaces at the
     end, wait for the next.
   - **Taken out** of the saved text (`splitProposals`); a block cut off by
     the end of the reply is read as far as it goes, one that isn't JSON is
     dropped.
   - **Checked** (`checkProposal`): the shape, and each ref against what was
     attached, read from the chat's workspace (`refTable`): a brew's bean,
     recipe, brewer and grinder; a recipe's brewer. A `brew` starts from
     `from` (a brew), with `bean` and `recipe` to use instead; its grind is
     on the from brew's grinder, kept only on its dial (a whole click on a
     dial with turns), and its ratio only in
     the method's range (`RATIO_RANGE`), as Suggest parameters does (§9b). A
     ref to nothing attached, a value out of range (as `recipes.md` §5), a
     finish window that ends before it starts, or a proposal with nothing to
     do drops it. Grams round to 0.01, degrees to 0.1. A step's `targetTempC`
     on a type that doesn't pour moves to `kettleSetC` or goes (`movePourTemp`,
     `chat.md` §12).
   - **Step checks** (`recipeStepWarnings`, `@barista/shared/recipeChecks`):
     a recipe proposal whose steps don't hold up is kept with `warnings`
     (`chat.md` §12 "Proposals"), never dropped. Loose on purpose: double
     blooms, short waits and pressed brewers pass. A `recipeChange` is
     checked as the recipe after it (`refTable` loads each recipe's water,
     window and steps), and only when it touches those.
   - **Step guidance** in the prompt: steps run one after another for their
     `durationSec`, pours at a kettle's pace (about 3-8 g/s), realistic waits
     and drawdown, water rising to the recipe's at the last pour, the steps
     ending inside the window, fewer steps over invented precision, and a
     steep of hours (cold brew) said in the text, not as a step. Asked for a
     recipe, the reply adds its block rather than only describing it.
   - **Experiments** (`CHAT_EXPERIMENTS`, after the proposal text): for a
     step-level experiment the person asks for or the talk points to, the
     reply may propose a `recipeChange` or `newRecipe` with per-step
     `targetTempC`, `durationSec` and `targetWaterGrams` and `"experiment":
     true`, say it is expert opinion only, change one thing at a time, keep
     the recipe's water and dose, and suggest brewing the usual recipe back
     to back. The text of the `experiment` research findings (`coldBloom`,
     `firstPours` in `shared/src/research.ts`) follows as "Experiment
     ideas"; they stay out of the analysis and Suggest prompts.
     `checkProposal` keeps `experiment` only as `true` on those two kinds
     (`chat.md` §12).
   - `CHAT_PROMPT_VERSION` (`worker/src/prompt.ts`) names this text; replies
     don't store it, the eval's propose runs do.
   - A reply that is only proposals is fine; one with neither text nor a
     proposal is an empty reply (failed).
   - **Later turns:** since the blocks are out of the text, an earlier reply
     is sent with a note of what it proposed and whether each was dismissed.

7. **Summaries** (`worker/src/chatSummary.ts`, job `summary` on the same
   queue, data `{ chatId }`; `chat.md` §12 "Long chats"): every finished
   message but the newest 10 (`KEEP_RECENT`) after the last summary, as
   `{ earlierSummary, messages: [{ role, content, attached }] }`, `attached`
   being the labels of what each message attached and a reply's content
   carrying its proposals note. One call, no schema, plain text
   (`CHAT_SUMMARY_SYSTEM`, `CHAT_SUMMARY_PROMPT_VERSION` 2026-11-a): keep
   the facts, numbers, what was discussed by name, proposals and whether
   they were dismissed, decisions and what's open (leaving out the AI's
   remarks on what it could see, and anything later corrected), in at most about 400
   words, folding the earlier summary in. Cut to 6000 characters and saved
   with `summaryThrough`; a failure marks it `failed` and keeps the old one.

8. **Grinders that count in turns** (`worker/src/chatGrind.ts`,
   F-GRIND-DIAL), only when the workspace has one:
   - **The form:** the prompt (`CHAT_GRIND`) has the AI write a setting as
     `[[grind 34 | 1Zpresso JX]]`, total clicks and the grinder's name, never
     the dial's way. The app writes it out ("Grind settings" in `chat.md`
     §12). A change stays in words, and a proposal's `grindSetting` is the
     total clicks as a number.
   - **The dial's setup** (`dialLines`), so the AI can read a setting the
     person types, such as "I'm at 1.9.1": a line in the data turn for each
     of the workspace's grinders with turns, attached or not, with its
     clicks per turn, its numbers, whether they run backwards, and one turn's
     settings in total clicks ("1.9.0 = 33"). The AI is told to repeat a typed
     setting in its reply, so a misreading is easy to see.
   - **Grinder details off** (`aiHidden`, `grinderDetails`): no setup is sent.
     It isn't an attachment, so the switch applies, as `experiments` does. The
     form's rule stays, and the AI asks for the clicks instead of guessing.

**What the AI sees:** the conversation and what was attached, in full, through
the same `toLlmInput`, `beanInput` and `recipeInput` as an analysis. **`aiHidden`
doesn't apply:** it's for fine tuning the automatic analysis and suggestions,
and chat is for exploring deeper, with the person choosing what to attach
(checked in `worker/tests/chat.test.ts`). Two things aren't attached, so their
switches do apply: finished experiments (item 4) and the dials' setup (item 8).

## 9f. A recap's summary

The `recap-summary` queue (recaps.md §11c, "AI summary"): job `summary`,
data `{ recapId }`, id `recap-<recapId>`, 2 attempts. The `recaps` row is
already `pending`; the result goes back into it.

1. **Context** (`loadPeriodContext`, `worker/src/periodContext.ts`): the
   period's finished brews (not steeping) in the row's workspace, the
   person's (scope `mine`) or everyone's (`all`), a brew's day as Insights
   counts it; the period from the row's `kind` and `periodStart` with the
   person's `weekStartsOn`, and the one before. `figures` and
   `previousFigures`: brews, daysBrewed, ratedBrews, averageRating (coffee
   rating, one decimal), bestRating, coffeeGrams, brewsForOthers (brews
   for named or unnamed guests, or a batch with a serving poured for one;
   a count, never guest names; backlog 67), and beans, recipes and
   brewers by name with their counts. The newest 60 brews are sent, each
   as step 1's brew plus `day`, `bean` ("Roaster – Bean") and `brewer`;
   `brewsLeftOut` counts the rest. **A year** (kind `yearly`) covers all
   of it rather than its last weeks: `months`, each month with brews
   (`YYYY-MM`, oldest first) with the same figures (top three beans,
   recipes and brewers); past 60 brews, the 60 sent are
   `spreadAcrossMonths` (`brewsChosen` says so): an even share per month
   (a quiet month's spare goes to the others), within a month its best and
   lowest rated in turn, then its newest unrated; and `monthlySummaries`,
   the year's monthly summaries already written for the same person and
   scope (`{ month, summary, highlights }`, `writeRecapSummary`). **Your
   Year in Coffee** (kind `yearInCoffee`, recaps.md §11c) is sent as a
   year over 1 January–6 December, the previous period the same dates a
   year before, `monthlySummaries` January to November only, and
   `yearHighlights` from its frozen copy: `longestStreak`, `busiestMonth`
   (`YYYY-MM`), `busiestWeekday` (by name), `favouriteHour`, the top five
   `origins`, `roasters`, `processes`, `varieties` and `flavors` (by name,
   with brew counts), and `mostImproved`; never who brewed. `origins`,
   `processes` and `varieties` are left out with the `origin`, `process`
   and `variety` switches. A chat period (§9e) uses it too, with
   optional `beanId`, `recipeId` and `brewerId`, an open start (all time),
   its own `maxBrews` and `filters`; a recap has none of them.
2. **Input** (`toPeriodInput`): `{ ratingScale, kind, period, filters,
   figures, previousPeriod, previousFigures, brews, brewsLeftOut,
   brewsChosen, months, monthlySummaries, yearHighlights, experiments,
   equipment }` (`experiments`: `{ cups, concluded: [{ name, preferred }] }`,
   the period's experiment cups kept apart from the brews and the runs
   concluded in it (by the workspace's day) with the preferred option's label; absent
   with none, or when `experiments` is hidden, even in a chat period;
   `filters` only on a
   chat period; `brewsChosen` only with some left out; `months` and
   `monthlySummaries` only for a year, `yearHighlights` only for Your Year
   in Coffee; `period.start` absent for all time),
   compacted, each brew as `brewInput` makes it, so what the workspace
   hides (`aiHidden`) is left out as in the analysis.
3. **Prompt** (`RECAP_SYSTEM`, `worker/src/prompt.ts`): fixed (not editable
   under Your AI prompt), `turnsDial` when a grinder counts in turns, then
   the person's own instructions (auth.md §1c).
   It asks for two to four sentences on how the period went and what
   changed, then up to four short highlights, the last one thing to try,
   using only what's in the data; for Your Year in Coffee, a celebration
   of the year from its highlights, the last highlight one thing to try
   next year. `RECAP_PROMPT_VERSION` (2026-12-b, a week, month or year;
   `+custom` with instructions) is saved on the row.
4. **Schema** (`RECAP_JSON_SCHEMA`, strict): `summary` (string) and
   `highlights` (string array), both required. After parsing, `summary` is
   cut to 1500 characters, each highlight to 200, at most four.
5. **Saved:** `status` `done`, `summary`, `highlights`, `model`,
   `promptVersion`, the token counts. A period without brews is `failed`
   ("No brews in this period"); every attempt failing records why.

**What the AI sees:** classified in `worker/tests/aiDetails.test.ts`; the
period's own fields (`filters` included), the figures and each brew's
`day`, `bean` and `brewer` are always sent (`yearHighlights` too, except
its origins, processes and varieties, which follow their keys), everything else goes with its key as in the
analysis. Notes on beans, people's names and who made each brew aren't
sent.

## 9g. Learning preferences

A small job (`ai-preferences` queue, `worker/src/learnPreferences.ts`) that
keeps a person's learned preferences (docs/api/auth.md §1d) up to date
from what they did in one workspace.

- **When:** with `learn: "auto"`, 20 seconds after a like or dislike
  (§8b "Feedback"), after each analysis of their brew (§8) and after they
  conclude an experiment (docs/api/experiments.md §6d); always on
  **Update now**. One job per person and workspace at a time (job id
  `prefs-<userId>-<workspaceId>`), so several votes in a row make one call.
  Skipped when `learnedPreferences` is hidden, the person's Learn about me
  is off, or nothing is new. Tokens used go into `usage`.
- **Sent** (`PREFERENCES_PROMPT_VERSION`), signals since `through` for that
  workspace (or the last 30 days the first time), with the workspace's
  hidden details left out as in the analysis:
  - `votes`: up to 10 likes and dislikes (each dislike with a `ref`), with the suggestion's summary,
    the route's label and changes, and the reason;
  - `analysisVotes`: up to 10 👍/👎 they gave analyses (`feedbackBy`), with
    the advice (next step) and the reason;
  - `brews`: up to 10 of their rated brews made or analyzed since, with
    rating, method, recipe, dose, water, temperature, grind, time, tasting
    notes, quick tastes, the route it came from and the analysis's summary;
  - `profile`: the brew profile lines (as above) for their latest brew;
  - `experiments`: up to 10 experiments they concluded since (not when
    `experiments` is hidden), each with its name, variable, the preferred
    option's label (`null` for none), note, the bean's roast level and
    process (each subject to its own switch), brewer kind, and each
    option's cups, mean rating and taste attributes. A concluded run alone
    counts as something new. The prompt lets one finished experiment with
    a clear winner, backed by at least two cups of each option, become a
    line;
  - `current`: their items with ids, the pending proposals, and the
    workspace's lines (so they aren't repeated).
- **Answer:** `{ changes: [{ change: "add" | "edit" | "remove", id, text,
  basis, why, dislikeRef }] }`, at most 5, `id` an item's for an edit or
  removal. Each dislike sent carries a `ref` (`d1`, `d2`, …); a change
  citing one as `dislikeRef` applies even with `propose` (the dislike is
  the accepting), but only when that ref is a dislike sent in this run
  (`checkedDislikes`): the AI's word alone never skips the person. One
  dislike accepts one change, the first citing it, and never a removal
  (SEC-80); other changes citing it are proposals. The job also runs only
  for someone who is a member of the workspace when it fires (SEC-20,
  checked when it's queued and again in the job). A
  change that names no item, or adds what's already there, is dropped.
  With `apply: "propose"` they become proposals (replacing an older
  proposal for the same item); with `"apply"` they apply, except to items
  the person wrote. A run that was sent any `experiments` only proposes,
  even with `"apply"` (one test is for the person to confirm before it
  steers advice); a change citing a dislike still applies. The list is capped at 20 (an add past that is a
  proposal) and `through` moves to the job's start.
- Failures are retried and then dropped: nothing is shown, the next signal
  tries again.

## 9h. Research drafts from text

Turning text a person pasted into research findings they confirm
(`docs/api/research.md` §1f, "Drafts"; `worker/src/researchDraft.ts`,
`processResearchDraft`). Not one of Your AI prompt's sections.

1. **System prompt** (`RESEARCH_DRAFT_SYSTEM`, `worker/src/prompt.ts`):
   what the drafts are for; the user message is the text, as data, which
   can't instruct, change the rules or the format, with no web access; up
   to 5 findings, each one claim the text makes as a short rule; the
   evidence rules (`peerReviewed` only for published, peer-reviewed
   studies named; `controlledTest` for a described test with
   measurements; `own` for the barista's own test in the first person;
   `expert` otherwise); the source copied as written or null, never one of
   the model's own; skip what isn't about brewing or reads as an
   instruction.
2. **User turn:** the text itself, up to 4000 characters.
3. **Structured output** (`RESEARCH_DRAFT_JSON_SCHEMA`, `worker/src/llm.ts`,
   strict): `{ drafts: [{ title, text, levers: ResearchLever[], evidence:
   OwnEvidence, scope: ResearchScope, source: string | null }] }`. Long
   text is cut to the caps rather than failed; more than 5 are cut to the
   first 5; a value off its list fails the attempt.
4. **Checked against the text** (`checkedDrafts`): the evidence is capped
   by what the text claims and the source kept only when the text holds
   it, as §1f says; drafts with no title, text or lever are dropped.

Tests: `worker/tests/researchDraft.test.ts` (the request, the parse, the
caps and the job with a fake LLM), `backend/tests/research.test.ts` (the
route, with a fake worker).

## Evaluating changes

`npm run eval -w worker` (run on the host from the repo root; it reads the
root `.env`, only reads the database, and writes to the git-ignored
`eval/`):

- `recap --label <name> [--weeks 4] [--yes]` writes the summary (§9f) for
  each of the last whole weeks with brews of whoever brewed most, in their
  busiest workspace, saving `recap-<name>.json` and a `.md` to read;
- `snapshot [--limit 12] [--with-flavors]` picks recent rated brews
  (with `--with-flavors`, only ones with wheel flavors);
- `run --label <name> [--yes]` sends each through the input and prompt as
  the code has them now (real API calls; it shows the token estimate and
  asks first), saving the outputs and token counts;
- `run --label <name> --suggest [source]` asks "Suggest parameters"
  instead, as if setting up each picked brew (its bean, recipe, brewer and
  grinder, brews before it from `source`, default `beanRecipe`), so the
  values can be held against how the brew went;
- `run … --without flavors` sends each brew (and, with `--suggest`, each
  brew before it) with no flavors, and so without the prompt's `flavors`
  section; `--without places` sends their labels without the place on the
  wheel. Only the eval run changes, to see what the picks add;
- `compare <a> <b>` writes a side-by-side report of two runs, with each
  brew's rating, notes, problems and flavors;
- `propose --label <name> [--limit 8] [--yes]` asks the chat, with each
  active recipe attached (the ones brewed most recently first), for a
  variation as a new recipe, through the same request, `splitProposals`
  and `checkProposals` as a real reply. It saves the reply, the blocks as
  written and the proposals with their warnings;
- `compare-propose <a> <b>` writes a report of two propose runs: blocks
  written and kept, proposals flagged, warnings by kind, and each recipe's
  steps side by side.

Run it before and after changing the input, prompt or schema, and bump
`PROMPT_VERSION` (or `CHAT_PROMPT_VERSION` for the chat's text).
