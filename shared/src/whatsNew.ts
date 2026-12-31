// What's new after a release (docs/specs/features/F-WHATS-NEW.md). The
// frontend bundles this file as source (frontend/src/lib/whatsNew.ts), so
// keep it free of imports.

export interface WhatsNewEntry {
  version: string; // a plain label, e.g. "0.2.0"; also the entry's id
  items: string[]; // one plain sentence per user-visible change: no links or markup
}

// Newest first. Entries are never removed or renamed once shipped
// (WHATS-NEW-6); each is approved by hand before it's committed (WHATS-NEW-21).
export const WHATS_NEW: readonly WhatsNewEntry[] = [
  {
    version: "0.2.0",
    items: [
      "Connect a Bluetooth scale for live weight, battery and Tare on the Brew page, timer, Quick entry and Do inventory, with Use weight and a guided Weigh button for filter yields.",
      "The timer can start on your first pour or when you lift the brewer off the scale, fill in the final weight at Finish, and show live pour rate alongside a larger readout.",
      "Prep steps can record Beans in and Grounds out weights during the timer, and Insights now tracks grinder retention.",
      "Recipe steps can use a temperature offset from the target water temperature so every step moves when you change the water temp.",
      "Grinders support turns-and-clicks and turns-numbers-clicks dials, with a guided conversion when switching an existing grinder's dial.",
      "A grinder's page can look up specs and typical grind ranges on the web, learn a calibration offset from well-rated brews, recalibrate saved settings after moving zero, and record new burrs.",
      "Suggest parameters can use a grinder's typical range and calibration offset for new recipes, and follows how much you usually adjust that grinder.",
      "Settings → Preferences adds Easy mode: a simpler brew setup with optional espresso by volume, saving right at Finish, a short rating page with one-tap quick tastes, It's ready for cold brews, and simpler Insights with a How your coffee tasted chart.",
      "Turning Easy mode off can optionally convert quick tastes into 1–5 taste scores, and the AI sees quick tastes when analyzing a brew.",
      "Who it's for is now on Rate this brew and available in Quick entry, and repeating a brew starts as just for you without carrying over the last brew's weights or tasting results.",
    ],
  },
  {
    version: "0.1.0",
    items: [
      "After you create a workspace, a short setup adds your brewers, your grinder and a starter recipe for each brewer, with optional named recipes, water profiles and drink categories.",
      "Settings → Containers stores the empty weight of your jars, tins and bags, and Do inventory on the Beans page lets you weigh each bean in its container to update its stock.",
      "Brews now use up bean stock, and home roasters can set when roasted coffee counts as running low.",
      "Quick entry lets you choose and order the fields you fill in, for each brewer or recipe, and shows the extraction yield on its TDS and Brix steps.",
      "A recipe can be marked as a variant of another, and Repeat a brew's picker filters by brewer, recipe and bean.",
      "Insights → Beans has a Flavors by bean chart with each coffee's most logged flavors.",
      "You can give the AI chat a name, and photos you send in a chat are saved with their messages.",
      "Suggest parameters picks a better starting grind, and Use these values now fills in the grind too.",
      "Settings → Account can export your own settings to a file and import them again, and workspace backups now keep each member's charts, layout and research settings.",
      "Green coffee has a received date.",
      "The brew page's timer button now says what it opens: Open timer, Open shot timer or Open stopwatch.",
      "This card and a new Settings → What's new page show what changed after each update.",
      "Fixes: stuck AI requests now fail and give back their budget, the screen stays awake when you return to a brew, and dates follow your device's time zone.",
    ],
  },
];

// What a person hasn't seen, from their whatsNewSeen marker, and the marker
// to save without showing anything (null = keep it). Newer is decided by
// position in the file only, never by comparing versions (WHATS-NEW-9 to -12).
export function unseenEntries(
  marker: string | undefined,
  notes: readonly WhatsNewEntry[] = WHATS_NEW,
): { entries: readonly WhatsNewEntry[]; save: string | null } {
  if (marker === "") return { entries: notes, save: null };
  // No marker: the newest entry only, until dismissed (an empty file saves '').
  if (marker === undefined) return notes.length ? { entries: notes.slice(0, 1), save: null } : { entries: [], save: "" };
  const seen = notes.findIndex((e) => e.version === marker);
  if (seen === -1) return { entries: [], save: notes[0]?.version ?? "" };
  return { entries: notes.slice(0, seen), save: null };
}
