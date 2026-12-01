import { api } from './client';
import type { Usage } from '../lib/deleting';
import type { BuiltInTemplate, Experiment, ExperimentBrew, ExperimentMode, ExperimentOption, ExperimentStatus, ExperimentTemplate, ExperimentVariable, TemplateResult } from './types';

// docs/api/experiments.md §6d. Listing is for any member; changes are for
// owners and baristas (an experiment only by its person, or an owner).
const templates = (workspaceId: string) => `/api/workspaces/${workspaceId}/experiment-templates`;
const runs = (workspaceId: string) => `/api/workspaces/${workspaceId}/experiments`;

export interface TemplateInput {
  name: string;
  variable: ExperimentVariable;
  options: ExperimentOption[];
  notes: string | null;
}
export interface ExperimentBaseline {
  tempC: number | null;
  ratio: number | null;
  doseGrams: number | null;
  grindSetting: number | null;
  waterProfileId: string | null;
}
export interface ExperimentInput {
  templateKey?: string;
  templateId?: string;
  variationOfId?: string; // or a variation of an earlier run
  grinderId: string | null;
  baseline: ExperimentBaseline;
  options: ExperimentOption[];
  beanId: string;
  recipeId: string | null;
  brewerId?: string;
  mode: ExperimentMode;
  blind: boolean;
}
export interface ExperimentChange {
  status?: ExperimentStatus;
  preferredOption?: string | null;
  note?: string | null;
  blind?: boolean;
}

export const experimentTemplatesApi = {
  list: (workspaceId: string) => api.get<{ builtIn: BuiltInTemplate[]; templates: ExperimentTemplate[] }>(templates(workspaceId)),
  create: (workspaceId: string, input: TemplateInput) => api.post<{ template: ExperimentTemplate }>(templates(workspaceId), input),
  update: (workspaceId: string, id: string, input: Partial<TemplateInput> & { archived?: boolean }) => api.patch<{ template: ExperimentTemplate }>(`${templates(workspaceId)}/${id}`, input),
  usage: (workspaceId: string, id: string) => api.get<Usage>(`${templates(workspaceId)}/${id}/usage`),
  remove: (workspaceId: string, id: string) => api.delete(`${templates(workspaceId)}/${id}`),
};

export const experimentsApi = {
  // mine: only the caller's.
  list: (workspaceId: string, mine: boolean) => api.get<{ experiments: Experiment[] }>(`${runs(workspaceId)}${mine ? '?mine=1' : ''}`),
  results: (workspaceId: string, mine: boolean) => api.get<{ results: TemplateResult[] }>(`${runs(workspaceId)}/results${mine ? '?mine=1' : ''}`),
  get: (workspaceId: string, id: string) => api.get<{ experiment: Experiment; brews: ExperimentBrew[] }>(`${runs(workspaceId)}/${id}`),
  create: (workspaceId: string, input: ExperimentInput) => api.post<{ experiment: Experiment }>(runs(workspaceId), input),
  update: (workspaceId: string, id: string, input: ExperimentChange) => api.patch<{ experiment: Experiment }>(`${runs(workspaceId)}/${id}`, input),
  usage: (workspaceId: string, id: string) => api.get<Usage>(`${runs(workspaceId)}/${id}/usage`),
  remove: (workspaceId: string, id: string) => api.delete(`${runs(workspaceId)}/${id}`),
};
