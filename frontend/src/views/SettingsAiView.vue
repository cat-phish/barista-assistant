<script setup lang="ts">
// Settings → AI, for everyone in the workspace; owners change it, everyone
// else sees it:
//  - the workspace's own key and models (docs/api/workspaces.md §2d), for
//    owners;
//  - automatic analysis (docs/api/analysis.md §8): on or off, how long
//    after saving, and a daily cap;
//  - which earlier brews "Suggest parameters" sends by default (§8b);
//  - what a bean's "Suggest with AI" starts with (§8e);
//  - looking beans and grinders up on the web (workspaces.md §2);
//  - which details the AI gets (docs/api/llm-contract.md §9, "What the AI sees").
import { computed, onMounted, ref, watch } from 'vue';
import { errorMessage } from '../api/client';
import { AUTO_ANALYZE_DELAYS, MAX_CHAT_ATTACHMENTS, MAX_REVIEW_BREWS, MAX_SUGGEST_BREWS, SUGGEST_ALTERNATIVES, SUGGEST_SOURCES, type AlternativeKind, type AutoAnalyzeDelay, type Brewer, type LabelWebContext, type SuggestSource, type WorkspaceSettings } from '../api/types';
import { brewersApi } from '../api/brewers';
import { workspacesApi, type AiConfig } from '../api/workspaces';
import type { AiFeature } from '../api/server';
import AiKeyForm, { type AiKeyValues } from '../components/AiKeyForm.vue';
import { refreshAiAvailable } from '../composables/useAiAvailable';
import SettingsLayout from '../components/SettingsLayout.vue';
import { usePreferences } from '../composables/usePreferences';
import { AI_GROUPS, aiDetailsFor, type AiDetail, type AiGroup } from '../lib/aiDetails';
import { ALTERNATIVE_LABELS, SUGGEST_SOURCE_LABELS } from '../lib/suggest';
import { useWorkspaceStore } from '../stores/workspace';

const workspaces = useWorkspaceStore();
const { aiHidden, settings } = usePreferences();
// The web search's search_context_size (docs/api/bean-label.md §4d).
const WEB_CONTEXTS: Record<LabelWebContext, string> = { low: 'Low: quickest, cheapest', medium: 'Medium', high: 'High: most thorough' };
const isOwner = computed(() => workspaces.current?.role === 'owner');
const saving = ref(false);
const error = ref('');
type Section = AiGroup | 'auto' | 'suggest' | 'reviews' | 'labels' | 'web' | 'preferences';
const activeSection = ref<Section | null>(null); // the section last changed
const saved = ref(false);
const GROUPS = Object.keys(AI_GROUPS) as AiGroup[];

// Older stored settings may lack them until the API fills in defaults.
const autoOn = computed(() => settings.value.autoAnalyze ?? false);
const delay = computed(() => settings.value.autoAnalyzeDelayMinutes ?? 10);
const cap = computed(() => settings.value.autoAnalyzeDailyCap ?? null);
const MAX_CAP = 500;
const capDraft = ref('');
watch(cap, (c) => (capDraft.value = String(c ?? 20)), { immediate: true });
const capInvalid = computed(() => {
  const n = Number(capDraft.value);
  return !Number.isInteger(n) || n < 1 || n > MAX_CAP;
});

// Chat: how many brews, beans and recipes a message attaches and a reply is sent.
const attachMax = computed(() => settings.value.chatMaxAttachments ?? 50);
const attachDraft = ref('');
watch(attachMax, (n) => (attachDraft.value = String(n)), { immediate: true });
const attachInvalid = computed(() => {
  const n = Number(attachDraft.value);
  return !Number.isInteger(n) || n < 1 || n > MAX_CHAT_ATTACHMENTS;
});
function saveAttachMax(): void {
  if (!attachInvalid.value && Number(attachDraft.value) !== attachMax.value) void save({ chatMaxAttachments: Number(attachDraft.value) }, 'labels');
}

// Chat: how many brews a live period sends in detail (docs/api/chat.md §12, "Periods").
const PERIOD_BREWS_MIN = 10;
const PERIOD_BREWS_MAX = 300;
const periodMax = computed(() => settings.value.chatPeriodMaxBrews ?? 60);
const periodDraft = ref('');
watch(periodMax, (n) => (periodDraft.value = String(n)), { immediate: true });
const periodInvalid = computed(() => {
  const n = Number(periodDraft.value);
  return !Number.isInteger(n) || n < PERIOD_BREWS_MIN || n > PERIOD_BREWS_MAX;
});
function savePeriodMax(): void {
  if (!periodInvalid.value && Number(periodDraft.value) !== periodMax.value) void save({ chatPeriodMaxBrews: Number(periodDraft.value) }, 'labels');
}

