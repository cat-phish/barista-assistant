import { api } from './client';
import type { AiRequest, BrewHistory, BrewLog, DilutionWith, LlmAnalysis, Mark, ParameterSuggestion, RepeatButtonGroup, ServingUnit, SteepTemp, SuggestionRequest, SuggestionVoteKind } from './types';

// What happened to a reminder asked for when saving (docs/api/notifications.md §1b).
export type Reminder = 'queued' | 'off' | 'unavailable';

export interface BrewLogInput {
  id?: string; // POST only: a UUID made up here, so a retry saves the brew once (§6, "Saving once")
  timestamp?: string; // when it was brewed (default: now)
  beanId: string;
  recipeId: string | null;
  grinderId: string | null;
  waterProfileId?: string | null; // the water used (§3c)
  drinkId?: string | null; // the drink it was for
  servingSize?: number | null; // the size made; with servingUnit, only with a drink
  servingUnit?: ServingUnit | null;
  marks?: Mark[]; // espresso only; PATCH replaces the list
  toolIds?: string[]; // prep tools used (§3d); PATCH replaces the list
  problemIds?: string[]; // what went wrong (§6b); PATCH replaces the list
  // Who it's for (§6, "Who it's for"): you, named guests (§2d; PATCH replaces
  // the list) and unnamed ones. Someone, always.
  forMe?: boolean;
  guestIds?: string[];
  unnamedGuests?: number;
  flavors?: string[]; // the coffee's flavors, keys from the wheel (§6); PATCH replaces the list
  utcOffsetMinutes?: number | null; // this device's offset, for the local brew date (§6)
  actualDoseGrams: number;
  actualWaterGrams: number | null; // null for espresso
  actualIceGrams: number | null; // flash chilled: ice in the server (no TDS with it)
  targetDoseGrams?: number | null; // what it aimed for: the batch before any overshoot (§6)
  targetWaterGrams?: number | null; // null for espresso
  targetIceGrams?: number | null;
  actualYieldGrams: number | null; // net of the vessel, if weighed in one
  vesselId?: string | null; // what it was weighed in (§3g); with vesselWeightGrams
  vesselWeightGrams?: number | null; // the weight subtracted
  tdsPercent: number | null; // %
  actualTempC: number | null;
  stepTempShiftC?: number | null; // how far this brew moved the step temps that follow its water temp
  actualGrindSetting: number | null; // the dial number
  grindRpm?: number | null; // only with a variable-speed grinder
  beanWeightInGrams?: number | null; // beans weighed before grinding
  groundWeightOutGrams?: number | null; // grounds out: no more than in
  actualTimeSec: number;
  rating: number | null; // the coffee tasted on its own
  tastingNotes: string | null;
  drinkRating?: number | null; // the finished drink: only with a drinkId
  drinkTastingNotes?: string | null;
  quickTastes?: BrewLog['quickTastes']; // easy mode's one-tap verdicts
  // The Suggest parameters route whose values it used: both or neither (docs/api/brew-logs.md §6).
  suggestionId?: string | null;
  suggestionRoute?: number | null;
  // The experiment and option it's a cup of, both or neither (docs/api/experiments.md §6d).
  experimentId?: string | null;
  experimentOption?: string | null;
  experimentCountsAsBrew?: boolean; // also a normal brew
  // Taste attributes, 1–5 each (docs/api/brew-logs.md §6).
  sweetness?: number | null;
  acidity?: number | null;
  body?: number | null;
  bitterness?: number | null;
  clarity?: number | null;
  remindToRate?: boolean; // POST only: Rate later (docs/api/notifications.md §1b)
  steeping?: boolean; // a long cold brew: true when started, false to finish it
  steepTemp?: SteepTemp | null;
  dilutionRatio?: number | null; // served 1 : dilutionRatio
  dilutedWith?: DilutionWith | null;
  jarWaterGrams?: number | null; // a long batch diluted in the jar (brew-servings.md §6c)
  // POST only: the window it aims for, both ends or neither (left out, a
  // steep takes its recipe's).
  steepMinHours?: number | null;
  steepMaxHours?: number | null;
  expectedFinishMinSec?: number | null;
  expectedFinishMaxSec?: number | null;
}

const base = (workspaceId: string) => `/api/workspaces/${workspaceId}/brew-logs`;

// The Journal's status filter (docs/api/brew-logs.md §6, GET list).
export type BrewLogStatus = 'steeping' | 'unrated' | 'unanalyzed';
export interface BrewLogQuery {
  beanId?: string;
  recipeId?: string;
  brewerId?: string;
  mine?: boolean;
  styleId?: string; // the recipe's style
  status?: BrewLogStatus;
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
}

