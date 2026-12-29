# F-BT-SCALE: Bluetooth scales

Status: Implemented
Milestone: none

Backlog: B-009 (more brands are B-105, the weight curve and moving on by
weight are B-106, the refractometer is B-104).

Changed by F-SCALE-START on 2026-12-28: BT-SCALE-4, 10, 11, 21 and 31 to 33.

Changed by F-SCALE-WEIGH on 2026-12-28: BT-SCALE-19, 24 and 25.

Changed by F-POUR-RATE on 2026-12-28: BT-SCALE-4, 21 and 22.

## Context

Today every weight is read off the scale and typed in. With a connected
Bluetooth scale, the app can show the live weight next to the pour target and
fill in weights with one tap.

The first version supports the Bookoo Themis Ultra, which the user owns. The
Bookoo Themis Mini uses the same service, characteristics and weight packet, so
it is included but labelled "untested". Everything runs in the frontend: no
API, database, backup or AI change, and nothing new is saved with a brew.

Terms (`docs/glossary.md`): **scale bar**, **scale adapter**, **use weight**,
**from scale**, **untested device**. In this spec, "scale" always means the
device. In the existing code, `frontend/src/lib/scale.ts` is about batch size
and is unrelated.

## Behavior

Setting
- BT-SCALE-1: Settings → Brew setup has a **Bluetooth scale** switch, off by
  default. It is saved in the browser's storage, so it applies to this device
  only and is not part of the account. If storage is unavailable, the switch
  works until the app is closed.
- BT-SCALE-2: Where the browser has no Web Bluetooth (`navigator.bluetooth` is
  missing, for example Firefox or any iPhone browser), the switch is still
  shown, but off and greyed out, with the note "Not available on this device".
  Every other scale control is hidden, even if the switch was saved as on.
- BT-SCALE-3: With the switch off, the Brew page, Quick entry and Do inventory
  look and behave as they do today. Turning it off while connected disconnects
  the scale.
- BT-SCALE-4: Two more per-device settings appear under the switch while it is
  on: **Colour the weight near the target** (BT-SCALE-22), on by default, and
  **Start on first pour** (BT-SCALE-31), off by default.
  (Amended 2026-12-28 by F-SCALE-START: Start on first pour changes the timer's
  main button, and no longer what Tare does, SCALE-START-11, 15. It is the
  default for brewers and recipes without a start trigger of their own,
  SCALE-START-9.)
  (Amended 2026-12-28 by F-POUR-RATE: the colour setting is called **Colour the
  weight and pour rate** and covers both, POUR-RATE-10. Its saved value is kept.)

Connecting
- BT-SCALE-5: With the switch on, a scale bar shows on every stage of the Brew
  page, on Do inventory and in Quick entry, on the steps with a **Use weight**
  button (BT-SCALE-17). Not connected, it has a **Connect** button.
  Connected, it shows the live weight, **Tare** and the battery level in
  percent.
- BT-SCALE-6: Connect opens the browser's device chooser. The chooser lists
  devices that advertise service `0x0FFE` or whose name starts with
  `BOOKOO_SC`, because the scale may not advertise the service. Closing the
  chooser without picking changes nothing and shows no error.
- BT-SCALE-7: A name starting with `BOOKOO_SC U` or `BOOKOO_SC_U` is the Themis
  Ultra. Any other name starting with `BOOKOO_SC` is the Themis Mini, and the
  scale bar shows "untested" beside it. A device with another name is treated
  as the Mini if it has the Bookoo service and characteristics;
  otherwise the app disconnects and says the device isn't a supported scale.
- BT-SCALE-8: One Connect tap is needed per app launch. The connection is kept
  when moving between pages. Reloading or closing the app loses it.
- BT-SCALE-9: If connecting fails, the bar says it couldn't connect and to
  close the Bookoo app, since the scale accepts one connection at a time.
  Connect stays available.
