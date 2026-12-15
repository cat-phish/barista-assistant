<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { ApiError, errorMessage } from '../api/client';
import { authApi } from '../api/auth';
import { useAuthStore } from '../stores/auth';
import { invitesApi, type MyInvite } from '../api/invites';
import AppHeader from '../components/AppHeader.vue';
import RestoreBackup from '../components/RestoreBackup.vue';
import { ROLE_LABELS } from '../lib/roles';
import { SLUG_PATTERN, slugify } from '../lib/slug';
import { useWorkspaceStore } from '../stores/workspace';

const workspaces = useWorkspaceStore();
const auth = useAuthStore();
const router = useRouter();

const loading = ref(true);
const loadError = ref('');
const name = ref('');
const slug = ref('');
const slugEdited = ref(false);
const creating = ref(false);
const createError = ref('');

watch(name, (value) => {
  if (!slugEdited.value) slug.value = slugify(value);
});

const slugInvalid = computed(() => slug.value.length > 0 && !SLUG_PATTERN.test(slug.value));
const canCreate = computed(() => name.value.trim().length > 0 && SLUG_PATTERN.test(slug.value) && !creating.value);

const myInvites = ref<MyInvite[]>([]);
// On servers with email verification, an invite can only be accepted from a confirmed address.
const mustVerify = ref(false);
const mailSent = ref(false);
async function resend(): Promise<void> {
  inviteError.value = '';
  try {
    await authApi.sendVerification();
    mailSent.value = true;
  } catch (err) {
    inviteError.value = errorMessage(err);
  }
}
const inviteError = ref('');
async function answer(invite: MyInvite, accept: boolean): Promise<void> {
  inviteError.value = '';
  try {
    if (accept) {
      await invitesApi.accept(invite.id);
      await workspaces.load();
    } else {
      await invitesApi.decline(invite.id);
    }
    myInvites.value = myInvites.value.filter((i) => i.id !== invite.id);
  } catch (err) {
    inviteError.value = errorMessage(err);
  }
}

onMounted(async () => {
  try {
    myInvites.value = (await invitesApi.mine()).invites;
    if (myInvites.value.length && auth.user && !auth.user.emailVerified) mustVerify.value = (await authApi.registration()).emailVerification;
    await workspaces.load();
  } catch (err) {
    loadError.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
});

async function open(id: string): Promise<void> {
  workspaces.select(id);
  await router.push({ name: 'home' });
}

async function create(): Promise<void> {
  if (!canCreate.value) return;
  createError.value = '';
  creating.value = true;
  try {
    await workspaces.create(name.value.trim(), slug.value);
    await router.push({ name: 'setup' }); // first-time setup (F-SETUP SETUP-1)
  } catch (err) {
    createError.value =
      err instanceof ApiError && err.status === 409 ? 'That web address is taken. Try another.' : errorMessage(err);
  } finally {
    creating.value = false;
  }
}
</script>

<template>
  <AppHeader />
  <main class="page">
    <section v-if="loading" class="muted" aria-live="polite">Loading your workspaces…</section>
    <p v-else-if="loadError" class="form-error" role="alert">{{ loadError }}</p>

    <section v-if="!loading && !loadError && myInvites.length" class="card stack" aria-labelledby="invites-h">
      <h2 id="invites-h">Invitations</h2>
      <ul class="list">
        <li v-for="i in myInvites" :key="i.id" class="invite">
          <span class="name">{{ i.workspace.name }}</span>
          <span class="muted small">{{ i.invitedBy ?? 'Someone' }} invites you as {{ ROLE_LABELS[i.role].toLowerCase() }}</span>
          <span class="actions">
            <button class="btn btn-primary" type="button" @click="answer(i, true)">Join</button>
            <button class="btn btn-secondary" type="button" @click="answer(i, false)">Decline</button>
          </span>
        </li>
      </ul>
      <div v-if="mustVerify" class="stack">
        <p class="muted small">Confirm your email address ({{ auth.user?.email }}) before you can join: use the link we mailed you.</p>
        <button class="btn btn-secondary" type="button" :disabled="mailSent" @click="resend">{{ mailSent ? 'Link sent' : 'Send the link again' }}</button>
      </div>
      <p v-if="inviteError" class="form-error" role="alert">{{ inviteError }}</p>
    </section>

    <section v-if="!loading && !loadError && workspaces.workspaces.length > 0" class="stack">
      <h1>Your workspaces</h1>
      <ul class="list">
        <li v-for="w in workspaces.workspaces" :key="w.id">
          <button class="workspace" type="button" @click="open(w.id)">
            <span class="name">{{ w.name }}</span>
            <span class="role">{{ ROLE_LABELS[w.role] }}</span>
          </button>
        </li>
      </ul>
    </section>

    <section v-else-if="!loading && !loadError" class="stack">
      <h1>Welcome!</h1>
      <p class="muted">
        A workspace holds your beans, recipes and brew journal, like a coffee bar you can share with others.
        Create your first one to get started.
      </p>
    </section>

    <section v-if="!loading && !loadError" class="card stack">
      <h2>Create a workspace</h2>
      <form class="stack" novalidate @submit.prevent="create">
        <div class="field">
          <label for="ws-name">Name<span class="req" aria-hidden="true">*</span></label>
          <input id="ws-name" aria-required="true" v-model="name" type="text" maxlength="255" placeholder="e.g. Jordan's Coffee Bar" required />
        </div>
        <div class="field">
          <label for="ws-slug">Web address<span class="req" aria-hidden="true">*</span></label>
          <input
            id="ws-slug" aria-required="true"
            v-model.trim="slug"
            type="text"
            inputmode="url"
            autocapitalize="none"
            spellcheck="false"
            maxlength="64"
            :aria-invalid="slugInvalid"
            aria-describedby="ws-slug-hint"
            @input="slugEdited = true"
          />
          <span id="ws-slug-hint" class="hint" :class="{ invalid: slugInvalid }">
            3–64 lowercase letters, digits or hyphens. Your public menu will be at /menu/{{ slug || '…' }}
          </span>
        </div>
        <p v-if="createError" class="form-error" role="alert">{{ createError }}</p>
        <button class="btn btn-primary" type="submit" :disabled="!canCreate">
          {{ creating ? 'Creating…' : 'Create workspace' }}
        </button>
      </form>
    </section>

    <!-- Moving to this server: a backup from Settings → Data elsewhere (docs/api/backup.md §2b). -->
    <section v-if="!loading && !loadError" class="card stack">
      <h2>Restore from a backup</h2>
      <p class="muted small">A backup file from Settings → Data becomes a new workspace here.</p>
      <RestoreBackup />
    </section>
  </main>
</template>

<style scoped>
.page {
  max-width: 560px;
  margin: 0 auto;
  padding: var(--space-4) var(--space-3);
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}
.stack {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}
h1 {
  font-size: 1.5rem;
}
h2 {
  font-size: 1.15rem;
}
p {
  margin: 0;
}
.list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}
.invite {
  display: grid;
  gap: var(--space-2);
}
.invite .actions {
  display: flex;
  gap: var(--space-2);
}
.workspace {
  width: 100%;
  min-height: var(--tap);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  padding: var(--space-3);
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  font: inherit;
  text-align: left;
  cursor: pointer;
  color: var(--text);
}
.workspace:hover {
  border-color: var(--brand);
}
.name {
  font-weight: 600;
}
.role {
  font-size: 0.8rem;
  padding: 2px var(--space-2);
  border-radius: 999px;
  background: var(--brand-tint);
  color: var(--brand);
  flex-shrink: 0;
}
.hint.invalid {
  color: var(--danger);
}
</style>
