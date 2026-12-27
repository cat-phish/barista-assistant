<script setup lang="ts">
// Settings → Account: export your own settings as a file and import one
// (docs/api/auth.md §1 "Account settings", F-SETTINGS-BACKUP). Each ticked
// section replaces yours. Chat limits that would delete chats ask for
// "I understand" first (CLAUDE.md rule 7).
import { computed, ref } from 'vue';
import { authApi } from '../api/auth';
import { chatSettingsApi } from '../api/chats';
import { errorMessage } from '../api/client';
import { accountFileName, fileChatLimits, readAccountFile, SECTION_LABELS, type AccountFile, type AccountSection } from '../lib/accountSettings';
import { saveJson } from '../lib/backup';
import { localDateInput } from '../lib/format';
import { useAuthStore } from '../stores/auth';
import ConfirmDialog from './ConfirmDialog.vue';

const auth = useAuthStore();

const exporting = ref(false);
const exportError = ref('');
async function exportSettings(): Promise<void> {
  exporting.value = true;
  exportError.value = '';
  try {
    const file = await authApi.exportSettings();
    saveJson(accountFileName(auth.user ?? { name: null, email: '' }, localDateInput()), file);
  } catch (err) {
    exportError.value = errorMessage(err);
  } finally {
    exporting.value = false;
  }
}

const importing = ref(false); // the dialog is open
const file = ref<AccountFile | null>(null);
const sections = ref<AccountSection[]>([]); // in the file
const ticked = ref<AccountSection[]>([]);
const fileError = ref('');
const busy = ref(false);
const error = ref('');
const imported = ref(false);
// What the hourly cleanup would delete under the file's chat limits.
const wouldDelete = ref<{ chats: number; pinned: number } | null>(null);
const previewError = ref('');
const understood = ref(false);
const fileInput = ref<HTMLInputElement | null>(null);
let picks = 0; // a later pick wins over a slower earlier one

function openImport(): void {
  // The dialog stays mounted, so picking the same file again must still fire change.
  if (fileInput.value) fileInput.value.value = '';
  file.value = null;
  sections.value = ticked.value = [];
  fileError.value = error.value = previewError.value = '';
  wouldDelete.value = null;
  understood.value = false;
  imported.value = false;
  importing.value = true;
}

async function pick(event: Event): Promise<void> {
  const chosen = (event.target as HTMLInputElement).files?.[0];
  const run = ++picks;
  file.value = null;
  fileError.value = error.value = previewError.value = '';
  wouldDelete.value = null;
  understood.value = false;
  if (!chosen) return;
  const read = readAccountFile(await chosen.text());
  if (run !== picks) return;
  if (!read.ok) {
    fileError.value = read.error;
    return;
  }
  file.value = read.file;
  sections.value = read.sections;
  ticked.value = [...read.sections];
  if (!read.sections.includes('chatLimits')) return;
  try {
    const preview = await chatSettingsApi.preview(fileChatLimits(read.file));
    if (run === picks) wouldDelete.value = preview;
  } catch (err) {
    if (run === picks) previewError.value = errorMessage(err);
  }
}

const deletesChats = computed(() => ticked.value.includes('chatLimits') && (wouldDelete.value?.chats ?? 0) > 0);
const deletingText = computed(() => {
  const d = wouldDelete.value;
  if (!d) return '';
  const chats = d.chats === 1 ? '1 of your chats' : `${d.chats} of your chats`;
  return `These chat limits delete ${chats} for good at the next hourly cleanup${d.pinned ? ` (${d.pinned} pinned, over the size limit)` : ''}, in all your workspaces. To keep a copy, export them first, or untick Chat limits.`;
});
// Ticked chat limits wait for the preview: until it's back (or if it failed) we can't tell whether they delete chats.
const previewMissing = computed(() => ticked.value.includes('chatLimits') && !wouldDelete.value);
const ready = computed(() => !!file.value && ticked.value.length > 0 && !busy.value && !previewMissing.value && (!deletesChats.value || understood.value));

const hasChannels = computed(() => {
  const channels = file.value?.notificationChannels;
  return ticked.value.includes('notificationChannels') && Array.isArray(channels) && channels.length > 0;
});

async function importSettings(): Promise<void> {
  if (!file.value || !ready.value) return;
  busy.value = true;
  error.value = '';
  try {
    await authApi.importSettings(file.value, ticked.value);
    await auth.fetchMe(); // preferences changed
    imported.value = true;
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <section class="card stack" aria-labelledby="account-settings-file">
    <h2 id="account-settings-file">Your settings</h2>
    <p class="muted small">
      A file of your own settings (preferences, AI prompt, learned preferences, research, chat limits and notification channels), to move them to
      another server or keep a copy. Tokens and webhook URLs are left out.
    </p>
    <p v-if="exportError" class="form-error" role="alert">{{ exportError }}</p>
    <div class="actions">
      <button class="btn btn-primary" type="button" :disabled="exporting" @click="exportSettings">{{ exporting ? 'Preparing…' : 'Export account settings' }}</button>
      <button class="btn btn-secondary" type="button" @click="openImport">Import account settings</button>
    </div>
  </section>

  <ConfirmDialog :open="importing" title="Import account settings" @cancel="importing = false">
    <p v-if="imported" role="status">
      Imported.
      <template v-if="hasChannels">Notification channels come back turned off: re-enter each token or URL under Settings → Notifications, then turn it on.</template>
    </p>
    <form v-else id="import-account" class="stack" novalidate @submit.prevent="importSettings">
      <div class="field">
        <label for="account-file">Account settings file</label>
        <input id="account-file" ref="fileInput" type="file" accept="application/json,.json" @change="pick" />
        <span v-if="fileError" class="field-error" role="alert">{{ fileError }}</span>
      </div>
      <fieldset v-if="file" class="stack">
        <legend>Replace these with the file's</legend>
        <label v-for="s in sections" :key="s" class="checkbox">
          <input v-model="ticked" type="checkbox" :value="s" />
          {{ SECTION_LABELS[s] }}
        </label>
      </fieldset>
      <p v-if="file && ticked.includes('chatLimits') && previewError" class="form-error" role="alert">{{ previewError }} Untick Chat limits to import the rest.</p>
      <template v-if="deletesChats">
        <p class="warning" role="alert">{{ deletingText }}</p>
        <label class="checkbox">
          <input v-model="understood" type="checkbox" />
          I understand
        </label>
      </template>
      <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    </form>
    <template #actions>
      <template v-if="!imported">
        <button class="btn" :class="deletesChats ? 'btn-danger' : 'btn-primary'" type="submit" form="import-account" :disabled="!ready">
          {{ busy ? 'Importing…' : deletesChats ? 'Import and delete' : 'Import' }}
        </button>
        <button class="btn btn-secondary" type="button" @click="importing = false">Cancel</button>
      </template>
      <button v-else class="btn btn-primary" type="button" @click="importing = false">Done</button>
    </template>
  </ConfirmDialog>
</template>

<style scoped>
h2 {
  font-size: 1.15rem;
}
p {
  margin: 0;
}
.actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3);
}
fieldset {
  border: 0;
  margin: 0;
  padding: 0;
}
legend {
  font-weight: 600;
  margin-bottom: var(--space-1);
}
.warning {
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius);
  background: var(--danger-tint);
  color: var(--danger);
}
</style>
