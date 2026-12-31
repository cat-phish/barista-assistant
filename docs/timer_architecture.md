# Frontend PWA & Pour-Over Timer Architecture

## 1. Viewport & Touch Accessibility Rules
*   **DO NOT** use `maximum-scale=1.0` or `user-scalable=no` in `frontend/index.html`. Keep the standard viewport meta tag:
    ```html
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="theme-color" content="#3e2723" />
    ```
*   To prevent accidental double-tap zooming and eliminate the 300ms tap delay on mobile devices during timed pours, apply `touch-action: manipulation;` to all interactive elements (`button`, `input`, `select`).

## 2. Vite PWA Configuration (`frontend/vite.config.ts`)
Use `vite-plugin-pwa` with `registerType: 'prompt'` (the app applies updates itself, below) and Workbox `NetworkFirst` runtime caching on `/api/public/menu/.*`, plus `CacheFirst` for bean photos (they never change for an id, `docs/api/bean-photos.md` §4c, so the ones you've seen show offline):

```typescript
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    vue(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false, // main.ts registers it
      includeAssets: ['favicon.ico', 'apple-touch-icon.png', 'mask-icon.svg'],
      manifest: {
        id: '/',
        name: 'Barista-Assistant',
        short_name: 'Barista',
        description: 'Self-hosted coffee journal: brew timer, beans, recipes and roasts, AI brew analysis, and a menu for your bar',
        start_url: '/',
        scope: '/',
        handle_links: 'preferred',
        launch_handler: { client_mode: 'navigate-existing' },
        theme_color: '#3e2723',
        background_color: '#f5f5f5',
        display: 'standalone',
        orientation: 'portrait',
        icons: [
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }
        ]
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg}'],
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [
          {
            urlPattern: /\/api\/public\/menu\/.*/i,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'public-menu-cache',
              expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 },
              cacheableResponse: { statuses: [0, 200] }
            }
          },
          {
            urlPattern: /\/api\/workspaces\/[^/]+\/beans\/[^/]+\/photos\/[^/]+$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'bean-photos',
              expiration: { maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 365 },
              cacheableResponse: { statuses: [200] }
            }
          }
        ]
      }
    })
  ]
});
```

*   **Links open the app (Android):** `handle_links: 'preferred'` and
    `launch_handler` `navigate-existing` open links into the app (the
    rate-later reminder's) in the installed app's open window. iOS always
    opens links in Safari, whatever the manifest says.
*   **Updates never land mid-brew:** a new service worker reloads the page
    when it takes over, and a brew in progress (the timer, its countdown,
    or the log form before Save) lives only in memory. So `main.ts`
    registers the worker (`virtual:pwa-register`) and passes a waiting
    update through `createUpdateGate` (`lib/swUpdate.ts`, unit-tested): it
    applies at once unless `brewSession.inProgress` is set (by `BrewView`),
    and then when the brew is saved or abandoned. Browsers look for a new
    worker on page loads, which an installed app may not have for days, so
    it also checks hourly.
*   **Served as a build, over HTTPS:** service workers and installs need
    HTTPS (or `localhost`), and only `vite build` makes the worker and the
    manifest. The Docker frontend (`frontend/Dockerfile`) builds the app
    and serves `dist/` with Caddy (`frontend/Caddyfile`):
    *   HTTPS for `localhost` and `APP_HOST` (the LAN IP or name) from
        Caddy's own CA; `default_sni` answers phones that connect by IP
        (they send no server name). Each device trusts the CA root once,
        from `http://<address>:42070/ca.crt`; the CA lives in the `caddy_data`
        volume, so it survives rebuilds.
    *   Port 80 serves `/ca.crt` and redirects everything else to HTTPS.
    *   `/api/*` goes to the backend (with `X-Forwarded-For`, for
        `TRUST_PROXY=1`); other paths fall back to `index.html`.
    *   `/assets/*` (hashed names) is cached for a year; everything else,
        the shell, `sw.js` and the manifest included, is `no-cache`, so
        updates are found.
    *   The backend runs as production (Secure session cookie);
        `APP_URL` and `CORS_ORIGIN` are the https address.
    For live reload, run `npm run dev` in `frontend/` on the host (the Vite
    dev server proxies `/api` the same way, and makes no service worker).

## 3. Timer State Mechanics (`BrewTimer.vue`, every recipe but long cold brews)

> **Long cold brews** (styles that brew like cold brew or Kyoto drip,
> `lib/coldBrew.ts`) don't use the timer. Setup's **Start steep** shows the
> recipe's steps as a checklist and saves the brew as steeping; it's
> finished later from the journal (docs/api/brew-logs.md §6). Rapid cold brew
> uses the timer as below.

> **Prep steps** (`prep`, docs/api/recipes.md §5) aren't timed with the
> brew. The timer page shows them before Start in the same Previous /
> Current / Up next cards (`TimerPrep.vue`): "Prep 1 of 2",
> the label, and **Done**; a timed one also has **Start 2:00**, a countdown
> that beeps and vibrates at 0 (the start delay's cue) and moves on. After
> the last, Current says "Ready" and Up next is the first brew step. While
> any are left, on every brew type, the main button is greyed out and counts
> them ("Prep 2/5 done"), so the clock can't start. **Skip all** beside it
> marks the rest as skipped, stops a countdown that is running and brings
> the main button back. The clock stays 0:00 and nothing is saved. The brew
> clock gets only the steps after
> them (with step time scaling and step temps applied to those only), and
> its step marks are shifted past them (`afterPrep`,
> `lib/marks.ts`) so they keep the recipe's `stepOrder`.
>
> **A prep step that records a weight** (`records`: Beans in or Grounds out,
> `docs/specs/features/F-PREP-WEIGH.md`) has a box for it on its card
> (`PrepWeight.vue`). The box starts with the weight from brew setup. With a
> scale, it follows the steady weight once the scale has read within 0.5 g of
> zero on that card: tare the cup, add the coffee. Typing stops that, clearing
> the box starts it again, and a lost connection needs a new zero. Only **Done**
> changes the brew: it keeps the weight, and Grounds out also sets the dose
> (`setupGroundOut` in `useBrewBatch.ts`; the water and the pour targets stay). It
> doesn't move on from a weight that isn't valid (`parseGrinderWeights` in
> `lib/brewDraft.ts`); **Skip all** does, and leaves the weights as they were.
> Beans in shows the planned dose to aim for ("14.8 / 15 g"), Grounds out the
> grinder retention. A countdown on such a step beeps at 0 but waits for Done.
> With **Beans in / grounds out** hidden in Settings → Fields it's a plain prep
> step.
*   **Delta-Timestamp Calculation:** Never increment a counter inside `setInterval`. Store `startTime = Date.now() - elapsedMs` and compute `elapsedMs = Date.now() - startTime` inside a `requestAnimationFrame` loop.
*   **Start delay:** Settings → Brew setup → Timer start sets the person's
    `startDelays` to 0 / 3 / 5 separately for Filter, Espresso, Stovetop
    and Other (`docs/api/auth.md` §1). Custom methods use their underlying
    behaviour; no selected type uses Other. A type without one has no
    delay.
    Setup opens the timer as before; tapping its Start button begins the
    countdown. The clock shows the remaining seconds and Start becomes
    **Start now**; tapping again starts immediately. Step cards and recording
    controls wait until zero. Cancel brew or leaving the timer clears the
    pending start. Long cold brews bypass the timer and countdown.
    The countdown uses a deadline (`Date.now()`), not accumulated ticks;
    the elapsed brew time starts at that deadline (or the skip tap), even if
    the browser delivers the callback late. At zero it gives a short beep
    and vibration where allowed; audio is unlocked by the initial tap and
    unavailable cues never block the start.
*   **Screen Wake Lock:** Request `navigator.wakeLock.request('screen')` on
    the initial Start tap, including the countdown, and release it when
    finished or unmounted. It's also held while a scale waits for the first
    pour (§4). Release a pending request too if it resolves
    after cancellation.
*   **Steps run back to back** (supersedes the reference component's manual "Next Step" button and the earlier fixed start/end times). Recipe steps have a `durationSec` and an `advance` mode (`docs/api/README.md` §5); each step starts when the previous one actually ended:
    *   `auto`: ends `durationSec` after it started. An instant step (0 s) is shown for about two seconds without delaying the next one.
    *   `auto_log`: the same, with a **Log it** button that records a `step_end` mark (the real moment, e.g. when you actually poured) without changing the schedule.
    *   `tap`: ends when **Next** is tapped (recorded as a `step_end` mark). Its duration is a guide: once passed, the card says "Tap Next when ready".
    *   `first_drop` (espresso): ends when **First drop** is tapped. A first drop tapped before this step starts ends it as soon as it starts.
    *   A last step with no duration runs until **Finish & Save**; after a timed last step the card shows "All steps done".
    *   **Hold** (`auto` and `auto_log` steps with a duration, while running): for a pour or a drawdown running slow. The step's countdown stops at what was left and the small line says "Held · +0:12"; the brew clock keeps running, and so does the target finish window, so a held brew can finish late. **Resume** carries on with the time left; **Next** ends the step now. A step can be held more than once ("left · held 0:12" after); later steps move by the time held, and the progress bar leaves it out. Recorded as `step_hold` / `step_resume` marks (and a `step_end` for Next), so the schedule stays a function of the steps, the time and the marks. No pause for the whole brew: the coffee is still brewing. The Previous card adds "held 0:12", the log form "Pour held 0:12", and the journal "Step 2 held".
    *   The schedule is a pure function, `brewSchedule(steps, t, marks)` in `lib/steps.ts`, unit-tested.
*   **Layout, top to bottom:** header, the step cards, the buttons (Start / Finish & Save / First drop), then the clock. Steps come first because they say what to do; before the start the cards preview step 1, or show the prep steps; with no steps it's the buttons and the clock.
*   **Header** (before Start): the recipe, the bean and the amounts, one line each; a long name is cut off with "…". The amounts (`timerAmounts` in `lib/format.ts`) are "15 g → 250 g · 1:16.7", flash chilled "15 g → 150 g + 100 g ice · 1:16.7" (the ratio counts the ice), espresso "18 g → 36 g · 1:2". An amount the brew doesn't have is left out, with the ratio. In easy mode with espresso measured by volume the shot is in ml: "18 g → 36 ml · 1:2". They change when a prep step's Grounds out sets the dose. The three lines are as tall as the two they replaced (55 px at 390×844), so keep them that small.
*   **Cards:** **Previous** → **Current** → **Up next**, the same structure for every step so the layout doesn't jump. Current shows a label line ("Step 2 of 4 · Pour", with the step's temperature when the big line doesn't say it), a big line, a small line and a progress bar:
    *   Big, left: the instruction ("Pour to 150 g (+100) at 93 °C", "9 bar", "9 → 6 bar", "4 → 2 g/s", "Pump off"); a step with a kettle setting (`kettleSetC`) and nothing else to do, "Set kettle to 92 °C"; or the step's name when it has neither. The name goes on the small line under it.
    *   A filter brew with a scale connected has a bigger readout instead, from its first pour on (§4): the live weight and pour rate are the big lines, and the instruction is a line under them.
    *   Around the big line (`docs/api/recipes.md` §5): the step's `noteBefore` above it ("Open switch"; in the bigger readout too, so under the numbers); under the small line, a highlighted "Set kettle to 92 °C" row when the step pours and also sets the kettle, the pour style row ("Laminar · ~3 g/s"), then "Then: Close switch" (`noteAfter`). Prep cards show their notes and kettle setting the same way. The kettle setting is not the pour temp: a kettle lags, so it's set ahead of the pours, and it can follow the brew's water temp like a pour temp.
    *   Big, right: a countdown ("0:20", small "left"; for a tap step's guide "left (guide)", then "Tap Next"), or "At first drop" / "Until done".
    *   Previous / Up next are one line each with the instruction in bold, the first pour without its "(+50)" because that equals its pour-to, and the pour style after it ("Pour · **Pour to 210 g (+150) at 93 °C · Laminar** · 0:30 · at 1:23"); Up next starts with the step's note before ("Open switch → Pour · …"). On a filter brew with a scale connected, Previous never wraps: long text is cut off with "…", so the weight below it doesn't move.
    *   When the next step has a temperature that differs from the one in force (the latest step's, else the brew's), Up next adds a highlighted "Next step 93 °C (now 85 °C)"; when the next step sets the kettle, "Next: set kettle to 92 °C" (both joined with " · "). A recipe with any such change or kettle setting keeps that space on every step, so the cards don't jump.
    *   Progress runs from the step's start to its planned end (the guide for tap steps, the first-drop window's end for first-drop steps).
    *   Steps you're doing get the warm brand-tint background; waiting steps (`wait`, `soak`) are plain white.
    *   If the espresso brewer (the recipe's) can't control what a step asks for (pressure/flow `none`), the card adds "Your machine can't set pressure", and the step still runs on time.
*   **Espresso** adds a **First drop** button under Finish & Save while running (whether or not a step waits for it). After the tap it shows the time and "early / in the window / late" against the recipe's window, with a way to re-record. With no steps the shot timer is just the clock and this button.
*   **Target finish window** (the brew's, set on setup: the recipe's `expectedFinishMinSec`–`expectedFinishMaxSec` for the batch unless changed, docs/api/brew-logs.md §6) under the clock: "Target 2:45–3:15 · in 0:40" before the window, "· in the window" inside it, "· 0:12 over" after it.
*   **Finish & Save** is available from the start. It emits the elapsed seconds and the marks; with a **Quick entry** list for the brew (`docs/api/auth.md` §1 `quickEntry`), `QuickEntryDialog.vue` opens over the log form and asks for those fields one at a time, ending in Save brew or Full form; the log form has a **First drop** field (espresso), filled from the tap or typed in afterwards, and blank = not recorded.
*   **Finish in easy mode** (`docs/specs/features/F-EASY-MODE.md`): Finish saves the brew at once, without the log form or Quick entry (`useEasySave.ts`).
    *   **What is saved** (`parseEasyBrew`): the values from setup, the time less the finish offset, the marks and the prep weights. The shot weight is the scale's, else the target. A filter brew's water is the scale's, else the target, and its yield stays blank. It is for you, unless it repeats a brew that was for guests.
    *   **A mistyped optional value** (water temp, grind, RPM, Beans in, Grounds out) shows its error on setup and doesn't stop the start. If it is still wrong at Finish, the brew is saved without it, and the page after says which one, with **Edit entry** (the journal entry with `?edit=1`, which opens its edit form).
    *   **Saving fails**, or gets no answer in 15 seconds: the page says "Not saved yet" with the reason and **Try again**. Every try sends the same `id`, `timestamp` and values, so the brew is saved once (`docs/api/brew-logs.md` §6, "Saving once"). An answer that comes after the 15 seconds still counts. Leaving asks first, as during a brew.
    *   **The rating page** (`EasyRating.vue`) follows, over a brew that is already saved, so leaving doesn't ask. **Done** sends the stars (`drinkRating` for a drink with ingredients, else `rating`), `quickTastes` and who it's for as one `PATCH`; **Not now** sends nothing. Both open the "Brew saved" page. **Undo** deletes the brew and goes back to setup as it was before the brew, with a repeat's guests and the plan's water in place of the scale's.
    *   **Rating later:** Finish asks for a rating reminder when the person's Rate later default is on and a notification service works, unless the brew is for a guest (`docs/api/notifications.md` §1b, "Rate-later reminders"). The journal entry of your own unrated brew shows the same form (`EasyRating.vue` with `later`), with **Done** only.
    *   **Without the timer** (`EasyUntimed.vue`): **Log a brew without the timer** (a cold brew: **Log a finished one**) opens the rating page before anything is saved. It also asks for the time (the steep time), which has to be filled in. **Done** saves the brew with the values from setup, and "Brew saved" follows. **Back to setup** keeps what was typed and picked. Starting the timer or a steep after that drops it.
        *   **If saving fails**, the page says "Not saved yet" and the brew can be changed before the next try, on the page or on setup. The server keeps the first values it was sent for an `id`, so each try sends those again and then a `PATCH` with what has changed since. The brew's target window can't be changed by `PATCH`: if it changed, the brew is deleted and saved again under the same `id`.
        *   An answer that comes after the 15 seconds is ignored here, because the brew may have been changed since. **Try again** gets the same brew back.
    *   **The mode is fixed when the brew leaves setup** (`useEasyMode.ts`): changing the setting on another device doesn't affect a running brew.
*   **Start trigger** (the recipe's `startTrigger`, else its brewer's, else this device's setting): with a Bluetooth scale, a pour or lifting the brewer can start a filter brew's clock (§4).
*   **Finish offset** (the recipe's `finishOffsetSec`, else its brewer's; `docs/api/brewers.md` §3): for brews that end while your hands are busy (an OXO pressed until the hiss). The button reads "Finish & Save · −4 s" (or "· +3 s" for a negative offset, which adds time for someone who taps early). The timer still emits the time as tapped, and `BrewView` takes the offset off it (`lib/finishOffset.ts`), never going back past the last mark or below 0. Under Total time the log form then says "−4 s offset" ("+3 s" for a negative one) with Undo beside it until the time is changed by hand. Undo puts back the tapped time. The tapped time is kept only until the brew is saved or left.
*   **Scaled batches:** brew setup can scale the recipe (dose, water or yield; `docs/roadmap.md` phase 1). The timer receives the scaled steps: pour targets × (batch water / recipe water), rounded to whole grams; durations unchanged unless the recipe has `stepTimeScaling` (steps with `scalesWithBatch` then follow the batch, `docs/api/recipes.md` §5). Step temps and kettle settings, on prep steps too, arrive as real temperatures: the ones that follow the target are worked out at this brew's water temp (`resolveStepTemps`, `docs/api/recipes.md` §5), so the timer never shows an offset. The header shows this brew's amounts, not the recipe's.
*   **Layout:** **Cancel brew** (in `BrewView`) → recipe header (only before Start: once the countdown or the brew starts it goes, and the current card takes its room, with a bigger big line and countdown) → clock with the target-finish note → **Start / Finish & Save** (→ **First drop** for espresso) → Previous → Current → Up next. Everything should stay on screen on a phone (390×844) without scrolling. Known limit: a step with a lot to show, such as notes and a temperature change, still needs scrolling (B-109).

### Reference Component Implementation (`frontend/src/components/PourOverTimer.vue`)

```vue
<template>
  <div class="timer-container">
    <header class="timer-header">
      <h2>{{ recipeName }}</h2>
      <p class="subtitle">{{ beanName }} • {{ targetDose }}g dose</p>
    </header>

    <div class="clock-display">
      <span class="time">{{ formattedTime }}</span>
    </div>

    <div v-if="currentStep" class="step-card active-step">
      <h3>{{ currentStep.actionName }}</h3>
      <div class="step-metrics">
        <div class="metric">
          <span class="label">Target Weight</span>
          <span class="value">{{ currentStep.targetWaterGrams }}g</span>
        </div>
        <div class="metric">
          <span class="label">Target Time</span>
          <span class="value">0:{{ currentStep.targetTimeSec.toString().padStart(2, '0') }}</span>
        </div>
      </div>
    </div>

    <div v-if="nextStepPreview" class="step-card next-step">
      <span class="label">Up Next:</span>
      <span>{{ nextStepPreview.actionName }} to {{ nextStepPreview.targetWaterGrams }}g</span>
    </div>

    <div class="controls">
      <button v-if="!isRunning && elapsedMs === 0" @click="startTimer" class="btn primary">
        Start Brew
      </button>
      <button v-else-if="isRunning && nextStepPreview" @click="advanceStep" class="btn secondary">
        Next Step
      </button>
      <button v-else-if="isRunning && !nextStepPreview" @click="finishBrew" class="btn success">
        Finish & Save
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onUnmounted } from 'vue';

export interface RecipeStep {
  stepOrder: number;
  actionName: string;
  targetTimeSec: number;
  targetWaterGrams: number;
}

const props = defineProps<{
  recipeName: string;
  beanName: string;
  targetDose: number;
  steps: RecipeStep[];
}>();

const emit = defineEmits<{
  (e: 'complete', actualTimeSec: number): void;
}>();

const isRunning = ref(false);
const startTime = ref(0);
const elapsedMs = ref(0);
const currentStepIndex = ref(0);
let animationFrameId: number | null = null;
let wakeLock: WakeLockSentinel | null = null;

const currentStep = computed(() => props.steps[currentStepIndex.value]);
const nextStepPreview = computed(() => props.steps[currentStepIndex.value + 1]);

const formattedTime = computed(() => {
  const totalSeconds = Math.floor(elapsedMs.value / 1000);
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
});

const tick = () => {
  if (!isRunning.value) return;
  elapsedMs.value = Date.now() - startTime.value;
  animationFrameId = requestAnimationFrame(tick);
};

const requestWakeLock = async () => {
  try {
    if ('wakeLock' in navigator) {
      wakeLock = await navigator.wakeLock.request('screen');
    }
  } catch (err) {
    console.warn('Wake Lock request failed:', err);
  }
};

const releaseWakeLock = async () => {
  if (wakeLock !== null) {
    await wakeLock.release();
    wakeLock = null;
  }
};

const startTimer = async () => {
  startTime.value = Date.now() - elapsedMs.value;
  isRunning.value = true;
  await requestWakeLock();
  animationFrameId = requestAnimationFrame(tick);
};

const advanceStep = () => {
  if (currentStepIndex.value < props.steps.length - 1) {
    currentStepIndex.value++;
  }
};

const finishBrew = async () => {
  isRunning.value = false;
  if (animationFrameId) cancelAnimationFrame(animationFrameId);
  await releaseWakeLock();
  emit('complete', Math.floor(elapsedMs.value / 1000));
};

onUnmounted(() => {
  if (animationFrameId) cancelAnimationFrame(animationFrameId);
  releaseWakeLock();
});
</script>

<style scoped>
.timer-container {
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
  padding: 1.5rem;
  max-width: 500px;
  margin: 0 auto;
}
.clock-display {
  display: flex;
  justify-content: center;
  align-items: center;
  padding: 2rem;
  background: #f5f5f5;
  border-radius: 12px;
}
.time {
  font-size: 4rem;
  font-variant-numeric: tabular-nums;
  font-weight: bold;
  color: #3e2723;
}
.step-card {
  padding: 1rem;
  border-radius: 8px;
  background: white;
  border: 1px solid #e0e0e0;
}
.active-step {
  border-left: 4px solid #3e2723;
}
.next-step {
  opacity: 0.7;
  font-size: 0.9rem;
}
.step-metrics {
  display: flex;
  justify-content: space-between;
  margin-top: 1rem;
}
.metric {
  display: flex;
  flex-direction: column;
}
.label {
  font-size: 0.8rem;
  color: #757575;
  text-transform: uppercase;
}
.value {
  font-size: 1.2rem;
  font-weight: 600;
}
.controls button {
  width: 100%;
  padding: 1rem;
  font-size: 1.2rem;
  border-radius: 8px;
  border: none;
  font-weight: bold;
  cursor: pointer;
  touch-action: manipulation;
}
.btn.primary { background: #3e2723; color: white; }
.btn.secondary { background: #e0e0e0; color: #333; }
.btn.success { background: #2e7d32; color: white; }
</style>
```

## 4. Bluetooth scale

A connected scale's live weight on the brew page
(`docs/specs/features/F-BT-SCALE.md`). It runs in the browser only: no API,
nothing saved with a brew. `lib/scale.ts` is unrelated (batch size).

*   **The switch:** Settings → Brew setup → Bluetooth scale, off by default,
    kept in this device's `localStorage` (`barista.btScale`). While it's on,
    **Colour the weight and pour rate** shows under it (on by default,
    `barista.btScaleColour`), and so does **Start on first pour** (off by
    default, `barista.btScaleFirstPour`), the start trigger for brewers and
    recipes that don't choose their own. Without Web
    Bluetooth (Firefox, any iPhone browser) it's off and greyed out, and the
    rest of the scale controls are hidden. Turning it off disconnects.
*   **`lib/btScale/bookoo.ts`:** the scale adapter for the Bookoo Themis Ultra
    and Mini. Plain functions over bytes, no browser calls. A packet with the
    wrong length, header or checksum is ignored.
*   **`lib/btScale/connection.ts`:** the only file that calls Web Bluetooth.
    It opens the device chooser, connects, listens for packets, and sends
    writes one at a time (Chrome refuses two at once). TypeScript has no types
    for Web Bluetooth, so the few used are declared here. Chrome ignores a
    disconnect while it's still connecting, so a try that was given up on is
    disconnected once it connects, unless a newer try has the same scale.
*   **`stores/scale.ts`:** keeps the connection while you move between pages.
    A reload loses it, so one Connect tap is needed per app launch. The
    weight on screen changes at most once per animation frame, and is
    cleared as soon as the connection ends, so an old reading never looks live.
*   **Reconnecting:** when the connection drops, the store tries again after
    1, 2 and 5 seconds, then every 10 seconds. The bar says "Reconnecting…" for
    the first 8 seconds after the drop, then "Waiting for scale…" (`overdue`),
    both in grey and never as an alert. While it's waiting and the brew clock
    runs (`advise`), a grey line also says to check that the scale and Bluetooth
    are on. A page can't see that Bluetooth is off, and GrapheneOS can turn it
    off by itself while no device is connected. A try gets 15 seconds, then it's disconnected and the next one
    follows, because Chrome on Android can leave one hanging for good. The
    first connection has the same limit. The
    10-second tries wait while the app is hidden, and one runs as soon as it's
    back on screen. Connect
    stays available, for picking another scale: that ends the tries, and
    closing the chooser without a pick doesn't.
*   **A connection without packets:** Vanadium 159 often connects but never
    passes the scale's packets on (12 of 15 connections in a phone's log,
    2026-12-27; probably a Chromium bug). `startNotifications()` then never
    answers, so after 2 seconds the store disconnects and tries again 1 second
    later. Connect does this up to 10 times on its own, about 45 seconds,
    before it says it couldn't connect. Reconnecting does it until it works.
*   **Tare:** `scale.tare()` sends the command and resolves to `true` once a
    packet reads within 0.5 g of zero. The scale doesn't answer commands, so
    after 2 seconds without one it resolves to `false` and the bar says the
    scale didn't tare. If the connection is lost meanwhile it's `false`
    without that message.
*   **Keep awake:** an Ultra gets the keep-awake command every 60 seconds
    while connected. Firmware before 4.0.1 doesn't have it. The Mini isn't
    sent it.
*   **`ScaleBar.vue`:** Connect, then the weight, battery and Tare, with
    "untested" for the Mini. It's above every stage of the brew page, on
    Do inventory, and in Quick entry on the water, yield and grinder weights
    steps, because the dialog covers the page's own bar. On the timer it sits in the Cancel brew row instead (`plain`),
    so it adds no height there.
*   **`TimerWeight.vue`:** on the timer, "142.3 / 150 g · 4.5 g/s": the weight,
    the current step's target and the flow (never below 0). An espresso step
    without a target uses the brew's planned shot weight; any other step without
    one, and a prep step, shows the weight and flow only, except a prep step that
    records Beans in, whose target is the planned dose. It takes the place of
    the step's name on the current card's small line, and the name goes in the
    label line above ("Step 1 of 4 · Main pour"), so the card gets no taller.
    With no step card (no steps, or the start countdown) it's a line of its own.
    The weight turns `--warning` from 10 g or 10% below the target, whichever is
    smaller, and `--danger` above it (`nearTarget` in `lib/btScale/steady.ts`).
    The weight never moves a step on. In easy mode with espresso measured by
    volume (`easyEspressoBy`, `docs/api/auth.md` §1) the target is in ml and the
    live weight stays in grams: "30.1 g / 36 ml · 1.2 g/s". The colours compare
    them at 1 g per ml.
*   **Precision on the timer:** the live weight shows tenths, like the scale bar.
    Targets and the weight's colours are in whole grams and rates in steps of
    0.5 g/s (`whole`), except for espresso and the prep cards, which use tenths
    for those too. This is for the screen only: the weight filled in at Finish &
    Save comes from the scale's own readings.
*   **The bigger readout** (`TimerWeight big`, `docs/specs/features/F-POUR-RATE.md`):
    on a filter step with a pour-to weight, "142.3 / 150 g" and "4.5 / 3.5 g/s" are
    the biggest text on the current card, with the countdown beside them and the
    instruction under them. Later steps without one, and "All steps done", keep it
    with the latest pour's target (`latestTarget` in `lib/pourRate.ts`), so a pour
    that runs late can still be finished. The weight is always the first line under
    the label, so it stays in the same place. They are larger still from 560 px wide, which covers
    a Galaxy Tab A 8.0 held upright (about 601 px, from
    another owner's report, not measured on ours). "Lifted"
    takes the place of both numbers; while reconnecting the weight is "–" and the
    rate goes. Both lines keep their height, so the card doesn't jump. At 390×844
    no pour step's page is taller than before the readout, so check that again
    when you change its sizes.
*   **Pour rate:** the live rate is the scale's flow averaged over the last second
    of packets (`flowAverage` in `lib/btScale/steady.ts`, `scale.pourRate`). The
    target comes from `pourTargets` in `lib/pourRate.ts` (`docs/api/recipes.md`
    §5), which `BrewView` passes as `pourTargets`. `rateColour` gives `--success`
    within 20% of the target, `--warning` within 40% and `--danger` beyond, from
    the unrounded rates. There is no colour below 0.5 g/s, once the step's weight
    is reached, while the brewer is lifted, or without a target. Without a scale,
    a typed rate shows in the pour style row as before, raised when the batch
    needs it.
*   **Brewing with the scale off:** `scale.attached` decides whether the weight
    and the **Use weight** buttons show. It stays true while reconnecting, so
    nothing moves when a scale drops out: the weight reads "–". But if the scale
    wasn't connected when the brew clock started, `attached` is false until it
    is back, so the timer and the log form look as they do without a scale.
*   **The scale's own timer:** when the brew clock starts, after any start delay,
    the store sends stop, reset, start (`scale.startTimer()`). Finish & Save and
    leaving the timer send one stop (`scale.stopTimer()`). The app's clock is the
    one that counts, so a refused command changes nothing. If the time in the
    scale's packets hasn't moved 2 seconds after start, a line above Finish & Save
    says to switch the scale to timing mode, until its time moves. A scale that
    connects after the clock started isn't started, but gets the stop.
*   **A steady weight** (`docs/specs/features/F-SCALE-WEIGH.md`): every weight the
    app fills in from the scale has held still. The readings over the last second
    differ by no more than a tolerance, and the value is the middle one of them
    (the median), then rounded (`steadyWindow` and `roundWeight` in
    `lib/btScale/steady.ts`). The box decides both numbers (`RoundTo`): Water,
    and the yield of any brew but an espresso, are rounded to 1 g with a
    tolerance of 0.5 g. Every other box is rounded to 0.1 g with 0.3 g.
    `scale.steady(roundTo)` gives the current one, not rounded yet, or null. A
    tare or a lost connection starts the second again. In a vessel, the yield is
    what's rounded: 544.3 g on the scale in a 312.4 g vessel is a yield of 232 g,
    so the Total weight box gets 544.4.
*   **The final weight:** while the brew clock runs, the store keeps the highest
    steady weight (`steadyPeak` in `lib/btScale/steady.ts`). It counts every
    accepted packet, not only the ones drawn. A tare in the app while the clock runs starts it
    from zero again. A lost connection keeps it, but a weight has to hold for a
    new second afterwards. Finish & Save gets it from `scale.stopTimer()`, and
    `BrewTimer` passes it on with the time. An espresso's is rounded to 0.1 g,
    any other brew's to 1 g (`scale.startTimer(roundTo)`). There is none unless the
    scale read within 0.5 g of zero on the timer page before the clock started,
    or was tared in the app while it ran, and none if the highest is 0.5 g or
    less.
*   **Start trigger** (`docs/specs/features/F-SCALE-START.md`): what starts a
    filter brew's clock. `startTriggerFor` in `lib/startTrigger.ts` picks the
    recipe's `startTrigger`, else its brewer's, else this device's **Start on
    first pour** (on = `pour`, off = `button`). `BrewView` passes it to the timer.
*   **Tare & wait:** with any trigger but `button`, the main button tares and
    waits while a scale is connected and no prep steps are left. It reads
    **Tare & wait for first pour** (`pour`), **Tare & wait for lift** (`lift`) or
    **Tare & wait to start** (`either`); the labels, the lines under the clock and
    the weight checks are in `TRIGGER_WAITS` (`lib/startTrigger.ts`). Tapping it
    calls `scale.tareAndWait(meets, start)`: it tares, and once the weight is
    within 0.5 g of zero, `scale.waiting` is true. The first packet for which
    `meets` is true (above 2 g for a pour, below −20 g for a lift) then
    calls `start`, which starts the clock without the start delay, beep or
    vibration. While waiting, the line under the clock says so, the screen stays
    awake, and the button reads **Start now**, which starts the clock at once.
    There is no time limit. The clock starting, a tare in the scale bar, leaving
    the timer and a lost connection all end the waiting, while taring too, and
    it never starts again without a tap. **Tare** in the scale bar only tares.
    After a tare that failed (`scale.tareFailed`), the button is a plain **Start
    brew** until a Tare works or the timer is opened again. Anything put on the
    scale after the tare counts as a pour. Other brew types, and brews without
    one, always use the Start button.
*   **Lifted:** in a brew whose trigger includes a lift, the timer shows
    "Lifted" in place of the weight and g/s while the brewer is off the scale
    (`scale.lifted`, from `liftWatch` in `lib/btScale/steady.ts`). The brewer
    counts as off when the weight is more than 20 g below the last steady weight,
    until it's back within 20 g of that weight or above it. Example: the scale
    reads 125 g, the brewer is lifted (−287 g, "Lifted"), 60 g is poured in the
    air, and it's set down: 185 g. A tare starts over from zero. A lift doesn't
    change the final weight. Known limit: a scale switched off and on during a
    brew zeroes itself, so the timer can say "Lifted" until enough is poured or
    the scale is tared.
*   **`useScaleFill.ts`:** puts the final weight in the log form's draft: Water
    for a filter brew, Shot weight for an espresso, which also sets Weighed to
    Directly. Other brew types, and brews without a recipe, aren't filled in.
    The box says **From scale**, on the log form and in Quick entry, until its
    value is changed. The saved targets come from the planned batch, so they
    don't change. **Brew again** puts back what the box held before.
*   **`UseWeightButton.vue`:** the **Use weight** button under a weight box. It
    gives the box the scale's steady weight as if it were typed. If the weight
    isn't steady yet, the button says "Waiting for a steady weight…" and fills the
    box once it is. After 5 seconds without one, a line says so and the box keeps
    its value. Typing in the box ends the waiting. It's
    on brew setup (Beans in, Grounds out, Dose), the log form, Quick entry,
    Do inventory (On the scale), and two places with no scale bar: Weigh… on one
    bean and the journal entry's edit form. It shows only while
    `scale.attached` is true (connected, or reconnecting and not off since the
    brew clock started). It's disabled at 0 g or less, while
    there's no live weight, and for a bean marked Matches or Skip, whose box is
    disabled too. Dose has it only when the grinder weights
    are hidden (Settings → Fields), because Grounds out sets the dose. In
    a vessel, the yield box holds the total weight, so that's what it fills.
    Setup's Water and Shot have none: they're targets.
*   **`WeighSteps.vue`:** the **Weigh** button under a filter brew's yield, on the
    log form (`BrewFields`' `weigh` prop) and in Quick entry, not on the journal
    entry's edit form. It walks through weighing the yield and fills the box in.
    `weighStep` in `lib/btScale/weighSteps.ts` decides from each reading what
    comes next:
    1. "Take everything off the scale". It moves on when the weight is steady and
       more than 20 g below the highest steady weight since the tap, or with
       **It's empty**. The app then tares.
    2. With a vessel chosen: "Put the Range server back with the coffee in it".
       The first steady weight above the vessel's own fills in the total, and the
       steps are over.
    3. Weighed Directly: "Put an empty vessel on". A steady weight above 2 g tares
       again. Then "Pour the coffee in": the box follows each steady weight above
       0.5 g, so a pause in the pour isn't the final weight.

    If something is on the scale and no weight is steady for 10 seconds, a line
    says so and the steps go on. One long pour does that too. The steps end with
    Cancel, Done (log form), Next, Back, Full form, saving, typing in the box or
    changing the vessel, and when a tare fails or the connection drops. The box
    keeps what was filled in. **Tare** in the scale bar during the first prompt
    starts that prompt over, because the weight falls with the vessel still on.
