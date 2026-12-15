import { api } from './client';

interface ContainerInput {
  name: string;
  weightGrams: number;
}

export interface Container extends ContainerInput {
  id: string;
  archivedAt: string | null;
  createdAt: string;
}

// docs/api/containers.md §3i
const base = (workspaceId: string) => `/api/workspaces/${workspaceId}/containers`;

export const containersApi = {
  list: (workspaceId: string) => api.get<{ containers: Container[] }>(base(workspaceId)),
  create: (workspaceId: string, input: ContainerInput) => api.post<{ container: Container }>(base(workspaceId), input),
  update: (workspaceId: string, id: string, input: Partial<ContainerInput> & { archived?: boolean }) =>
    api.patch<{ container: Container }>(`${base(workspaceId)}/${id}`, input),
  usage: (workspaceId: string, id: string) => api.get<{ beanCount: number; defaultCount: number }>(`${base(workspaceId)}/${id}/usage`),
  remove: (workspaceId: string, id: string, confirmed: boolean) => api.delete(`${base(workspaceId)}/${id}${confirmed ? '?confirm=1' : ''}`),
};