// The workspace's own preferences for the AI (docs/api/auth.md §1d), one a line.
const MAX_WS_PREFERENCES = 20;
const MAX_PREFERENCE_TEXT = 200;
const wsPrefs = computed(() => settings.value.aiPreferences ?? []);
const wsPrefsDraft = ref('');
watch(wsPrefs, (lines) => (wsPrefsDraft.value = lines.join('\n')), { immediate: true });
const wsPrefLines = computed(() => wsPrefsDraft.value.split('\n').map((l) => l.trim()).filter(Boolean));
const wsPrefsInvalid = computed(() =>
  wsPrefLines.value.length > MAX_WS_PREFERENCES ? `Up to ${MAX_WS_PREFERENCES} lines.` : wsPrefLines.value.some((l) => l.length > MAX_PREFERENCE_TEXT) ? `Each line can be up to ${MAX_PREFERENCE_TEXT} characters.` : '',
);
function saveWsPrefs(): void {
  if (!wsPrefsInvalid.value && wsPrefLines.value.join('\n') !== wsPrefs.value.join('\n')) void save({ aiPreferences: wsPrefLines.value }, 'preferences');
}

// Who answers, and the workspace's own key.
const aiConfig = ref<AiConfig | null>(null);
const AI_SOURCES: Record<NonNullable<AiConfig['source']>, string> = { workspace: "this workspace's key", server: "the server's AI", env: "the server's AI" };
const aiSummary = computed(() => {
  const c = aiConfig.value;
  if (!c) return '';
  if (!c.source) return 'No AI is set up, so the AI features are hidden.';
  return `Using ${AI_SOURCES[c.source]}${c.model ? `, ${c.model}` : ''}.`;
});
const workspaceId = computed(() => workspaces.current?.id ?? '');
async function applyAiConfig(next: Promise<AiConfig>): Promise<void> {
  aiConfig.value = await next;
  await refreshAiAvailable(workspaceId.value);
}
const saveKey = ({ baseUrl: _serverOnly, ...values }: AiKeyValues) => applyAiConfig(workspacesApi.saveAiConfig(workspaceId.value, values));
const removeKey = () => applyAiConfig(workspacesApi.removeAiConfig(workspaceId.value));
const listModels = (feature?: AiFeature) => workspacesApi.aiModels(workspaceId.value, feature);
const testKey = (feature?: AiFeature) => workspacesApi.testAi(workspaceId.value, feature);

// Bean reviews: the active brewers to start with, or all of them. With
// unrated brews kept from the AI, rated only can't be turned off.
const brewers = ref<Brewer[]>([]);
onMounted(() => {
  const ws = workspaces.current?.id;
  if (ws) {
    workspacesApi
      .aiConfig(ws)
      .then((c) => (aiConfig.value = c))
      .catch((err) => (error.value = errorMessage(err)));
    brewersApi
      .list(ws)
      .then((r) => (brewers.value = r.brewers.filter((b) => b.archivedAt === null)))
      .catch(() => (brewers.value = [])); // "All brewers" still works
  }
});
const reviewBrewers = computed(() => settings.value.beanReviewBrewers);
const ratedLocked = computed(() => aiHidden.value.includes('unratedHistory'));
function setAllBrewers(all: boolean): void {
  void save({ beanReviewBrewers: all ? 'all' : brewers.value.map((b) => b.id) }, 'reviews');
}
function toggleReviewBrewer(id: string, on: boolean): void {
  const current = reviewBrewers.value === 'all' ? [] : reviewBrewers.value;
  void save({ beanReviewBrewers: on ? [...current, id] : current.filter((b) => b !== id) }, 'reviews');
}

async function save(changes: Partial<WorkspaceSettings>, section: Section): Promise<void> {
  const ws = workspaces.current?.id;
  if (!ws) return;
  saving.value = true;
  error.value = '';
  saved.value = false;
  activeSection.value = section;
  try {
    await workspacesApi.setSettings(ws, changes);
    await workspaces.load();
    saved.value = true;
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    saving.value = false;
  }
}

