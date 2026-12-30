import { api } from './client';
import type { Usage } from '../lib/deleting';
import type { Dial, PublishedSetting } from '../lib/grindDial';
import type { BurrType, Grinder, GrinderDetails, MethodKind, RecipeStyle } from './types';

// What a grinder's saved settings are when its dial changes (docs/api/grinders.md
// §3b, "Changing the dial"). oneDecimal: an old "2.4" means 40 clicks or 4.
export interface DialChoice {
  oldSettings: 'read' | 'totals';
  oneDecimal?: 'tens' | 'units';
}
// One saved setting of a grinder, and where it is.
export interface HeldSetting {
  kind: 'brew' | 'recipe' | 'experiment' | 'startingSetting' | 'startingPoint' | 'typicalSetting' | 'settingMin' | 'settingMax';
  id: string | null;
  name: string | null; // a starting point's or typical setting's method and style: "filter cold_brew"
  day: string | null; // a brew's own local day: "2026-10-12"
  setting: number;
}
// The grinder's own settings changed in the same edit, on the new dial.
export type SentSettings = Partial<Pick<GrinderDetails, 'settingMin' | 'settingMax' | 'startingSetting' | 'startingPoints' | 'typicalSettings'>>;
export interface UnreadableSetting extends HeldSetting {
  blocks: boolean; // refuses the change; else it's left alone
}
export interface DialPreview {
  counts: { brews: number; recipes: number; startingPoints: number; experiments: number };
  examples: Array<{ before: number; after: number }>; // as stored
  unreadable: UnreadableSetting[];
  emptied: number;
  oneDecimal: { setting: number; tens: number | null; units: number | null } | null;
  high: Array<HeldSetting & { after: number }>; // above 10 turns on the new dial, which is seldom meant
  mayApply: boolean;
}

// Shifting the saved settings after the zero point moved (docs/api/grinders.md
// §3b). from and to are the first and last day of the brews; null = no limit.
export interface Recalibrate {
  shift: number;
  from: string | null;
  to: string | null;
  includeRecipes: boolean;
  dryRun: boolean; // changes nothing
}
export interface Recalibration {
  counts: DialPreview['counts'] & { othersBrews: number };
  examples: DialPreview['examples'];
  inTheWay: HeldSetting[]; // would go below 0 or above 9999, which stops the change
  mayApply: boolean;
}

// A second entry for the grinder with other burrs in it (docs/api/grinders.md §3b).
export interface NewBurrs {
  name: string;
  burrType: BurrType | null;
  burrSizeMm: number | null;
  archiveOld: boolean;
}

// How far you usually move the dial for a method, from your own brews; in
// clicks on a dial with turns.
export interface UsualMove {
  method: MethodKind;
  move: number;
  changes: number;
}

// How far the grinder sits from its typical settings, from everyone's
// well-rated brews. Positive = coarser; null until there are enough.
export interface LearnedOffset {
  offset: number | null;
  brews: number;
  rows: Array<{ method: MethodKind; style: RecipeStyle | null; offset: number; brews: number }>;
}

// What the web says about a grinder (docs/api/grinders.md §3b, "lookup"), each
// value with the page it's on. from and to on the saved dial are left out here:
// the form does the sum on its own dial, from the published parts.
interface Found<T> {
  value: T;
  url: string;
}
export interface WebRange {
  published: { from: PublishedSetting; to: PublishedSetting };
  url: string;
}
export interface GrinderLookup {
  specs: { dial?: Found<Dial>; range?: WebRange; stepSize?: Found<number>; burrType?: Found<BurrType>; burrSizeMm?: Found<number> };
  typical: Array<WebRange & { method: MethodKind; style: RecipeStyle | null }>;
  sources: string[]; // the pages it looked at
  error: string | null; // the search failed, and the rest is empty
}

const base = (workspaceId: string) => `/api/workspaces/${workspaceId}/grinders`;

export const grindersApi = {
  list: (workspaceId: string) => api.get<{ grinders: Grinder[] }>(base(workspaceId)),
  create: (workspaceId: string, name: string, details: Partial<GrinderDetails> = {}) =>
    api.post<{ grinder: Grinder }>(base(workspaceId), { name, ...details }),
  update: (workspaceId: string, id: string, input: Partial<GrinderDetails> & Partial<DialChoice> & { name?: string; archived?: boolean }) =>
    api.patch<{ grinder: Grinder }>(`${base(workspaceId)}/${id}`, input),
  // What a dial change would do to the saved settings. Changes nothing.
  dialPreview: (workspaceId: string, id: string, input: Partial<Dial> & SentSettings & DialChoice) => api.post<DialPreview>(`${base(workspaceId)}/${id}/dial-preview`, input),
  recalibrate: (workspaceId: string, id: string, input: Recalibrate) => api.post<Recalibration>(`${base(workspaceId)}/${id}/recalibrate`, input),
  newBurrs: (workspaceId: string, id: string, input: NewBurrs) => api.post<{ grinder: Grinder }>(`${base(workspaceId)}/${id}/new-burrs`, input),
  usualMoves: (workspaceId: string, id: string) => api.get<{ usualMoves: UsualMove[] }>(`${base(workspaceId)}/${id}/usual-moves`),
  offset: (workspaceId: string, id: string) => api.get<LearnedOffset>(`${base(workspaceId)}/${id}/offset`),
  // Searches the web, which takes up to 120 s. Saves nothing.
  lookup: (workspaceId: string, id: string) => api.post<GrinderLookup>(`${base(workspaceId)}/${id}/lookup`),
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
