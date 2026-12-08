import { and, eq, gte, inArray, isNull, lt } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { sendNotification } from "@barista/shared/notify";
import { periodLabel, periodOf, previousPeriod, addDays, type RecapKind, type RecapPeriod } from "@barista/shared/recapPeriods";
import { beans, brewers, brewLogs, userPreferences, recaps, users, workspaceMembers, workspaces, type UserPreferences, type WorkspaceSettings } from "@barista/shared/schema";
import { sendWebPush } from "@barista/shared/webPush";
import { config } from "./config.js";
import { db } from "./db.js";
import { localBrewDate } from "./localDate.js";
import { deliver } from "./reminders.js";
import { settingsZone } from "./zone.js";
import { resolveAi } from "./ai/resolve.js";
import { RECAP_SUMMARY_JOB, RECAP_SUMMARY_QUEUE, recapSummaryJobId, type RecapSummaryJobData } from "@barista/shared/jobs";
import { failRecapSummary } from "./recapSummary.js";
import { producerQueue } from "./producer.js";

// Recap notifications (docs/api/notifications.md §1b, "Recaps"). Every
// quarter hour the tick looks for people whose local time has reached
// recapNotifyTime on the first day of a new week, month or year, and sends one
// notification per workspace they brewed in during the period just ended.
// A recaps row (scope "mine") claims each, so none goes twice. Only that
// day: a server down all day skips it (the banner and Insights still have it).

type Send = typeof sendNotification;
type Push = typeof sendWebPush;

// The day and "HH:MM" at that moment in a time zone.
export function zonedNow(now: Date, zone: string): { day: string; time: string } {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return { day: `${get("year")}-${get("month")}-${get("day")}`, time: `${get("hour")}:${get("minute")}` };
}

// The zone a person's recaps follow in a workspace: their own (from their
// device), else the workspace's, else BREW_TIMEZONE, else UTC.
export const recapZone = (prefs: UserPreferences, settings: Partial<WorkspaceSettings> | null): string => prefs.timeZone ?? settingsZone(settings) ?? "UTC";

// What the tick does for a kind: send it (recapPushes) and/or write its
// summary first (recapAutoSummaries). Neither: nothing. On 1 January the
// monthly and yearly pushes go as one ("Your monthly and yearly recaps are ready.").
const TICK_KINDS = ["weekly", "monthly", "yearly"] as const satisfies readonly RecapKind[];
const pushes = (prefs: UserPreferences, kind: RecapKind) => prefs.recapPushes[kind];
const TITLES: Record<RecapKind, string> = { weekly: "Your week in coffee", monthly: "Your month in coffee", yearly: "Your year in coffee" };
const tickWants = (prefs: UserPreferences, kind: RecapKind) => pushes(prefs, kind) || prefs.recapAutoSummaries[kind];

// The periods due now for this person in that zone: the one just ended, for
// each kind the tick handles, when today starts a new one and their time has come.
export function recapsDueNow(prefs: UserPreferences, now: Date, zone: string): Array<{ kind: RecapKind; period: RecapPeriod }> {
  const kinds = TICK_KINDS.filter((kind) => tickWants(prefs, kind));
  if (kinds.length === 0) return [];
  const { day, time } = zonedNow(now, zone);
  if (time < prefs.recapNotifyTime) return [];
  return kinds.flatMap((kind) => {
    const current = periodOf(kind, day, prefs.weekStartsOn);
    return current.start === day ? [{ kind, period: previousPeriod(kind, current, prefs.weekStartsOn) }] : [];
  });
}

interface RecapBrew {
  id: string;
  workspaceId: string;
  workspaceName: string;
  day: string;
  rating: number | null;
  beanName: string;
  brewerName: string | null;
  experiment: boolean; // an experiment's cup (docs/api/experiments.md §6d)
  counts: boolean; // counts as a brew: not an experiment's, or ticked to count too
}