export const brewLogsApi = {
  // reminder: only when remindToRate was sent (queued, off or unavailable).
  create: (workspaceId: string, input: BrewLogInput) =>
    api.post<{ brewLog: BrewLog; reminder?: Reminder; steepReminder?: Reminder }>(base(workspaceId), input),
  get: (workspaceId: string, id: string) =>
    api.get<{ brewLog: BrewLog & { latestAnalysis: LlmAnalysis | null } }>(`${base(workspaceId)}/${id}`),
  // The quick repeat buttons: the newest brew of each of the last n different
  // things brewed, over every brew (docs/api/brew-logs.md, GET …/repeats).
  repeats: (workspaceId: string, by: RepeatButtonGroup, n = 3) =>
    api.get<{ brewLogs: BrewLog[] }>(`${base(workspaceId)}/repeats?${new URLSearchParams({ by, n: String(n) })}`),
  // from/to: ISO dates, the brews' own local dates (brew-logs.md).
  list: (workspaceId: string, query: BrewLogQuery = {}) => {
    const params = new URLSearchParams();
    if (query.beanId) params.set('beanId', query.beanId);
    if (query.recipeId) params.set('recipeId', query.recipeId);
    if (query.brewerId) params.set('brewerId', query.brewerId);
    if (query.mine) params.set('mine', '1');
    if (query.styleId) params.set('styleId', query.styleId);
    if (query.status) params.set('status', query.status);
    if (query.from) params.set('from', query.from);
    if (query.to) params.set('to', query.to);
    if (query.limit !== undefined) params.set('limit', String(query.limit));
    if (query.offset !== undefined) params.set('offset', String(query.offset));
    const qs = params.toString();
    return api.get<{ brewLogs: BrewLog[]; total: number }>(`${base(workspaceId)}${qs ? `?${qs}` : ''}`);
  },
  update: (workspaceId: string, id: string, input: Partial<BrewLogInput>) =>
    api.patch<{ brewLog: BrewLog }>(`${base(workspaceId)}/${id}`, input),
  // Also deletes the log's AI analyses (cascade).
  remove: (workspaceId: string, id: string) => api.delete(`${base(workspaceId)}/${id}`),
};

// "Suggest parameters" (docs/api/analysis.md §8b): ask (202, pending), then poll.
export const suggestionsApi = {
  request: (workspaceId: string, body: SuggestionRequest) =>
    api.post<{ suggestion: ParameterSuggestion }>(`/api/workspaces/${workspaceId}/parameter-suggestions`, body),
  get: (workspaceId: string, id: string) =>
    api.get<{ suggestion: ParameterSuggestion }>(`/api/workspaces/${workspaceId}/parameter-suggestions/${id}`),
  // Like or dislike it, or one route (route null: the whole suggestion); vote null takes it back.
  vote: (workspaceId: string, id: string, body: { route: number | null; vote: SuggestionVoteKind | null; reason?: string | null }) =>
    api.put<{ suggestion: ParameterSuggestion }>(`/api/workspaces/${workspaceId}/parameter-suggestions/${id}/feedback`, body),
  // What was sent to the AI (docs/api/analysis.md §8c).
  sent: (workspaceId: string, id: string) =>
    api.get<{ request: AiRequest | null }>(`/api/workspaces/${workspaceId}/parameter-suggestions/${id}/request`),
  // What asking would send, without asking (§8d).
  preview: (workspaceId: string, body: SuggestionRequest) =>
    api.post<{ request: AiRequest | null }>(`/api/workspaces/${workspaceId}/parameter-suggestions/preview`, body),
  // The coffee's brews counted, without the AI (§8b, "suggest-history").
  history: (workspaceId: string, beanId: string, current: { recipeId?: string | null; brewerId?: string | null; mine: boolean }) => {
    const q = new URLSearchParams();
    if (!current.mine) q.set('mine', '0'); // written only when off
    if (current.recipeId) q.set('recipeId', current.recipeId);
    if (current.brewerId) q.set('brewerId', current.brewerId);
    const qs = q.toString();
    return api.get<{ history: BrewHistory }>(`/api/workspaces/${workspaceId}/beans/${beanId}/suggest-history${qs ? `?${qs}` : ''}`);
  },
};

export const analysisApi = {
  // Queues an LLM analysis (202). Repeat requests while queued reuse the job (§8).
  // note: a one-off note for the AI (docs/api/auth.md §1c).
  request: (brewLogId: string, note?: string) =>
    api.post<{ status: 'queued'; jobId: string; message: string }>(`/api/brew-logs/${brewLogId}/analyze`, note ? { note } : undefined),
  // Was the suggestion useful? null takes the answer back (docs/api/analysis.md §8).
  rateAnalysis: (brewLogId: string, analysisId: string, helpful: boolean | null, reason: string | null = null) =>
    api.put<{ helpful: boolean | null; feedbackReason: string | null }>(`/api/brew-logs/${brewLogId}/analyses/${analysisId}/feedback`, { helpful, reason }),
  // What was sent to the AI (docs/api/analysis.md §8c).
  sent: (brewLogId: string, analysisId: string) =>
    api.get<{ request: AiRequest | null }>(`/api/brew-logs/${brewLogId}/analyses/${analysisId}/request`),
  // What analyzing would send, without analyzing (§8d).
  preview: (brewLogId: string, note?: string) =>
    api.post<{ request: AiRequest | null }>(`/api/brew-logs/${brewLogId}/analyze/preview`, note ? { note } : undefined),
};