function setCapped(capped: boolean): void {
  if (capped && capInvalid.value) capDraft.value = '20';
  void save({ autoAnalyzeDailyCap: capped ? Number(capDraft.value) : null }, 'auto');
}
// What else Suggest parameters suggests, ticked to start with on the brew page.
const ALTERNATIVE_HINTS: Record<AlternativeKind, string> = {
  recipe: 'for this bean',
  brewer: 'for this bean',
  bean: 'in stock, for this recipe',
};
function toggleAlternative(kind: AlternativeKind, on: boolean): void {
  const now = settings.value.suggestAlternatives;
  void save({ suggestAlternatives: SUGGEST_ALTERNATIVES.filter((k) => (k === kind ? on : now.includes(k))) }, 'suggest');
}
function saveCap(): void {
  if (cap.value !== null && !capInvalid.value && Number(capDraft.value) !== cap.value) void save({ autoAnalyzeDailyCap: Number(capDraft.value) }, 'auto');
}

// Water figures only matter while the water itself is sent.
const disabled = (key: AiDetail) => key === 'waterMinerals' && aiHidden.value.includes('water');

function toggle(key: AiDetail, group: AiGroup, sent: boolean): void {
  const next = sent ? aiHidden.value.filter((k) => k !== key) : [...aiHidden.value, key];
  void save({ aiHidden: next }, group);
}
</script>

