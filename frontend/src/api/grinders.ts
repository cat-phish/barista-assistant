import { api } from './client';
import type { Usage } from '../lib/deleting';
import type { Dial } from '../lib/grindDial';
import type { Grinder, GrinderDetails, MethodKind } from './types';

// What a grinder's saved settings are when its dial changes (docs/api/grinders.md
// §3b, "Changing the dial"). oneDecimal: an old "2.4" means 40 clicks or 4.
export interface DialChoice {
  oldSettings: 'read' | 'totals';
  oneDecimal?: 'tens' | 'units';
}
export interface UnreadableSetting {
  kind: 'brew' | 'recipe' | 'experiment' | 'startingSetting' | 'startingPoint' | 'settingMin' | 'settingMax';
  id: string | null;
  name: string | null; // a starting point's method and style: "filter cold_brew"
  timestamp: string | null;
  setting: number;
  blocks: boolean; // refuses the change; else it's left alone
}
export interface DialPreview {
  counts: { brews: number; recipes: number; startingPoints: number; experiments: number };
  examples: Array<{ before: number; after: number }>; // as stored
  unreadable: UnreadableSetting[];
  emptied: number;
  oneDecimal: { setting: number; tens: number | null; units: number | null } | null;
  mayApply: boolean;
}

// How far you usually move the dial for a method, from your own brews; in
// clicks on a dial with turns.
export interface UsualMove {
  method: MethodKind;
  move: number;
  changes: number;
}

const base = (workspaceId: string) => `/api/workspaces/${workspaceId}/grinders`;

export const grindersApi = {
  list: (workspaceId: string) => api.get<{ grinders: Grinder[] }>(base(workspaceId)),
  create: (workspaceId: string, name: string, details: Partial<GrinderDetails> = {}) =>
    api.post<{ grinder: Grinder }>(base(workspaceId), { name, ...details }),
  update: (workspaceId: string, id: string, input: Partial<GrinderDetails> & Partial<DialChoice> & { name?: string; archived?: boolean }) =>
    api.patch<{ grinder: Grinder }>(`${base(workspaceId)}/${id}`, input),
  // What a dial change would do to the saved settings. Changes nothing.
  dialPreview: (workspaceId: string, id: string, input: Partial<Dial> & DialChoice) => api.post<DialPreview>(`${base(workspaceId)}/${id}/dial-preview`, input),
  usualMoves: (workspaceId: string, id: string) => api.get<{ usualMoves: UsualMove[] }>(`${base(workspaceId)}/${id}/usual-moves`),
  // What a delete would unlink or remove (README, "Archiving and deleting").
  usage: (workspaceId: string, id: string) => api.get<Usage>(`${base(workspaceId)}/${id}/usage`),
  // Unlinks what used it; show usage() in a warning first.
  remove: (workspaceId: string, id: string) => api.delete(`${base(workspaceId)}/${id}`),
  // Newest grind setting used with this grinder and recipe, or null.
  lastSetting: (workspaceId: string, id: string, recipeId: string) =>
    api.get<{ lastSetting: { grindSetting: number; grindRpm: number | null; timestamp: string; brewLogId: string } | null }>(
      `${base(workspaceId)}/${id}/last-setting?recipeId=${encodeURIComponent(recipeId)}`,
    ),
};
