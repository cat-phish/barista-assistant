<script setup lang="ts">
// Settings → AI chats (docs/api/chat.md §12): how much of your chat history
// to keep, never past the server's limits, and purging it.
import { computed, onMounted, ref } from 'vue';
import { chatsApi, chatSettingsApi, type ChatLimits, type ChatSettings } from '../api/chats';
import { errorMessage } from '../api/client';
import ChatLimitsFields from '../components/ChatLimitsFields.vue';
import ChatPurgeCard from '../components/ChatPurgeCard.vue';
import ConfirmDialog from '../components/ConfirmDialog.vue';
import SettingsLayout from '../components/SettingsLayout.vue';
import { saveBlob } from '../lib/backup';
import { formatBytes } from '../lib/chatSize';
import { useAiAvailable } from '../composables/useAiAvailable';
import { chatResponder } from '../lib/chatResponder';
import { useAuthStore } from '../stores/auth';
import { useWorkspaceStore } from '../stores/workspace';

const workspaces = useWorkspaceStore();
const moving = ref(false);
const moved = ref('');
const moveError = ref('');

async function exportChats(): Promise<void> {
  const ws = workspaces.current?.id;
  if (!ws) return;
  moving.value = true;
  moved.value = '';
  moveError.value = '';
  try {
    saveBlob(`chats-${new Date().toISOString().slice(0, 10)}.zip`, await chatsApi.exportZip(ws));
  } catch (err) {
    moveError.value = errorMessage(err);
  } finally {
    moving.value = false;
  }
}

async function importChats(e: Event): Promise<void> {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  const ws = workspaces.current?.id;
  if (!file || !ws) return;
  moving.value = true;
  moved.value = '';
  moveError.value = '';
  try {
    const { imported, skipped, unpinned } = await chatsApi.importZip(ws, file);
    moved.value = `${imported} imported${skipped ? `, ${skipped} you already had` : ''}.${unpinned ? ` ${unpinned} came in unpinned: you're at the pin limit.` : ''}`;
    await load();
  } catch (err) {
    moveError.value = errorMessage(err);
  } finally {
    moving.value = false;
  }
}

// The chat's name and picture (docs/api/auth.md §1, chatName and "Chat avatar").
const auth = useAuthStore();
const aiAvailable = useAiAvailable();
const responder = computed(() => chatResponder(auth.user));
const CHAT_NAME_MAX = 40;
const AVATAR_MAX_MB = 15;
const chatName = ref(auth.user?.preferences.chatName ?? '');
const responderBusy = ref(false);
const responderSaved = ref(false);
const responderError = ref('');
const avatarInput = ref<HTMLInputElement | null>(null);
async function responderStep(step: () => Promise<void>): Promise<void> {
  responderBusy.value = true;
  responderSaved.value = false;
  responderError.value = '';
  try {
    await step();
    responderSaved.value = true;
  } catch (err) {
    responderError.value = errorMessage(err);
  } finally {
    responderBusy.value = false;
  }
}
async function saveChatName(): Promise<void> {
  await responderStep(async () => {
    await auth.setPreferences({ chatName: chatName.value.trim() || null });
    chatName.value = auth.user?.preferences.chatName ?? '';
  });
}
async function onAvatarFile(e: Event): Promise<void> {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  if (file.size > AVATAR_MAX_MB * 1024 * 1024) {
    responderSaved.value = false;
    responderError.value = `That picture is over ${AVATAR_MAX_MB} MB.`;
    return;
  }
  await responderStep(() => auth.uploadChatAvatar(file));
}

const data = ref<ChatSettings | null>(null);
const draft = ref<ChatLimits | null>(null);
const error = ref('');
const saving = ref(false);
const saved = ref(false);

async function load(): Promise<void> {
  try {
    data.value = await chatSettingsApi.get();
    draft.value = data.value.own;
    periodDraft.value = data.value.own.periodMaxBrews === null ? '' : String(data.value.own.periodMaxBrews);
  } catch (err) {
    error.value = errorMessage(err);
  }
}
onMounted(load);

