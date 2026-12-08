// What was sent to the AI (docs/api/analysis.md §8c) is only read on its own
// (GET …/request): analyses and suggestions are returned without it, saying
// whether there is one.
import { getTableColumns, sql, type SQLWrapper } from "drizzle-orm";
import { AI_REQUEST_REDACTION_VERSION, llmAnalyses, parameterSuggestions, type AiRequest, type LlmAnalysis, type ParameterSuggestion, type SavedAiRequest } from "@barista/shared/schema";
import { z } from "zod";

export const savedAiRequestSchema = z.object({
  sections: z.array(z.string()),
  system: z.string(),
  input: z.record(z.string(), z.unknown()),
  redactionVersion: z.literal(AI_REQUEST_REDACTION_VERSION).optional(),
}).strict().nullable().transform((request) => request?.redactionVersion === AI_REQUEST_REDACTION_VERSION ? request : null);

// Older snapshots can contain arbitrary personal text in the system prompt.
export function visibleAiRequest(request: SavedAiRequest | null): AiRequest | null {
  if (request?.redactionVersion !== AI_REQUEST_REDACTION_VERSION) return null;
  const { sections, system, input } = request;
  return { sections, system, input };
}

const hasVisibleRequest = (column: SQLWrapper) =>
  sql<boolean>`COALESCE(JSON_EXTRACT(${column}, '$.redactionVersion') = ${AI_REQUEST_REDACTION_VERSION}, FALSE)`.mapWith(Boolean);

const { request: _analysisRequest, ...analysisColumns } = getTableColumns(llmAnalyses);
export const ANALYSIS_COLUMNS = { ...analysisColumns, hasRequest: hasVisibleRequest(llmAnalyses.request) };
export type AnalysisRow = Omit<LlmAnalysis, "request"> & { hasRequest: boolean };

const { request: _suggestionRequest, ...suggestionColumns } = getTableColumns(parameterSuggestions);
export const SUGGESTION_COLUMNS = { ...suggestionColumns, hasRequest: hasVisibleRequest(parameterSuggestions.request) };
export type SuggestionRow = Omit<ParameterSuggestion, "request"> & { hasRequest: boolean };