<template>
  <SettingsLayout title="AI">
    <section class="card stack" aria-labelledby="ai-key">
      <h2 id="ai-key">Model and key</h2>
      <p class="muted" aria-live="polite">{{ aiSummary }}</p>
      <AiKeyForm
        v-if="isOwner && aiConfig"
        id="workspace-ai"
        :saved="aiConfig.own"
        :can-save-keys="aiConfig.canSaveKeys"
        :save="saveKey"
        :remove="removeKey"
        :list-models="listModels"
        :test="testKey"
      />
    </section>

    <section class="card stack" aria-labelledby="ai-auto">
      <h2 id="ai-auto">Automatic analysis</h2>
      <p class="muted">
        Get an AI suggestion for every brew without asking. A rated brew is analyzed a little after it's saved, so a typo can still be fixed
        or a mistake deleted first; one saved to rate later is analyzed once it's rated.
      </p>
      <fieldset class="auto" :disabled="!isOwner || saving">
        <legend class="visually-hidden">Automatic analysis</legend>
        <label class="checkbox">
          <input type="checkbox" :checked="autoOn" @change="save({ autoAnalyze: ($event.target as HTMLInputElement).checked }, 'auto')" />
          Analyze every brew automatically
        </label>
        <template v-if="autoOn">
          <div class="field delay">
            <label for="auto-delay">Wait after saving</label>
            <select id="auto-delay" :value="delay" @change="save({ autoAnalyzeDelayMinutes: Number(($event.target as HTMLSelectElement).value) as AutoAnalyzeDelay }, 'auto')">
              <option v-for="m in AUTO_ANALYZE_DELAYS" :key="m" :value="m">{{ m === 0 ? 'No wait' : `${m} minutes` }}</option>
            </select>
          </div>
          <div class="caps" role="radiogroup" aria-label="Daily limit">
            <label class="checkbox">
              <input type="radio" name="auto-cap" :checked="cap === null" @change="setCapped(false)" />
              No daily limit
            </label>
            <label class="checkbox cap-line">
              <input type="radio" name="auto-cap" :checked="cap !== null" @change="setCapped(true)" />
              Up to
              <input
                v-model="capDraft"
                class="cap"
                type="number"
                inputmode="numeric"
                min="1"
                :max="MAX_CAP"
                aria-label="Automatic analyses a day"
                :aria-invalid="capInvalid"
                :disabled="cap === null"
                @change="saveCap"
              />
              a day
            </label>
            <p v-if="cap !== null && capInvalid" class="form-error small">A whole number from 1 to {{ MAX_CAP }}.</p>
            <p class="muted small">Counts automatic analyses in the last 24 hours. Asking for one yourself always works and doesn't count.</p>
          </div>
        </template>
      </fieldset>
      <p v-if="error && activeSection === 'auto'" class="form-error" role="alert">{{ error }}</p>
      <p v-if="saved && activeSection === 'auto'" class="muted small" aria-live="polite">Saved.</p>
    </section>

    <section class="card stack" aria-labelledby="ai-suggest">
      <h2 id="ai-suggest">Suggest parameters</h2>
      <p class="muted">
        On the brew page, “Suggest parameters” sends earlier brews to the AI, each with the suggestion it got, and fills in starting values
        for the brew you're making. It can also suggest another recipe, brewer or bean to try. Pick what it starts with; anyone brewing can
        change it each time.
      </p>
      <fieldset class="suggest" :disabled="!isOwner || saving">
        <legend class="visually-hidden">Suggest parameters defaults</legend>
        <div class="field">
          <label for="suggest-source">Compare with</label>
          <select id="suggest-source" :value="settings.suggestSource" @change="save({ suggestSource: ($event.target as HTMLSelectElement).value as SuggestSource }, 'suggest')">
            <option v-for="src in SUGGEST_SOURCES" :key="src" :value="src">{{ SUGGEST_SOURCE_LABELS[src] }}</option>
          </select>
        </div>
        <div class="field">
          <label for="suggest-max">Up to</label>
          <select id="suggest-max" :value="settings.suggestMaxBrews" @change="save({ suggestMaxBrews: Number(($event.target as HTMLSelectElement).value) }, 'suggest')">
            <option v-for="n in MAX_SUGGEST_BREWS" :key="n" :value="n">{{ n }} {{ n === 1 ? 'brew' : 'brews' }}</option>
          </select>
        </div>
      </fieldset>
      <fieldset class="suggest-alts" :disabled="!isOwner || saving">
        <legend>Also suggest, by default</legend>
        <label v-for="k in SUGGEST_ALTERNATIVES" :key="k" class="checkbox detail-choice">
          <input type="checkbox" :checked="settings.suggestAlternatives.includes(k)" @change="toggleAlternative(k, ($event.target as HTMLInputElement).checked)" />
          <span>
            {{ ALTERNATIVE_LABELS[k] }}
            <span class="muted small hint">{{ ALTERNATIVE_HINTS[k] }}</span>
          </span>
        </label>
      </fieldset>
      <p v-if="error && activeSection === 'suggest'" class="form-error" role="alert">{{ error }}</p>
      <p v-if="saved && activeSection === 'suggest'" class="muted small" aria-live="polite">Saved.</p>
    </section>

    <section class="card stack" aria-labelledby="ai-reviews">
      <h2 id="ai-reviews">Bean reviews</h2>
      <p class="muted">
        On the bean form, “Suggest with AI” sends a bean's brews to the AI, which drafts its Review and suggests a rating. Nothing is saved until
        you save the bean. Pick what it starts with; anyone editing the bean can change it each time.
      </p>
      <label class="checkbox">
        <input type="checkbox" :checked="settings.beanReviews" :disabled="!isOwner || saving" @change="save({ beanReviews: ($event.target as HTMLInputElement).checked }, 'reviews')" />
        Write bean reviews with AI
      </label>
      <fieldset class="stack review-defaults" :disabled="!isOwner || saving || !settings.beanReviews">
        <legend class="visually-hidden">Bean review defaults</legend>
        <div class="field">
          <label for="review-max">Up to</label>
          <select id="review-max" :value="settings.beanReviewMaxBrews" @change="save({ beanReviewMaxBrews: Number(($event.target as HTMLSelectElement).value) }, 'reviews')">
            <option v-for="n in MAX_REVIEW_BREWS" :key="n" :value="n">{{ n }} {{ n === 1 ? 'brew' : 'brews' }}</option>
          </select>
        </div>
        <label class="checkbox">
          <input type="checkbox" :checked="settings.beanReviewRatedOnly || ratedLocked" :disabled="ratedLocked" @change="save({ beanReviewRatedOnly: ($event.target as HTMLInputElement).checked }, 'reviews')" />
          Rated brews only
        </label>
        <p v-if="ratedLocked" class="muted small">Unrated brews are kept from the AI below.</p>
        <label class="checkbox">
          <input type="checkbox" :checked="reviewBrewers === 'all'" @change="setAllBrewers(($event.target as HTMLInputElement).checked)" />
          All brewers
        </label>
        <template v-if="reviewBrewers !== 'all'">
          <label v-for="b in brewers" :key="b.id" class="checkbox detail-choice">
            <input type="checkbox" :checked="reviewBrewers.includes(b.id)" @change="toggleReviewBrewer(b.id, ($event.target as HTMLInputElement).checked)" />
            {{ b.name }}
          </label>
        </template>
      </fieldset>
      <p v-if="error && activeSection === 'reviews'" class="form-error" role="alert">{{ error }}</p>
      <p v-if="saved && activeSection === 'reviews'" class="muted small" aria-live="polite">Saved.</p>
    </section>

    <section class="card stack" aria-labelledby="ai-labels">
      <h2 id="ai-chat">Chat</h2>
      <p class="muted">The Chat tab in Insights: people ask the AI their own questions, attaching brews, beans, recipes and photos. Chats are private to each person. What's attached is sent in full: the details hidden on this page are only kept from analyses and suggestions. Owners can turn chat off for one person under Members.</p>
      <label class="checkbox">
        <input type="checkbox" :checked="settings.aiChat" :disabled="!isOwner || saving" @change="save({ aiChat: ($event.target as HTMLInputElement).checked }, 'labels')" />
        Offer AI chat in this workspace
      </label>
      <div class="field">
        <label class="checkbox cap-line" for="chat-attach-max">
          Attach up to
          <input
            id="chat-attach-max"
            v-model="attachDraft"
            class="cap"
            type="number"
            inputmode="numeric"
            min="1"
            :max="MAX_CHAT_ATTACHMENTS"
            :aria-invalid="attachInvalid"
            :disabled="!isOwner || saving || !settings.aiChat"
            @change="saveAttachMax"
          />
          brews, beans and recipes
        </label>
        <p v-if="attachInvalid" class="form-error small">A whole number from 1 to {{ MAX_CHAT_ATTACHMENTS }}.</p>
        <p class="muted small">In one message, and sent with each reply across the chat (the latest ones). More gives the AI more to go on, but each reply costs more and takes longer to start.</p>
      </div>
      <div class="field">
        <label class="checkbox cap-line" for="chat-period-max">
          A live period sends up to
          <input
            id="chat-period-max"
            v-model="periodDraft"
            class="cap"
            type="number"
            inputmode="numeric"
            :min="PERIOD_BREWS_MIN"
            :max="PERIOD_BREWS_MAX"
            :aria-invalid="periodInvalid"
            :disabled="!isOwner || saving || !settings.aiChat"
            @change="savePeriodMax"
          />
          brews in detail
        </label>
        <p v-if="periodInvalid" class="form-error small">A whole number from {{ PERIOD_BREWS_MIN }} to {{ PERIOD_BREWS_MAX }}.</p>
        <p class="muted small">A live period (attached from the Brews filters) counts as one attachment and is read again for each reply. Its figures cover every brew in it; this many of the newest go in detail. Each brew adds about 190 tokens to every reply. People can set a lower number for themselves under AI chats.</p>
      </div>
      <h2 id="ai-labels">Bean labels</h2>
      <p class="muted">
        On the bean form, “Fill in from a photo” sends photos of the bag's label to the AI provider, which reads it: roaster, coffee, origin,
        process, roast and so on. Empty fields are filled in and the rest get a suggestion; nothing is saved until you save the bean. The photos
        are only read, not kept, and nothing is sent unless someone takes or picks one there.
      </p>
      <label class="checkbox">
        <input type="checkbox" :checked="settings.readLabels" :disabled="!isOwner || saving" @change="save({ readLabels: ($event.target as HTMLInputElement).checked }, 'labels')" />
        Read bean labels from photos
      </label>
      <p v-if="error && activeSection === 'labels'" class="form-error" role="alert">{{ error }}</p>
      <p v-if="saved && activeSection === 'labels'" class="muted small" aria-live="polite">Saved.</p>
    </section>

    <section class="card stack" aria-labelledby="ai-web">
      <h2 id="ai-web">Web lookups</h2>
      <p class="muted">
        Beans and grinders can be looked up on the web, only when someone asks for it. What a bean's label or form says (not the photos), or a
        grinder's name and burrs, goes to a web search. It takes longer and costs more; what it finds is only suggested, with a link to the page.
      </p>
      <label class="checkbox detail-choice">
        <input type="checkbox" :checked="settings.labelWebLookup" :disabled="!isOwner || saving" @change="save({ labelWebLookup: ($event.target as HTMLInputElement).checked }, 'web')" />
        <span>
          Allow web lookups
          <span class="muted small web-hint">
            Adds “Look up this grinder” to a grinder's page, and “Look it up on the web” to the bean form's label card (when reading labels is on).
          </span>
        </span>
      </label>
      <div v-if="settings.labelWebLookup" class="field web-context">
        <label for="web-context">How much of each page to read</label>
        <select
          id="web-context"
          :value="settings.labelWebContext"
          :disabled="!isOwner || saving"
          aria-describedby="web-context-hint"
          @change="save({ labelWebContext: ($event.target as HTMLSelectElement).value as LabelWebContext }, 'web')"
        >
          <option v-for="(c, key) in WEB_CONTEXTS" :key="key" :value="key">{{ c }}</option>
        </select>
        <span id="web-context-hint" class="hint">
          More finds details deeper in a page (altitude, grind settings) but costs more and takes longer. High is the default.
        </span>
      </div>
      <p v-if="error && activeSection === 'web'" class="form-error" role="alert">{{ error }}</p>
      <p v-if="saved && activeSection === 'web'" class="muted small" aria-live="polite">Saved.</p>
    </section>

    <h2 class="what">What the AI sees</h2>
    <p class="muted">
      What the AI gets when it analyzes a brew in {{ workspaces.current?.name }}. Switching a detail off leaves it out of what's sent, and the AI
      won't base advice on it; what's recorded is kept. The bean and roaster names, roast date, dose, water and yield weights, time, grind setting,
      rating and tasting notes are always sent.
    </p>

    <section v-for="group in GROUPS" :key="group" class="card stack" :aria-labelledby="`ai-${group}`">
      <h2 :id="`ai-${group}`">{{ AI_GROUPS[group] }}</h2>
      <fieldset class="details" :disabled="!isOwner || saving">
        <legend class="visually-hidden">{{ AI_GROUPS[group] }}: details sent to the AI</legend>
        <label v-for="d in aiDetailsFor(group)" :key="d.key" class="checkbox detail-choice">
          <input
            type="checkbox"
            :checked="!aiHidden.includes(d.key) && !disabled(d.key)"
            :disabled="disabled(d.key)"
            @change="toggle(d.key, group, ($event.target as HTMLInputElement).checked)"
          />
          <span>
            {{ d.label }}
            <span v-if="d.hint" class="muted small hint">{{ d.hint }}</span>
          </span>
        </label>
      </fieldset>
      <p v-if="error && activeSection === group" class="form-error" role="alert">{{ error }}</p>
      <p v-if="saved && activeSection === group" class="muted small" aria-live="polite">Saved.</p>
    </section>
    <section class="card stack" aria-labelledby="ai-preferences">
      <h2 id="ai-preferences">Workspace preferences</h2>
      <p class="muted">
        Lines sent with every analysis and suggestion in this workspace, one a line, like “We only have a 1.2 L kettle”. Each person's own
        learned preferences (Settings → Learned preferences) win where they disagree.
      </p>
      <label for="ws-preferences" class="visually-hidden">Workspace preferences, one a line</label>
      <textarea id="ws-preferences" v-model="wsPrefsDraft" rows="4" :disabled="!isOwner || saving" @blur="saveWsPrefs" />
      <p v-if="wsPrefsInvalid" class="form-error" role="alert">{{ wsPrefsInvalid }}</p>
      <p v-if="error && activeSection === 'preferences'" class="form-error" role="alert">{{ error }}</p>
      <p v-if="saved && activeSection === 'preferences'" class="muted small" aria-live="polite">Saved.</p>
    </section>
    <section class="card stack" aria-labelledby="ai-research">
      <h2 id="ai-research">Research</h2>
      <p class="muted">
        The research findings the analyses and suggestions build on: each on, off or only as an experiment, the workspace's defaults and
        everyone's own choice above them, and research people add themselves.
        <RouterLink :to="{ name: 'settings-research' }">Research settings</RouterLink>
      </p>
    </section>
    <p v-if="!isOwner" class="muted small">Only owners can change these.</p>
  </SettingsLayout>
</template>

<style scoped>
#ws-preferences {
  width: 100%;
}
.web-hint {
  display: block;
}
.web-context {
  max-width: 20rem;
}
.review-defaults {
  border: 0;
  margin: 0;
  padding: 0;
  min-width: 0;
}
.suggest-alts {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  border: none;
  padding: 0;
  margin: 0;
}
h2 {
  font-size: 1.15rem;
}
p {
  margin: 0;
}
.details {
  border: 0;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(14rem, 1fr));
  gap: var(--space-2) var(--space-3);
}
.detail-choice {
  align-items: flex-start;
}
.detail-choice > span {
  display: flex;
  flex-direction: column;
}
.hint {
  font-weight: 400;
}
.suggest {
  border: 0;
  margin: 0;
  padding: 0;
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3);
}
.suggest .field {
  flex: 1 1 12rem;
}
.auto {
  border: 0;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}
.delay {
  max-width: 14rem;
}
.caps {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}
.cap-line {
  flex-wrap: wrap;
  align-items: center;
}
.cap {
  width: 5rem;
}
.what {
  margin-top: var(--space-2);
}
</style>