const serverLine = computed(() => {
  if (!data.value) return '';
  const { maxBytes, maxDays, maxPinned } = data.value.server;
  const size = maxBytes === null ? 'no size limit' : `at most ${formatBytes(maxBytes)}`;
  const pins = maxPinned === null ? '' : `, and up to ${maxPinned} pinned chats`;
  // Pinned chats skip your own age limit, not the server's (docs/api/chat.md §12, "Pinned chats").
  const pinnedAge = maxDays === null ? '' : " Pinned chats are kept from your own age limit, not the server's.";
  return `This server allows ${size}, ${maxDays === null ? 'kept for any time' : `kept for up to ${maxDays} days`}${pins}.${pinnedAge}`;
});

// Your own cap on a live period's brews (docs/api/chat.md §12, "Periods"):
// empty = the workspace's.
const periodDraft = ref('');
const periodSaving = ref(false);
const periodSaved = ref(false);
const periodInvalid = computed(() => {
  if (periodDraft.value === '') return false;
  const n = Number(periodDraft.value);
  return !Number.isInteger(n) || n < 10 || n > 300;
});
async function savePeriod(): Promise<void> {
  if (!data.value || periodInvalid.value) return;
  periodSaving.value = true;
  periodSaved.value = false;
  error.value = '';
  try {
    const { maxBytes, maxDays } = data.value.own;
    data.value = await chatSettingsApi.save({ maxBytes, maxDays, periodMaxBrews: periodDraft.value === '' ? null : Number(periodDraft.value) });
    periodSaved.value = true;
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    periodSaving.value = false;
  }
}

// A save that would delete chats asks first, with how many
// (docs/api/chat.md §12, "Saving limits"). Only yours, so no "I understand".
const deleting = ref<{ chats: number; pinned: number } | null>(null);
async function save(confirmed = false): Promise<void> {
  if (!draft.value) return;
  saving.value = true;
  saved.value = false;
  error.value = '';
  try {
    if (!confirmed) {
      const preview = await chatSettingsApi.preview(draft.value);
      if (preview.chats > 0) {
        deleting.value = preview;
        return;
      }
    }
    deleting.value = null;
    data.value = await chatSettingsApi.save(draft.value);
    saved.value = true;
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    saving.value = false;
  }
}
const deletingText = computed(() => {
  const d = deleting.value;
  if (!d) return '';
  const chats = d.chats === 1 ? '1 of your chats' : `${d.chats} of your chats`;
  return `Saving deletes ${chats} for good${d.pinned ? ` (${d.pinned} pinned, over the size limit)` : ''}, in all your workspaces. To keep a copy, export them first.`;
});
</script>

