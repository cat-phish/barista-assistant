// The settings a grinder holds, who may rewrite them, and rewriting them all
// (docs/api/grinders.md §3b, "Changing the dial"). Call these in one
// transaction with the grinder locked: every save of a setting locks it too.
import { and, desc, eq, inArray, isNotNull, isNull, like, ne, or, sql, type SQL } from "drizzle-orm";
import type { MySqlColumn } from "drizzle-orm/mysql-core";
import { localBrewDate } from "@barista/shared/localDate";
import { aiChatMessages, aiChats, beans, brewLogs, experiments, parameterSuggestions, recipeGrindSettings, recipes, type ChatBrewProposal, type ChatProposal, type Grinder } from "@barista/shared/schema";
import type { Role } from "./auth/membership.js";
import type { db } from "./db.js";
import { workspaceZone } from "./zone.js";

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

// One setting a person saved, and where. id and name are the brew's (named
// after its bean), recipe's or experiment's.
export interface HeldSetting {
  kind: "brew" | "recipe" | "experiment" | "startingSetting" | "startingPoint" | "typicalSetting" | "settingMin" | "settingMax";
  id: string | null;
  name: string | null; // a starting point's or typical setting's method and style
  day: string | null; // a brew's own local day (CLAUDE.md rule 16)
  setting: number;
}

// Newest brew first, then recipes, experiments and the grinder's own.
export async function heldSettings(tx: Tx, grinder: Grinder): Promise<HeldSetting[]> {
  const zone = await workspaceZone(grinder.workspaceId, tx);
  const brews = await tx
    .select({ id: brewLogs.id, roaster: beans.roasterName, bean: beans.beanName, timestamp: brewLogs.timestamp, utcOffsetMinutes: brewLogs.utcOffsetMinutes, setting: brewLogs.actualGrindSetting })
    .from(brewLogs)
    .innerJoin(beans, eq(beans.id, brewLogs.beanId))
    .where(and(eq(brewLogs.grinderId, grinder.id), isNotNull(brewLogs.actualGrindSetting)))
    .orderBy(desc(brewLogs.timestamp), desc(brewLogs.id));
  const inRecipes = await tx
    .select({ id: recipes.id, name: recipes.name, setting: recipeGrindSettings.setting })
    .from(recipeGrindSettings)
    .innerJoin(recipes, eq(recipes.id, recipeGrindSettings.recipeId))
    .where(eq(recipeGrindSettings.grinderId, grinder.id))
    .orderBy(recipes.name);
  const runs = await tx
    .select({ id: experiments.id, name: experiments.name, setting: experiments.baseGrindSetting })
    .from(experiments)
    .where(and(eq(experiments.grinderId, grinder.id), isNotNull(experiments.baseGrindSetting)))
    .orderBy(desc(experiments.createdAt));
  const target = (p: { method: string; style: string | null }) => (p.style ? `${p.method} ${p.style}` : p.method);
  const own = (kind: HeldSetting["kind"], setting: number | null, name: string | null = null): HeldSetting[] => (setting === null ? [] : [{ kind, id: null, name, day: null, setting }]);
  return [
    ...brews.map((b): HeldSetting => ({ kind: "brew", id: b.id, name: `${b.roaster} ${b.bean}`, day: localBrewDate(b.timestamp, b.utcOffsetMinutes, zone), setting: b.setting! })),
    ...inRecipes.map((r): HeldSetting => ({ kind: "recipe", ...r, day: null })),
    ...runs.map((r): HeldSetting => ({ kind: "experiment", ...r, day: null, setting: r.setting! })),
    ...own("startingSetting", grinder.startingSetting),
    ...(grinder.startingPoints ?? []).flatMap((p) => own("startingPoint", p.setting, target(p))),
    ...(grinder.typicalSettings ?? []).flatMap((t) => [...own("typicalSetting", t.from, target(t)), ...own("typicalSetting", t.to, target(t))]),
    ...own("settingMin", grinder.settingMin),
    ...own("settingMax", grinder.settingMax),
  ];
}

// Owners always; a barista only when every brew and experiment with a setting
// is their own (GRIND-DIAL-26, GRINDER-DATA-37). One whose person deleted
// their account is nobody's. only: the ids of what is rewritten, when that isn't all of it.
export async function mayRewrite(tx: Tx, grinderId: string, who: { userId: string; role: Role }, only?: { brews: string[]; experiments: string[] }): Promise<boolean> {
  if (who.role === "owner") return true;
  const notMine = (column: MySqlColumn) => or(isNull(column), ne(column, who.userId));
  const [brew] = await tx.select({ id: brewLogs.id }).from(brewLogs).where(and(eq(brewLogs.grinderId, grinderId), isNotNull(brewLogs.actualGrindSetting), notMine(brewLogs.userId), only && inArray(brewLogs.id, only.brews))).limit(1);
  const [run] = await tx.select({ id: experiments.id }).from(experiments).where(and(eq(experiments.grinderId, grinderId), isNotNull(experiments.baseGrindSetting), notMine(experiments.userId), only && inArray(experiments.id, only.experiments))).limit(1);
  return !brew && !run;
}