// The person's brews in the period, in workspaces they're still in. A brew's
// day is its local date as Insights counts it (docs/api/stats.md §11).
async function brewsIn(userId: string, period: RecapPeriod, workspaceIds: readonly string[]): Promise<RecapBrew[]> {
  const rows = await db
    .select({
      id: brewLogs.id,
      workspaceId: brewLogs.workspaceId,
      workspaceName: workspaces.name,
      timestamp: brewLogs.timestamp,
      utcOffsetMinutes: brewLogs.utcOffsetMinutes,
      rating: brewLogs.rating,
      beanName: beans.beanName,
      brewerName: brewers.name,
      experimentOption: brewLogs.experimentOption, // marks a cup, even once its experiment is deleted
      experimentCountsAsBrew: brewLogs.experimentCountsAsBrew,
    })
    .from(brewLogs)
    .innerJoin(workspaceMembers, and(eq(workspaceMembers.workspaceId, brewLogs.workspaceId), eq(workspaceMembers.userId, userId)))
    .innerJoin(workspaces, eq(workspaces.id, brewLogs.workspaceId))
    .innerJoin(beans, eq(beans.id, brewLogs.beanId))
    .leftJoin(brewers, eq(brewers.id, brewLogs.brewerId))
    // A day either side covers every UTC offset.
    .where(and(eq(brewLogs.userId, userId), inArray(brewLogs.workspaceId, [...workspaceIds]), gte(brewLogs.timestamp, new Date(`${addDays(period.start, -1)}T00:00:00Z`)), lt(brewLogs.timestamp, new Date(`${addDays(period.end, 2)}T00:00:00Z`))));
  return rows
    .map(({ experimentOption, experimentCountsAsBrew, ...r }) => ({
      ...r,
      rating: r.rating === null ? null : Number(r.rating),
      day: localBrewDate(r.timestamp, r.utcOffsetMinutes, null),
      experiment: experimentOption !== null,
      counts: experimentOption === null || experimentCountsAsBrew,
    }))
    .filter((r) => r.day >= period.start && r.day <= period.end)
    .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
}

const stars = (n: number) => (n % 1 ? n.toFixed(1) : String(n));

// "2–8 Nov · 12 brews · 3 experiments · avg 3.9 · best 4.5, Kenya Nyeri on
// the V60". Experiment cups are counted apart; the ratings are the brews'.
export function recapMessage(kind: RecapKind, period: RecapPeriod, list: readonly Pick<RecapBrew, "rating" | "beanName" | "brewerName" | "experiment" | "counts">[]): string {
  const brews = list.filter((b) => b.counts);
  const experiments = list.filter((b) => b.experiment).length;
  const parts = [periodLabel(kind, period), `${brews.length} ${brews.length === 1 ? "brew" : "brews"}`];
  if (experiments) parts.push(`${experiments} ${experiments === 1 ? "experiment" : "experiments"}`);
  const rated = brews.filter((b): b is typeof b & { rating: number } => b.rating !== null);
  if (rated.length) {
    parts.push(`avg ${(rated.reduce((n, b) => n + b.rating, 0) / rated.length).toFixed(1)}`);
    const top = Math.max(...rated.map((b) => b.rating));
    const best = rated.filter((b) => b.rating === top).at(-1)!; // the newest of the best
    parts.push(`best ${stars(top)}, ${best.beanName}${best.brewerName ? ` on the ${best.brewerName}` : ""}`);
  }
  return parts.join(" · ");
}

// Takes the send for this period and workspace: the row's id, or null if
// it's already gone.
async function claim(workspaceId: string, userId: string, kind: RecapKind, periodStart: string): Promise<string | null> {
  await db
    .insert(recaps)
    .values({ id: randomUUID(), workspaceId, userId, kind, periodStart, scope: "mine" })
    .onDuplicateKeyUpdate({ set: { workspaceId } }); // already there: keep it
  const key = and(eq(recaps.workspaceId, workspaceId), eq(recaps.userId, userId), eq(recaps.kind, kind), eq(recaps.periodStart, periodStart), eq(recaps.scope, "mine"));
  const [result] = await db.update(recaps).set({ notifiedAt: new Date(), updatedAt: new Date() }).where(and(key, isNull(recaps.notifiedAt)));
  if (result.affectedRows === 0) return null;
  const [row] = await db.select({ id: recaps.id, status: recaps.status }).from(recaps).where(key);
  // "": claimed, but a summary was already asked for (done, failed or on its way): never twice.
  return row ? (row.status === "none" ? row.id : "") : null;
}

// recapAutoSummaries (docs/api/recaps.md §11c): when the workspace has AI,
// the row goes pending and its summary is queued on the recap-summary queue
// (the same job Write summary queues), so the tick never waits on the AI.
// A failure is recorded on the row (Try again in the recap) and doesn't stop
// the notification.
export async function autoSummary(recapId: string, workspaceId: string): Promise<void> {
  if (!recapId) return;
  if (!(await resolveAi(workspaceId).then(() => true, () => false))) return;
  await db.update(recaps).set({ status: "pending", error: null, updatedAt: new Date() }).where(eq(recaps.id, recapId));
  try {
    await producerQueue<RecapSummaryJobData>(RECAP_SUMMARY_QUEUE).add(RECAP_SUMMARY_JOB, { recapId }, {
      jobId: recapSummaryJobId(recapId),
      attempts: 2,
      backoff: { type: "exponential", delay: 5000 },
      removeOnComplete: true,
      removeOnFail: true,
    });
  } catch (err) {
    await failRecapSummary(recapId, err instanceof Error ? err.message.slice(0, 200) : String(err));
  }
}
async function unclaim(workspaceId: string, userId: string, kind: RecapKind, periodStart: string): Promise<void> {
  await db
    .update(recaps)
    .set({ notifiedAt: null })
    .where(and(eq(recaps.workspaceId, workspaceId), eq(recaps.userId, userId), eq(recaps.kind, kind), eq(recaps.periodStart, periodStart), eq(recaps.scope, "mine")));
}