<template>
  <SettingsLayout title="AI chats">
    <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    <section v-if="aiAvailable" class="card stack" aria-labelledby="responder-heading">
      <h2 id="responder-heading">Who answers</h2>
      <p class="muted">The name and picture on the AI's replies. Only you see them. The AI answers to the name but doesn't act like anyone it's named after; to change how it answers, use <RouterLink :to="{ name: 'settings-ai-prompt' }">Your AI prompt</RouterLink>.</p>
      <div class="field">
        <label for="chat-name">Name</label>
        <input id="chat-name" v-model="chatName" type="text" :maxlength="CHAT_NAME_MAX" placeholder="AI" autocomplete="off" @input="responderSaved = false" />
      </div>
      <div><button class="btn btn-primary" type="button" :disabled="responderBusy" @click="saveChatName">Save</button></div>
      <span class="label">Picture</span>
      <div class="avatar-row">
        <span class="avatar" aria-hidden="true"><img v-if="responder.avatarUrl" :src="responder.avatarUrl" alt="" width="48" height="48" /><template v-else>{{ responder.badge }}</template></span>
        <button type="button" class="btn btn-secondary" :disabled="responderBusy" @click="avatarInput?.click()">{{ responderBusy ? 'Saving…' : responder.avatarUrl ? 'Replace' : 'Upload a picture' }}</button>
        <button v-if="responder.avatarUrl" type="button" class="btn btn-secondary" :disabled="responderBusy" @click="responderStep(auth.removeChatAvatar)">Remove</button>
        <input ref="avatarInput" type="file" accept="image/*" hidden @change="onAvatarFile" />
      </div>
      <p v-if="responderError" class="form-error" role="alert">{{ responderError }}</p>
      <p v-else-if="responderSaved" class="muted" aria-live="polite">Saved.</p>
      <p v-else class="muted small">Without a picture, the first letters of the name show. Up to {{ AVATAR_MAX_MB }} MB, cropped to a circle.</p>
    </section>
    <template v-if="data">
      <section class="card stack">
        <h2>What to keep</h2>
        <p class="muted">Your chats take {{ formatBytes(data.usedBytes) }}, messages and photos together, across your workspaces. Past a limit, your oldest chats are deleted. {{ serverLine }}</p>
        <ChatLimitsFields id-prefix="own" :limits="data.own" no-limit-text="Only the server's limit applies." @change="draft = $event; saved = false" />
        <div><button class="btn btn-primary" type="button" :disabled="saving || !draft" @click="save()">Save</button></div>
        <p v-if="saved" class="muted" aria-live="polite">Saved.</p>
      </section>
      <ConfirmDialog :open="deleting !== null" title="Delete chats?" @cancel="deleting = null">
        <p>{{ deletingText }}</p>
        <template #actions>
          <button class="btn btn-danger" type="button" :disabled="saving" @click="save(true)">{{ saving ? 'Saving…' : 'Save and delete' }}</button>
          <button class="btn btn-secondary" type="button" :disabled="saving" @click="deleting = null">Cancel</button>
        </template>
      </ConfirmDialog>
      <section class="card stack">
        <h2>Live periods</h2>
        <p class="muted">A live period, attached from the Brews filters in a chat, sends its newest brews in detail up to the workspace's number. A lower one here sends fewer, so each reply costs less.</p>
        <div class="field">
          <label for="own-period-max">Brews in detail, at most</label>
          <input id="own-period-max" v-model="periodDraft" type="number" inputmode="numeric" min="10" max="300" placeholder="The workspace's" :aria-invalid="periodInvalid" @input="periodSaved = false" />
          <p v-if="periodInvalid" class="form-error small">A whole number from 10 to 300, or empty for the workspace's.</p>
        </div>
        <div><button class="btn btn-primary" type="button" :disabled="periodSaving || periodInvalid" @click="savePeriod">Save</button></div>
        <p v-if="periodSaved" class="muted" aria-live="polite">Saved.</p>
      </section>
      <section v-if="workspaces.current" class="card stack">
        <h2>Export and import</h2>
        <p class="muted">Your chats in {{ workspaces.current.name }}, with their photos, as one file to keep or to bring into another workspace. Only your own chats are in it. Workspace backups leave chats out.</p>
        <div class="moves">
          <button class="btn btn-secondary" type="button" :disabled="moving" @click="exportChats">Export</button>
          <label class="btn btn-secondary" :class="{ disabled: moving }">
            Import
            <input type="file" accept=".zip,application/zip" class="visually-hidden" :disabled="moving" @change="importChats" />
          </label>
        </div>
        <p v-if="moved" class="muted" aria-live="polite">{{ moved }}</p>
        <p v-if="moveError" class="form-error" role="alert">{{ moveError }}</p>
      </section>
      <ChatPurgeCard title="Purge your chats" text="Deletes all your chats and their photos, in every workspace." warning="Every chat and photo of yours is deleted for good, in all your workspaces. This can't be undone." :purge="chatSettingsApi.purge" @purged="load" />
    </template>
  </SettingsLayout>
</template>

<style scoped>
h2 {
  font-size: 1.15rem;
}
p {
  margin: 0;
}
.moves {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}
.moves label {
  cursor: pointer;
}
.label {
  font-weight: 600;
}
.avatar-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}
.avatar {
  display: grid;
  place-items: center;
  width: 48px;
  height: 48px;
  overflow: hidden;
  border-radius: 50%;
  background: var(--brand);
  color: var(--surface);
  font-weight: 700;
}
.avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
</style>
