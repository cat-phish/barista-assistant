import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import type { ChatAttachment } from '../api/chats';

// Charts on their way from their cards to the Chat tab (Add to chat, backlog
// 27; docs/api/chat.md §12): each card adds its chart to the tray, kept while
// the person moves between tabs, and the Chat tab takes them all once and
// starts a new chat with them attached. Keyed by the attachment id (the chart
// and its filters, chartAttachId), so the same chart from the Overview and its
// own tab is one item, and under other filters another. A reload loses them.
export const useChatHandoverStore = defineStore('chatHandover', () => {
  const tray = ref(new Map<string, ChatAttachment>());
  const pending = computed(() => [...tray.value.values()]);
  function has(id: string): boolean {
    return tray.value.has(id);
  }
  function add(item: ChatAttachment): void {
    tray.value.set(item.id, item);
  }
  function remove(id: string): void {
    tray.value.delete(id);
  }
  function clear(): void {
    tray.value.clear();
  }
  function take(): ChatAttachment[] {
    const items = pending.value;
    clear();
    return items;
  }
  return { pending, has, add, remove, clear, take };
});
