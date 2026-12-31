import { computed } from 'vue';
import type { UserPreferences, WorkspaceSettings } from '../api/types';
import { useAuthStore } from '../stores/auth';
import { useWorkspaceStore } from '../stores/workspace';
import { DEFAULT_BEAN_CARRY } from '../lib/beanCarry';

// The defaults match the API's (DEFAULT_PREFERENCES / DEFAULT_WORKSPACE_SETTINGS
// in @barista/shared), for the moment before /me or the workspace has loaded.
export const DEFAULT_PREFERENCES: UserPreferences = {
  volumeUnit: 'fl_oz',
  showBothVolumes: false,
  altitudeUnit: 'm',
  temperatureUnit: 'c',
  theme: 'system',
  rateReminders: true,
  rateReminderMinutes: 15,
  rateLaterDefault: false,
  repeatKeeps: ['bean', 'recipe', 'size', 'doseWater', 'temp', 'grinder', 'grind', 'waterProfile', 'dilution', 'window', 'forWho'],
  repeatButtonsBy: 'made',
  rememberSetup: ['what', 'brewer', 'recipe', 'bean', 'grinder', 'grind'],
  startDelays: {},
  nudgeButtons: ['dose', 'water'],
  quickEntry: { fields: [], nudges: ['water', 'yield'], brewers: {}, recipes: {} },
  steepReminders: true,
  restReminders: true,
  restReminderRepeatDays: null,
  restingInBrewPickerDefault: true,
  greenStockAlerts: true,
  showGreenStock: false,
  weekStartsOn: 1,
  recapBanners: { weekly: true, monthly: true, yearly: true, yearInCoffee: true },
  recapBannerDays: 3,
  recapPushes: { weekly: true, monthly: true, yearly: true, yearInCoffee: true },
  recapNotifyTime: '08:00',
  timeZone: null,
  recapAutoSummaries: { weekly: false, monthly: false, yearly: false, yearInCoffee: false },
  recapSeen: {},
  yearMusic: false,
  learnAboutMe: true,
  chatName: null,
  easyMode: false,
  easyEspressoBy: 'weight',
};
export const DEFAULT_WORKSPACE_SETTINGS: WorkspaceSettings = { recipeRoastLevel: 'light', roastScale: 'names', ratingStep: 'half', hiddenFields: [], aiHidden: [], aiPreferences: [], autoAnalyze: false, autoAnalyzeDelayMinutes: 10, autoAnalyzeDailyCap: null, suggestSource: 'auto', suggestMaxBrews: 5, suggestAlternatives: [], beanReviews: true, beanReviewMaxBrews: 10, beanReviewRatedOnly: true, beanReviewBrewers: 'all', aiChat: true, chatMaxAttachments: 50, chatPeriodMaxBrews: 60, readLabels: true, labelWebLookup: false, labelWebContext: 'high', homeRoasting: false, homeRoasterName: 'Home roast', restDays: { filter: 7, espresso: 14, omni: 10 }, defaultContainers: {}, roastedLowStockGrams: null, batchAddBeans: false, yearInCoffeeForViewers: true, beanCarryOver: DEFAULT_BEAN_CARRY, timeZone: null };

// The signed-in person's display units and the current workspace's settings.
export function usePreferences() {
  const auth = useAuthStore();
  const workspaces = useWorkspaceStore();
  const prefs = computed(() => auth.user?.preferences ?? DEFAULT_PREFERENCES);
  const settings = computed(() => workspaces.current?.settings ?? DEFAULT_WORKSPACE_SETTINGS);
  return {
    prefs,
    settings,
    temperatureUnit: computed(() => prefs.value.temperatureUnit),
    altitudeUnit: computed(() => prefs.value.altitudeUnit),
    recipeRoastLevel: computed(() => settings.value.recipeRoastLevel),
    roastScale: computed(() => settings.value.roastScale),
    ratingStep: computed(() => settings.value.ratingStep ?? 'half'),
    // Older stored settings may lack it until the API fills in defaults.
    hiddenFields: computed(() => settings.value.hiddenFields ?? []),
    aiHidden: computed(() => settings.value.aiHidden ?? []),
  };
}
