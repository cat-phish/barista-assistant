import { api } from './client';
import type { AiCheck, AiFeature, AiOverrides, AiOverridesInput, AiProvider } from './server';
import type { ImportSummary } from './backup';
import type { SetupBody } from '../lib/setup';
import type { ResearchDraft, ResearchPut, Workspace, WorkspaceResearch, WorkspaceSettings, WorkspaceWithRole } from './types';

// docs/api/workspaces.md §2d: who answers the workspace's AI jobs.
export interface AiConfig {
  available: boolean;
  source: 'workspace' | 'server' | 'env' | null;
  model: string | null;
  own: { provider: AiProvider; keyLast4: string; model: string; visionModel: string | null; webModel: string | null; overrides: AiOverrides } | null; // owners only
  canSaveKeys: boolean;
}
export interface AiConfigInput {
  provider: AiProvider;
  apiKey?: string;
  model: string;
  visionModel?: string | null;
  webModel?: string | null;
  overrides?: AiOverridesInput;
}

export const workspacesApi = {
  aiConfig: (id: string) => api.get<AiConfig>(`/api/workspaces/${id}/ai-config`),
  saveAiConfig: (id: string, input: AiConfigInput) => api.put<AiConfig>(`/api/workspaces/${id}/ai-config`, input),
  removeAiConfig: (id: string) => api.delete<AiConfig>(`/api/workspaces/${id}/ai-config`),
  // Research settings (docs/api/research.md §1f): the workspace's defaults and shared findings.
  research: (id: string) => api.get<WorkspaceResearch>(`/api/workspaces/${id}/research`),
  setResearch: (id: string, body: ResearchPut) => api.put<WorkspaceResearch>(`/api/workspaces/${id}/research`, body),
  // Pasted text turned into draft findings by the workspace's AI (§1f, "Drafts"); nothing saved. 409 ai_not_configured, 429 ai_limit.
  researchDrafts: (id: string, text: string) => api.post<{ drafts: ResearchDraft[] }>(`/api/workspaces/${id}/research/draft`, { text }),
  aiModels: (id: string, feature?: AiFeature) => api.post<AiCheck>(`/api/workspaces/${id}/ai-config/models`, feature ? { feature } : {}),
  testAi: (id: string, feature?: AiFeature) => api.post<AiCheck>(`/api/workspaces/${id}/ai-config/test`, feature ? { feature } : {}),
  list: () => api.get<{ workspaces: WorkspaceWithRole[] }>('/api/workspaces'),
  create: (name: string, slug: string) => api.post<{ workspace: Workspace }>('/api/workspaces', { name, slug }),
  // Owners only (docs/api/workspaces.md §2).
  update: (id: string, input: { name?: string; slug?: string; isPublicMenuEnabled?: boolean }) => api.patch<{ workspace: Workspace }>(`/api/workspaces/${id}`, input),
  // Owners only; any subset, the response is the whole set (§2 settings).
  setSettings: (id: string, changes: Partial<WorkspaceSettings>) =>
    api.patch<{ settings: WorkspaceSettings }>(`/api/workspaces/${id}/settings`, changes),
  // Owners only: starter brewers, recipes and a grinder, through the list import (§2 setup).
  setup: (id: string, body: SetupBody) => api.post<ImportSummary>(`/api/workspaces/${id}/setup`, body),
  // `confirm` is the slug exactly as the owner typed it, never filled in (§2).
  remove: (id: string, confirm: string) => api.delete(`/api/workspaces/${id}?confirm=${encodeURIComponent(confirm)}`),
};