- BT-SCALE-10: If the connection drops while the app is open, the bar says
  "Reconnecting…" and the app reconnects by itself, without a tap. It retries
  after 1, 2 and 5 seconds, then every 10 seconds while the app is visible. The brew and its clock carry on.
  (Amended 2026-12-27: a try that hasn't connected after 15 seconds is given
  up and counts as failed, for the first connection too.)
  (Amended 2026-12-28: a connection that brings no packets within 2 seconds is
  ended and tried again after 1 second, by itself; Connect does this up to 10
  times before BT-SCALE-9's message.)
  (Amended 2026-12-28 by F-SCALE-START: 8 seconds after the drop the bar says
  "Waiting for scale…" instead, and it says to check the scale and Bluetooth
  only while the brew clock runs too, SCALE-START-1, 2.)
- BT-SCALE-11: While disconnected, no weight is shown and the buttons that use
  the weight are disabled. The last reading is never shown as if it were live.
  (Amended 2026-12-28 by F-SCALE-START: if the scale was already off when the
  clock started, the weight and those buttons are hidden until it is back,
  SCALE-START-4 to 6.)
- BT-SCALE-12: While an Ultra is connected, the app sends the keep-awake
  command (`0x25`) every 60 seconds. Firmware before 4.0.1
  doesn't have the command and sleeps on its own schedule.

Reading the scale
- BT-SCALE-13: A weight packet is accepted only if it is 20 bytes long, starts
  with `03 0B`, and its last byte is the XOR of the 19 bytes before it.
  Anything else is ignored: the shown weight stays and no error appears.
- BT-SCALE-14: The weight is always read as grams. The Ultra's protocol says
  the value is in grams whatever its display unit is, so the unit byte is
  ignored.
- BT-SCALE-15: The screen updates at most once per animation frame, using the
  latest packet, however many arrive. Every accepted packet still counts
  towards the highest steady weight (BT-SCALE-24).

Tare
- BT-SCALE-16: Tare sends the tare command. The scale doesn't answer commands,
  so the app checks the weight: if it isn't within 0.5 g of zero 2 seconds
  later, the bar says the scale didn't tare and that it can't while its
  automatic mode is running or done.

Use weight
- BT-SCALE-17: While a scale is connected, a **Use weight** button shows beside
  these fields:

  | Where | Fields |
  | --- | --- |
  | Brew setup | Beans in, Grounds out, Dose |
  | Log form | Beans in, Grounds out, Dose, Water, Yield / Shot weight / Total weight |
  | Quick entry | Beans in, Grounds out, Water, Yield / Shot weight / Total weight |
  | Editing a journal entry | The same fields as the log form |
  | Do inventory, and Weigh… on one bean | On the scale (g) |

  The Weigh… dialog and the journal entry's edit form have no scale bar, so
  their buttons show only when a scale is already connected. Setup's Water and Shot fields have no button: they are targets, not
  measurements.
- BT-SCALE-18: Dose has the button only when the grinder weight fields are
  hidden (Settings → Fields, `brew.grinderWeights`), because Grounds out
  already sets the dose.
- BT-SCALE-19: Tapping Use weight replaces the field's value with the current
  weight, rounded to 0.1 g. It has the same effect as typing it:
  Grounds out also sets the dose, on setup, the log form and in Quick entry.
  (Amended 2026-12-28: Quick entry left the dose as it was, B-108.) The button is disabled while the
  weight is 0 or less.
  (Amended 2026-12-28 by F-SCALE-WEIGH: it fills in a steady weight and waits up
  to 5 seconds for one. Water and the yield of any brew but an espresso are
  rounded to 1 g, SCALE-WEIGH-1 to 5.)
- BT-SCALE-20: With a vessel chosen, Use weight on the yield fills in the total
  weight, and the vessel's weight is subtracted as it is today.

On the timer
- BT-SCALE-21: While a scale is connected, the timer shows the live weight and
  the flow rate (g/s, one decimal, never below 0) next to the current step's
  target, for example "142.3 / 150 g · 4.3 g/s". An espresso step without a target
  weight uses the brew's planned shot weight. Any other step without a target
  shows the weight and flow only. The timer still fits a 390×844 phone screen
  without scrolling.
  (Amended 2026-12-28: known limit, a step with a lot to show, such as notes
  and a temperature change, needs scrolling with or without a scale. B-109.)
  (Amended 2026-12-28 by F-SCALE-START: in a brew whose start trigger includes a
  lift, "Lifted" shows in place of both while the brewer is off the scale,
  SCALE-START-23.)
  (Amended 2026-12-28 by F-POUR-RATE: only espresso keeps the decimal. Other
  brews show whole grams and rates in steps of 0.5 g/s, averaged over a second,
  POUR-RATE-7, 12. On a filter pour they are the biggest text on the card, with
  the target rate, POUR-RATE-14.)
  (Amended 2026-12-29: every brew shows the weight in tenths. On a filter brew the
  latest pour's target stays after that pour, POUR-RATE-12, 20.)
- BT-SCALE-22: With the colour setting on, the weight changes colour when it
  comes near the step's target, and again once it is above it. There is no
  sound. "Near" starts at 10 g or 10% of the target below it, whichever is
  smaller. The numbers stay visible, so colour is never the only
  signal.
  (Amended 2026-12-28 by F-POUR-RATE: it is worked out from the weight as shown,
  so in whole grams on all but an espresso. The pour rate has colours of its own,
  POUR-RATE-8, 9.)
  (Amended 2026-12-29: still in whole grams on all but an espresso, although the
  weight shows tenths, POUR-RATE-10.)
- BT-SCALE-23: Steps never move on because of the weight.

Finish
- BT-SCALE-24: While the clock runs, the app remembers the highest **steady**
  weight. Steady means that readings over 1 second differ by no more than 0.3 g
  (to be tuned on the real scale). A short bump, such as pressing on
  the dripper, doesn't count. Tapping Tare in the app while the clock runs
  starts it again from zero, once the scale has tared (BT-SCALE-16).
  (Amended 2026-12-28 by F-SCALE-WEIGH: the readings of any brew but an espresso
  may differ by 0.5 g, and the middle one counts, not the lowest,
  SCALE-WEIGH-1 and 6.)
- BT-SCALE-25: Finish & Save fills in that highest steady weight, not the
  weight at the tap, so lifting the dripper early doesn't spoil it. A filter
  brew gets it as Water, an espresso as Shot weight. Stovetop and other brew
  types, and brews without a type, are not filled in.
  (Amended 2026-12-28 by F-SCALE-WEIGH: Water is rounded to 1 g, Shot weight to
  0.1 g, SCALE-WEIGH-6.)
- BT-SCALE-26: A filled-in field says "from scale" and can be edited before
  Save. The note goes away once the value is changed by hand. The brew's
  targets, saved with it, stay the planned ones.
- BT-SCALE-27: The weight is filled in only if the scale read within 0.5 g of
  zero at some point on the timer page before the clock started, or was tared
  in the app while it ran. Otherwise the highest weight would include the
  dripper or cup. Without that, or with no steady weight above 0, the form is
  filled as it is today. Known limit: an empty scale also reads zero, so a
  dripper put on it afterwards and never tared is still counted; the "from
  scale" note is the cue to check.
  (Amended 2026-12-28: a highest weight of 0.5 g or less counts as none, since
  that close to zero is zero. Second known limit: the scale zeroes itself when
  it's switched on, so switching it off and on during a brew leaves out the
  water poured before that, and the filled weight is too low. Pours made while
  it's disconnected and not back before Finish & Save are missed too.)
- BT-SCALE-28: A filter brew's yield is not filled in. It is weighed afterwards
  with Use weight and the existing vessel weights. For an espresso, the filled
  shot weight sets Weighed to **Directly**, because the cup was tared on the
  scale.

The scale's own timer
- BT-SCALE-29: The app's clock is the real one. When the clock starts (after
  any start delay), the app sends stop, reset, then start. Stop comes first
  because the Mini ignores reset while its timer is running. The app never sends "tare and
  start", which would zero water already poured. Finish & Save and leaving the
  timer (Cancel brew or abandoning the page) send stop.
- BT-SCALE-30: Bookoo accepts timer commands only in some modes: timing or
  ratio on the Ultra, timing on the Mini. If the scale's time hasn't moved 2
  seconds after start, the timer shows a short hint to switch the scale to
  timing mode, and the brew carries on normally.

Start on first pour

(Replaced 2026-12-28 by F-SCALE-START, SCALE-START-7 to 19: each brewer and
recipe can choose what starts the clock, the main button (**Tare & wait for first
pour**, for a pour) tares and waits, Tare in the scale bar only tares,
and prep steps are never skipped by a pour. The three behaviors below are kept
for their history.)
- BT-SCALE-31: With the option on, a filter brew's clock can start by itself.
  Tapping Tare on the timer page arms it, once the weight has reached zero
  (BT-SCALE-16). The clock then starts when the weight passes 2 g
  (tried on the Themis Ultra, 2026-12-28). Before Tare, putting the dripper or server on
  the scale never starts the clock.
- BT-SCALE-32: While armed, the timer says it is waiting for the first pour and
  keeps the screen awake. The Start button still works. A start by pouring
  skips the start delay and any prep steps left.
- BT-SCALE-33: If the connection drops while armed, it is no longer armed, and
  Tare arms it again. Espresso always uses the Start button.

## Interfaces

No API, schema, backup or AI change, so rules 6, 8 and 9 in `CLAUDE.md` don't
apply. The three settings live only in browser storage and are not in the
account settings export.

Code layout, new files under `frontend/src/`:

- `lib/btScale/bookoo.ts`: the Bookoo adapter. Plain functions over bytes, with
  no browser calls, so the planned Android and iOS apps (B-088, B-051) can
  reuse them: read a packet, build a command, tell the model from the name.
- `lib/btScale/steady.ts`: the highest steady weight, the near/over state and
  first-pour detection, as plain functions over readings and times.
- `lib/btScale/connection.ts`: the only file that calls Web Bluetooth. Writes
  go one at a time, because Chrome refuses a write while another is running.
- `stores/scale.ts`: the Pinia store that keeps the connection across pages.
- `composables/useScaleFill.ts`: fills in the final weight at Finish & Save and
  keeps the "From scale" note until the value is changed.
- `components/ScaleBar.vue`, `components/UseWeightButton.vue` and
  `components/TimerWeight.vue` (weight, target and flow on the timer's step).

Bookoo protocol (service `0x0FFE`, weight notifications on `0xFF11`, commands
written to `0xFF12`):

| Command | Bytes |
| --- | --- |
| Tare | `03 0A 01 00 00 08` |
| Start timer | `03 0A 04 00 00 0D` |
| Stop timer | `03 0A 05 00 00 0C` |
| Reset timer | `03 0A 06 00 00 0F` |
| Keep awake | `03 0A 25 00 00 2C` |

Weight packet, counting bytes from 0; numbers are big-endian:

| Bytes | Meaning |
| --- | --- |
| 0–1 | `03 0B` |
| 2–4 | The scale's timer, in ms |
| 5 | Display unit (ignored) |
| 6 | Weight sign: `2D` ("-") is negative, anything else positive |
| 7–9 | Weight in g × 100 |
| 10 | Flow sign, as byte 6 |
| 11–12 | Flow in g/s × 100 |
| 13 | Battery, in percent |
| 14–18 | Standby time, beep level, flow smoothing, reserved (unused) |
| 19 | Checksum |

Sources: write our own adapter from https://github.com/BooKooCode/OpenSource
(MIT). https://github.com/michidk/brewscale-web (MIT) is a reference.
Beanconqueror (GPL-3.0) is only for checking behaviour; copy no code from it.

## Examples

Packets to use as test cases, built from the published format rather than
recorded:

- `03 0B 01 46 2C 01 2B 00 3B 88 2B 01 AE 55 00 64 01 01 00 4F` → timer 83.5 s,
  152.40 g, 4.3 g/s, battery 85%.
- `03 0B 00 00 00 01 2D 00 7A 12 2B 00 00 55 00 64 01 01 00 56` → −312.50 g (a
  dripper lifted off after a tare).
- The first packet with its last byte changed to `4E`, or cut to 19 bytes →
  ignored.

In use:

- Filter brew, target 250 g. The weight settles at 251.2 g, the dripper is
  lifted off, then Finish & Save is tapped at −312.5 g → Water is 251.2, marked
  "from scale".
- Espresso with a tared cup. The shot settles at 36.4 g → Shot weight is 36.4.
- Step target 150 g: the weight is normal at 139 g, "near" from 140 g, and
  "over" above 150 g.
- The scale goes out of range at 1:10 and is back at 1:25. The clock never
  stops, and the weight shows again without a tap.

## Extensibility

- Another brand (B-105) is one more adapter with the same functions, labelled
  "untested" until someone confirms it on a real scale.
- The Android and iOS apps would replace only `connection.ts`.
- The Mini has the keep-awake command from firmware 1.4.3. It is left out until
  someone can test it.

## Security & safety

- The browser asks before any device can connect, and only a tap can open its
  chooser. Web Bluetooth needs HTTPS, which the server already has.
- Bytes from the scale are untrusted input: they are checked (BT-SCALE-13) and
  only ever used as numbers. The device's name is shown as plain text.
- The app only sends the five commands above. It never changes the scale's mode
  or settings, calibrates it or turns it off.
- Weights and device names are not sent to the server or logged. A weight is
  saved only as a field's value, when the person saves the form.
- A scale fault never blocks a brew: Start, Finish & Save and typing a weight
  work the same without a connection.

## Non-goals

- Moving to the next step by weight, or saving the weight curve (B-106).
- Marking an espresso's first drop from the scale (B-106).
- Changing the scale's mode or settings.
- Reconnecting without a tap after the app restarts (B-088).
- Other brands (B-105) and the refractometer (B-104).

## Open questions

Approved 2026-12-27, with the switch greyed out instead of hidden (BT-SCALE-2)
and Use weight when editing a journal entry (BT-SCALE-17).

Settled 2026-12-27: no fill without a zero reading (BT-SCALE-27), Tare while the
clock runs (BT-SCALE-24), the espresso target (BT-SCALE-21), Use weight in the
Weigh… dialog (BT-SCALE-17), the defaults (BT-SCALE-4), and stop before reset
(BT-SCALE-29).

Settled 2026-12-28 on the Themis Ultra: 2 g starts the clock (BT-SCALE-31).

Still to try on the real scale, not blocking, and in
`docs/testing-checklist.md`: what counts as steady (BT-SCALE-24, now 1 second
within 0.3 g), and whether an Ultra with firmware before 4.0.1 ignores the
keep-awake command (BT-SCALE-12). The status becomes Verified once the steady
weight and both devices in the last task have been tried.

## Tasks

`BrewView.vue` and `BrewTimer.vue` are at their limit in `.loc-baseline.json`,
so `npm run lint` fails if either grows by a line. Move code out of them in the
same PR that adds to them.

- [x] Bookoo adapter and steady-weight functions, with unit tests from the
  packets above (BT-SCALE-7, 13, 14, 22, 24, 31).
- [x] Connection, store, settings and scale bar on the Brew page, tested with a
  fake Bluetooth device (BT-SCALE-1 to 12, 15, 16).
- [x] Use weight on setup, the log form, Quick entry and the journal entry's edit
  form (BT-SCALE-17 to 20).
- [x] Timer: live weight, flow, colour, the scale's own timer, and Finish
  (BT-SCALE-21 to 30).
- [x] Start on first pour (BT-SCALE-31 to 33).
- [x] Do inventory (scale bar and Use weight) and the Weigh… dialog (Use weight
  only), in their own small PR (BT-SCALE-5, 17).
- [x] Docs, in the PR that changes each part: a scale section in
  `docs/timer_architecture.md`, `docs/glossary.md`, and
  `docs/testing-checklist.md`.
- [ ] Check on the Themis Ultra with the Galaxy Tab A SM-T387V (Android 9) and
  the Pixel 7 Pro (GrapheneOS, Chrome). The tablet paired and received weights
  in Chrome 101 on 2026-12-27; the Pixel has not been tried with the scale. The
  app's build and CSS already need Chrome 111, so update the tablet's Chrome
  first, and don't add anything that needs a newer version.