// The settings the AI gave for it, which nobody can edit: suggestions with
// their routes, and chat proposal cards. Chats are private: never name them.
export async function aiSettings(tx: Tx, grinder: Grinder) {
  const suggestions = await tx
    .select({ id: parameterSuggestions.id, grindSetting: parameterSuggestions.grindSetting, routes: parameterSuggestions.routes })
    .from(parameterSuggestions)
    .where(eq(parameterSuggestions.grinderId, grinder.id))
    .for("update");
  const chats = tx.select({ id: aiChats.id }).from(aiChats).where(eq(aiChats.workspaceId, grinder.workspaceId));
  const messages = await tx
    .select({ id: aiChatMessages.id, proposals: aiChatMessages.proposals })
    .from(aiChatMessages)
    .where(and(inArray(aiChatMessages.chatId, chats), like(aiChatMessages.proposals, `%${grinder.id}%`)))
    .for("update");
  const isCard = (p: ChatProposal): p is ChatBrewProposal & { grindSetting: number } => p.kind === "brew" && p.grinderId === grinder.id && p.grindSetting !== null;
  const settings = [
    ...suggestions.flatMap((s) => [s.grindSetting, ...(s.routes ?? []).map((r) => r.grindSetting)]),
    ...messages.flatMap((m) => (m.proposals ?? []).map((p) => (isCard(p) ? p.grindSetting : null))),
  ].filter((s) => s !== null);
  return { suggestions, messages, isCard, settings };
}

// Every setting in a column at once, so a new value is never read as an old one.
function swap(column: MySqlColumn, settings: number[], to: (setting: number) => number): SQL | null {
  const changed = [...new Set(settings)].filter((s) => to(s) !== s);
  if (changed.length === 0) return null;
  return sql`CASE ${column} ${sql.join(changed.map((s) => sql`WHEN ${s} THEN ${to(s)}`), sql` `)} ELSE ${column} END`;
}

// Writes the new settings of the brews, recipes and experiments in held, and no
// others. The grinder's own are the caller's, who saves the grinder.
export async function rewriteHeld(tx: Tx, grinderId: string, held: HeldSetting[], to: (setting: number) => number): Promise<void> {
  const of = (kind: HeldSetting["kind"]) => held.filter((h) => h.kind === kind).map((h) => h.setting);
  const ids = (kind: HeldSetting["kind"]) => held.filter((h) => h.kind === kind).map((h) => h.id!);
  const brews = swap(brewLogs.actualGrindSetting, of("brew"), to);
  if (brews) await tx.update(brewLogs).set({ actualGrindSetting: brews }).where(and(eq(brewLogs.grinderId, grinderId), inArray(brewLogs.id, ids("brew"))));
  const inRecipes = swap(recipeGrindSettings.setting, of("recipe"), to);
  if (inRecipes) await tx.update(recipeGrindSettings).set({ setting: inRecipes }).where(and(eq(recipeGrindSettings.grinderId, grinderId), inArray(recipeGrindSettings.recipeId, ids("recipe"))));
  const runs = swap(experiments.baseGrindSetting, of("experiment"), to);
  if (runs) await tx.update(experiments).set({ baseGrindSetting: runs }).where(and(eq(experiments.grinderId, grinderId), inArray(experiments.id, ids("experiment"))));
}

// null empties a setting; a card then has no grind.
export async function rewriteAi(tx: Tx, { suggestions, messages, isCard }: Awaited<ReturnType<typeof aiSettings>>, to: (setting: number) => number | null): Promise<void> {
  const next = (setting: number | null) => (setting === null ? null : to(setting));
  for (const s of suggestions) {
    const routes = s.routes && s.routes.map((r) => ({ ...r, grindSetting: next(r.grindSetting) }));
    await tx.update(parameterSuggestions).set({ grindSetting: next(s.grindSetting), routes }).where(eq(parameterSuggestions.id, s.id));
  }
  for (const m of messages) {
    const proposals = (m.proposals ?? []).map((p) => {
      if (!isCard(p)) return p;
      const grindSetting = to(p.grindSetting);
      return { ...p, grindSetting, ...(grindSetting === null ? { grinderId: null, grinderLabel: null } : {}) };
    });
    await tx.update(aiChatMessages).set({ proposals }).where(eq(aiChatMessages.id, m.id));
  }
}
