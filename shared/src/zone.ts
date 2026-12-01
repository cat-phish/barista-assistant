// A workspace's time zone (CLAUDE.md rule 16, docs/api/workspaces.md §2
// timeZone): its own setting, else the server's BREW_TIMEZONE, else null (UTC).
import { parseTimeZone } from "./localDate.js";
import { DEFAULT_WORKSPACE_SETTINGS, withDefaults, type WorkspaceSettings } from "./schema.js";

export function settingsZone(settings: Partial<WorkspaceSettings> | null | undefined): string | null {
  return withDefaults(DEFAULT_WORKSPACE_SETTINGS, settings ?? null).timeZone ?? parseTimeZone(process.env.BREW_TIMEZONE);
}