export interface RecapTickResult {
  sent: number;
  failed: number;
}

// One tick. A person or workspace failing doesn't stop the others; a send
// that fails is let go, so the next tick that day tries again.
export async function processRecapTick(now: Date = new Date(), send: Send = sendNotification, push: Push = sendWebPush): Promise<RecapTickResult> {
  const people = await db.select({ id: users.id, preferences: users.preferences }).from(users);
  let sent = 0;
  let failed = 0;
  for (const person of people) {
    const prefs = userPreferences(person.preferences ?? null);
    if (!TICK_KINDS.some((kind) => tickWants(prefs, kind))) continue;
    // Their workspaces, grouped by the zone recaps follow in each.
    const memberships = await db
      .select({ workspaceId: workspaceMembers.workspaceId, settings: workspaces.settings })
      .from(workspaceMembers)
      .innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
      .where(eq(workspaceMembers.userId, person.id));
    const byZone = new Map<string, string[]>();
    for (const m of memberships) {
      const zone = recapZone(prefs, m.settings);
      byZone.set(zone, [...(byZone.get(zone) ?? []), m.workspaceId]);
    }
    const due = [...byZone].flatMap(([zone, ids]) => recapsDueNow(prefs, now, zone).map((d) => ({ ...d, ids })));
    // Claimed and summarised first; then the pushes, per workspace.
    const toSend = new Map<string, Array<{ kind: RecapKind; period: RecapPeriod; list: RecapBrew[]; many: boolean }>>();
    for (const { kind, period, ids } of due) {
      try {
        const brews = await brewsIn(person.id, period, ids);
        const byWorkspace = new Map<string, RecapBrew[]>();
        for (const b of brews) byWorkspace.set(b.workspaceId, [...(byWorkspace.get(b.workspaceId) ?? []), b]);
        for (const [workspaceId, list] of byWorkspace) {
          const recapId = await claim(workspaceId, person.id, kind, period.start);
          if (recapId === null) continue;
          if (prefs.recapAutoSummaries[kind]) await autoSummary(recapId, workspaceId);
          if (!pushes(prefs, kind)) continue; // summary only: claimed, nothing sent
          toSend.set(workspaceId, [...(toSend.get(workspaceId) ?? []), { kind, period, list, many: byWorkspace.size > 1 }]);
        }
      } catch (err) {
        failed++;
        console.error(`Recap for ${person.id} failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    for (const [workspaceId, items] of toSend) {
      // The month and the year together as one; anything else (a week) on its own.
      const year = items.find((i) => i.kind === "yearly");
      const month = items.find((i) => i.kind === "monthly");
      const groups = year && month ? [[month, year], ...items.filter((i) => i !== year && i !== month).map((i) => [i])] : items.map((i) => [i]);
      for (const group of groups) {
        const lead = group.at(-1)!; // the year when together
        const text = group.length > 1 ? "Your monthly and yearly recaps are ready." : recapMessage(lead.kind, lead.period, lead.list);
        const query = `kind=${lead.kind}&start=${lead.period.start}&ws=${workspaceId}`;
        const undo = () => Promise.all(group.map((g) => unclaim(workspaceId, person.id, g.kind, g.period.start)));
        try {
          const result = await deliver(
            person.id,
            {
              title: group.length > 1 ? "Your month and year in coffee" : TITLES[lead.kind],
              message: group.some((g) => g.many) ? `${lead.list[0]!.workspaceName} · ${text}` : text,
              url: config.appUrl ? `${config.appUrl}/insights/recap?${query}` : null,
            },
            send,
            push,
          );
          if (result.status === "sent") sent++;
          else await undo(); // no channel yet: a later tick may have one
        } catch (err) {
          failed++;
          await undo();
          console.error(`Recap for ${person.id} (${group.map((g) => `${g.kind} ${g.period.start}`).join(", ")}) not sent: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }
  }
  return { sent, failed };
}
