import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { User } from '../api/types';
import { WHATS_NEW } from '../lib/whatsNew';
import { useAuthStore } from '../stores/auth';
import WhatsNewCard from './WhatsNewCard.vue';

beforeEach(() => setActivePinia(createPinia()));
afterEach(() => vi.restoreAllMocks());

it('disables × while the dismissal saves, and enables it again if that fails', async () => {
  const auth = useAuthStore();
  auth.user = { preferences: { whatsNewSeen: '' } } as User;
  let fail!: (err: Error) => void;
  const save = vi.spyOn(auth, 'setPreferences').mockReturnValue(new Promise((_, reject) => (fail = reject)));
  const card = mount(WhatsNewCard, { global: { stubs: { RouterLink: RouterLinkStub } } });
  const close = card.get<HTMLButtonElement>('button.close');
  expect(close.element.disabled).toBe(false);

  await close.trigger('click');
  expect(save).toHaveBeenCalledExactlyOnceWith({ whatsNewSeen: WHATS_NEW[0]!.version });
  expect(close.element.disabled).toBe(true);

  fail(new Error('offline'));
  await flushPromises();
  expect(card.find('[role="alert"]').exists()).toBe(true);
  expect(close.element.disabled).toBe(false);
});
