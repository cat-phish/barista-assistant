<script setup lang="ts">
// Insights → Experiments (docs/api/experiments.md §6d): the runs (yours, or
// everyone's with Only mine off), and the templates to start one from: the
// built-in ones from the research, and the workspace's own; then the
// results across finished runs.
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { errorMessage } from '../../api/client';
import { experimentsApi, experimentTemplatesApi } from '../../api/experiments';
import { membersApi } from '../../api/members';
import type { BuiltInTemplate, Experiment, ExperimentTemplate, TemplateResult } from '../../api/types';
import ExperimentResults from '../../components/ExperimentResults.vue';
import { EVIDENCE_LABELS, MODE_LABELS, VARIABLE_LABELS } from '../../lib/experiments';
import { useAiAvailable } from '../../composables/useAiAvailable';
import { useAuthStore } from '../../stores/auth';
import { useWorkspaceStore } from '../../stores/workspace';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const workspaces = useWorkspaceStore();
const aiAvailable = useAiAvailable(); // the AI half of the intro only with a model (CLAUDE.md rule 14)

// Only mine: on by default, in the URL only when off (CLAUDE.md rule 13).
const mine = computed({
  get: () => route.query.mine !== '0',
  set: (on: boolean) => {
    const { mine: _mine, ...rest } = route.query;
    void router.replace({ query: on ? rest : { ...rest, mine: '0' } });
  },
});

const experiments = ref<Experiment[]>([]);
const results = ref<TemplateResult[]>([]);
const builtIn = ref<BuiltInTemplate[]>([]);
const templates = ref<ExperimentTemplate[]>([]);
const names = ref(new Map<string, string>());
const loading = ref(true);
const error = ref('');

async function load(): Promise<void> {
  const ws = workspaces.current?.id;
  if (!ws) return;
  loading.value = true;
  error.value = '';
  try {
    const [e, t, r] = await Promise.all([experimentsApi.list(ws, mine.value), experimentTemplatesApi.list(ws), experimentsApi.results(ws, mine.value)]);
    experiments.value = e.experiments;
    results.value = r.results;
    builtIn.value = t.builtIn;
    templates.value = t.templates.filter((x) => !x.archivedAt);
    if (!mine.value && names.value.size === 0) {
      const { members } = await membersApi.list(ws).catch(() => ({ members: [] }));
      names.value = new Map(members.map((m) => [m.userId, m.name ?? m.email]));
    }
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}
watch(mine, () => void load(), { immediate: true });

const running = computed(() => experiments.value.filter((e) => e.status === 'open'));
const finished = computed(() => experiments.value.filter((e) => e.status === 'concluded'));
const abandoned = computed(() => experiments.value.filter((e) => e.status === 'abandoned'));
const preferred = (e: Experiment) => e.options.find((o) => o.key === e.preferredOption)?.label ?? null;
const who = (e: Experiment) => (e.userId === auth.user?.id ? '' : (names.value.get(e.userId ?? '') ?? 'a former member'));
const optionsText = (t: { options: Array<{ label: string }> }) => t.options.map((o) => o.label).join(' vs ');
</script>

<template>
  <section class="stack">
    <div class="head">
      <label class="checkbox">
        <input v-model="mine" type="checkbox" />
        Only mine
      </label>
      <RouterLink v-if="workspaces.canEdit" class="btn btn-primary" :to="{ name: 'experiment-new' }">Start an experiment</RouterLink>
    </div>
    <p class="muted small">
      Experiments are where you find out how specific parameters affect what you taste in your coffee. Findings are collected<template v-if="aiAvailable">, and can also be analyzed with AI and added to your learned preferences if you like</template>.
    </p>
    <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    <p v-else-if="loading && !experiments.length" class="muted" aria-live="polite">Loading experiments…</p>

    <template v-for="group in [{ title: 'Running', list: running }, { title: 'Finished', list: finished }, { title: 'Abandoned', list: abandoned }]" :key="group.title">
      <div v-if="group.list.length" class="stack">
        <h2>{{ group.title }}</h2>
        <ul class="runs">
          <li v-for="e in group.list" :key="e.id">
            <RouterLink class="card run" :to="{ name: 'experiment', params: { id: e.id } }">
              <strong>{{ e.name }}</strong>
              <span class="muted small">
                {{ e.bean ? `${e.bean.roasterName} ${e.bean.beanName}` : 'Bean deleted' }}{{ e.brewer ? ` · ${e.brewer.name}` : '' }} · {{ MODE_LABELS[e.mode] }}{{ e.blind ? ', blind' : '' }} ·
                {{ e.brewCount }} {{ e.brewCount === 1 ? 'cup' : 'cups' }}<template v-if="who(e)"> · by {{ who(e) }}</template>
              </span>
              <span class="small">{{ optionsText(e) }}<template v-if="e.status === 'concluded'"> · <strong>{{ preferred(e) ? `Preferred ${preferred(e)}` : 'No preference' }}</strong></template></span>
            </RouterLink>
          </li>
        </ul>
      </div>
    </template>
    <ExperimentResults v-if="results.length" :results="results" />
    <p v-if="!loading && !error && !experiments.length" class="muted">{{ mine ? 'No experiments of yours yet.' : 'No experiments yet.' }}</p>

    <h2>What you can test</h2>
    <ul class="templates">
      <li v-for="t in builtIn" :key="t.key" class="card stack template">
        <div class="title">
          <strong>{{ t.name }}</strong>
          <span class="badge" :class="t.evidence">{{ EVIDENCE_LABELS[t.evidence] }}</span>
        </div>
        <span class="small">{{ optionsText(t) }}</span>
        <span class="muted small">{{ t.expect }}</span>
        <RouterLink v-if="workspaces.canEdit" class="btn btn-secondary start" :to="{ name: 'experiment-new', query: { template: t.key } }">Start</RouterLink>
      </li>
      <li v-for="t in templates" :key="t.id" class="card stack template">
        <div class="title">
          <strong>{{ t.name }}</strong>
          <span class="badge">Yours · {{ VARIABLE_LABELS[t.variable] }}</span>
        </div>
        <span class="small">{{ t.options.map((o) => o.label).join(' vs ') }}</span>
        <span v-if="t.notes" class="muted small">{{ t.notes }}</span>
        <div v-if="workspaces.canEdit" class="buttons">
          <RouterLink class="btn btn-secondary" :to="{ name: 'experiment-new', query: { templateId: t.id } }">Start</RouterLink>
          <RouterLink class="btn-link" :to="{ name: 'experiment-template-edit', params: { id: t.id } }">Edit</RouterLink>
        </div>
      </li>
    </ul>
    <RouterLink v-if="workspaces.canEdit" class="btn btn-secondary new-template" :to="{ name: 'experiment-template-new' }">New template</RouterLink>
  </section>
</template>

<style scoped>
.head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: var(--space-2);
  flex-wrap: wrap;
}
h2 {
  margin: 0;
}
.runs,
.templates {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: var(--space-2);
}
.templates {
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 18rem), 1fr));
}
.run {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  color: inherit;
  text-decoration: none;
}
.title {
  display: flex;
  justify-content: space-between;
  gap: var(--space-2);
  align-items: baseline;
}
.template .start,
.new-template {
  align-self: flex-start;
}
.buttons {
  display: flex;
  gap: var(--space-2);
  align-items: center;
}
.small {
  font-size: 0.85rem;
}
</style>
