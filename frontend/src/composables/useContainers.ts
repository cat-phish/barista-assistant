import { ref, watch } from 'vue';
import { errorMessage } from '../api/client';
import { containersApi, type Container } from '../api/containers';
import { useWorkspaceStore } from '../stores/workspace';

export function useContainers() {
  const workspaces = useWorkspaceStore();
  const containers = ref<Container[]>([]);
  const containerError = ref('');
  const containersLoading = ref(false);
  watch(() => workspaces.current?.id, async (id, _, onCleanup) => {
    let current = true;
    onCleanup(() => { current = false; });
    containers.value = [];
    containerError.value = '';
    containersLoading.value = !!id;
    if (!id) return;
    try {
      const result = await containersApi.list(id);
      if (current) containers.value = result.containers;
    } catch (err) {
      if (current) containerError.value = errorMessage(err);
    } finally {
      if (current) containersLoading.value = false;
    }
  }, { immediate: true });
  return { containers, containerError, containersLoading };
}
