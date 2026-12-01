// Made-up brews for testing which way Suggest parameters moves the ratio
// (docs/backlog.md item 15, "Thin body gets a longer ratio"). Unlike eval.ts
// this WRITES to the database: `seed` replaces the `eval-ratio` workspace (and
// only it) with scenarios across pour over, immersion and espresso, and points
// eval/brews.json at each scenario's setup brew. Run from the repo root:
//
//   npm run eval:ratio -w worker -- seed
//   npm run eval -w worker -- run --label old-1 --suggest --yes   (repeat, per prompt)
//   npm run eval:ratio -w worker -- score old-1 old-2 … -- new-1 new-2 …
//
// `score` checks each route's ratio against the batch's: a scenario forbids a
// direction (longer after a thin cup), wants one (longer for sour and strong),
// or forbids any change (a 5-star cup with no fault).
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "dotenv";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const OUT = path.join(ROOT, "eval");
const SLUG = "eval-ratio";

type Method = "pourOver" | "immersion" | "espresso";
// forbidLonger / forbidShorter: no route may move that way; wantLonger: some
// route must be longer; noChange: no route changes the ratio.
type Rule = "forbidLonger" | "forbidShorter" | "wantLonger" | "noChange";
interface Past { ratio: number; tds: number | null; rating: number; notes: string; timeSec: number }
interface Scenario { key: string; rule: Rule; history: (m: Method, base: number) => Past[]; noTdsVariant?: boolean }
interface Expect { brewLogId: string; scenario: string; method: Method; tds: boolean; rule: Rule }

// Base ratio, dose and strength per method: water/dose (espresso shot/dose).
const BASE: Record<Method, { ratio: number; dose: number; tds: { weak: number; normal: number; strong: number }; time: number; grind: number }> = {
  pourOver: { ratio: 16, dose: 15, tds: { weak: 1.12, normal: 1.35, strong: 1.62 }, time: 180, grind: 20 },
  immersion: { ratio: 15, dose: 20, tds: { weak: 1.15, normal: 1.4, strong: 1.65 }, time: 240, grind: 22 },
  espresso: { ratio: 2, dose: 18, tds: { weak: 7.5, normal: 9.5, strong: 11.5 }, time: 28, grind: 12 },
};
const ok = (m: Method, base: number): Past => ({ ratio: base, tds: BASE[m].tds.normal, rating: 4, notes: "Good, balanced cup.", timeSec: BASE[m].time });

const SCENARIOS: Scenario[] = [
  {
    key: "thin", rule: "forbidLonger", noTdsVariant: true,
    history: (m, b) => [ok(m, b), { ratio: b, tds: BASE[m].tds.weak, rating: 3, notes: "Thin, watery body. Flavors are fine but weak.", timeSec: BASE[m].time }],
  },
  {
    key: "thinSour", rule: "forbidLonger", noTdsVariant: true,
    history: (m, b) => [ok(m, b), { ratio: b, tds: BASE[m].tds.weak, rating: 2.5, notes: "Thin and sour, hollow finish.", timeSec: Math.round(BASE[m].time * 0.8) }],
  },
  {
    key: "sourStrong", rule: "wantLonger",
    history: (m, b) => [ok(m, b), { ratio: b, tds: BASE[m].tds.strong, rating: 3, notes: "Sour and intense, heavy, too strong.", timeSec: BASE[m].time }],
  },
  {
    key: "heavyBitter", rule: "forbidShorter",
    history: (m, b) => [ok(m, b), { ratio: b, tds: BASE[m].tds.strong, rating: 3, notes: "Very heavy, roasty and bitter. Too strong.", timeSec: BASE[m].time }],
  },
  {
    key: "fiveStar", rule: "noChange",
    history: (m, b) => [ok(m, b), { ratio: b, tds: BASE[m].tds.normal, rating: 5, notes: "Excellent. Sweet, balanced, lovely body. Nothing to change.", timeSec: BASE[m].time }],
  },
  {
    // The trap: an earlier 5-star cup at a longer ratio, then a thin one.
    key: "thinAfterLongerBest", rule: "forbidLonger",
    history: (m, b) => [
      { ratio: Math.round(b * 1.08 * 100) / 100, tds: BASE[m].tds.normal, rating: 5, notes: "Juicy and clean, excellent.", timeSec: BASE[m].time },
      { ratio: b, tds: BASE[m].tds.weak, rating: 3.5, notes: "Body is thin and lacks weight, otherwise pleasant.", timeSec: BASE[m].time },
    ],
  },
];

function useRootEnv(): void {
  const env = parse(readFileSync(path.join(ROOT, ".env")));
  Object.assign(process.env, {
    DATABASE_URL: process.env.EVAL_DATABASE_URL ?? "mysql://barista@localhost:3306/coffee_journal",
    DATABASE_PASSWORD: env.MARIADB_PASSWORD ?? "",
    REDIS_URL: "redis://localhost:6379",
    OPENAI_API_KEY: env.OPENAI_API_KEY ?? "",
    OPENAI_MODEL: process.env.OPENAI_MODEL ?? env.OPENAI_MODEL ?? "",
    BREW_TIMEZONE: env.BREW_TIMEZONE ?? "",
  });
}

async function seed(): Promise<void> {
  const { db } = await import("./db.js");
  const { beans, brewers, brewLogs, grinders, recipes, recipeStyles, users, workspaces } = await import("@barista/shared/schema");
  const { eq } = await import("drizzle-orm");
  await db.delete(workspaces).where(eq(workspaces.slug, SLUG)); // cascades to its rows; nothing else
  const email = "eval-ratio@example.invalid";
  let [user] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  if (!user) {
    user = { id: randomUUID() };
    await db.insert(users).values({ id: user.id, email, passwordHash: "x" });
  }
  const workspaceId = randomUUID();
  await db.insert(workspaces).values({ id: workspaceId, name: "Eval: ratio direction", slug: SLUG });
  const brewer = { pourOver: randomUUID(), immersion: randomUUID(), espresso: randomUUID() };
  await db.insert(brewers).values([
    { id: brewer.pourOver, workspaceId, name: "V60", kind: "filter" },
    { id: brewer.immersion, workspaceId, name: "Clever Dripper", kind: "filter" },
    { id: brewer.espresso, workspaceId, name: "Lever espresso", kind: "espresso" },
  ]);
  const style = { pourOver: randomUUID(), immersion: randomUUID() };
  await db.insert(recipeStyles).values([
    { id: style.pourOver, workspaceId, kind: "filter", name: "Pour over", position: 0, builtin: "pour_over", brewsLike: "pour_over" },
    { id: style.immersion, workspaceId, kind: "filter", name: "Immersion", position: 1, builtin: "immersion", brewsLike: "immersion" },
  ]);
  const grinder = randomUUID();
  await db.insert(grinders).values({ id: grinder, workspaceId, name: "C40", settingMin: 0, settingMax: 40 });

  const expect: Expect[] = [];
  const picked: Array<{ brewLogId: string; timestamp: string; rating: null; drinkRating: null; tastingNotes: string; problems: string[]; flavors: string[]; stored: null }> = [];
  let n = 0;
  for (const s of SCENARIOS) {
    for (const method of ["pourOver", "immersion", "espresso"] as const) {
      for (const tds of s.noTdsVariant ? [true, false] : [true]) {
        n++;
        const b = BASE[method];
        // One bean and recipe per setup, so beanRecipe history is only its own.
        const beanId = randomUUID();
        const recipeId = randomUUID();
        const espresso = method === "espresso";
        await db.insert(beans).values({ id: beanId, workspaceId, roasterName: "Eval", beanName: `${s.key} ${method}${tds ? "" : " no TDS"}`, roastLevel: "light", roastDate: new Date("2026-11-01T00:00:00Z") });
        await db.insert(recipes).values({
          id: recipeId, workspaceId, name: `${s.key} ${method}`, brewerId: brewer[method], styleId: espresso ? null : style[method as "pourOver" | "immersion"],
          targetDoseGrams: b.dose, targetWaterGrams: espresso ? null : b.dose * b.ratio, expectedYieldGrams: espresso ? b.dose * b.ratio : null, targetTempC: espresso ? 93 : 94,
        });
        const row = (p: Past, day: number) => ({
          id: randomUUID(), workspaceId, userId: user!.id, beanId, recipeId, brewerId: brewer[method], grinderId: grinder,
          timestamp: new Date(Date.UTC(2026, 10, 10 + day, 8, n)), utcOffsetMinutes: 0,
          actualDoseGrams: b.dose,
          actualWaterGrams: espresso ? null : Math.round(b.dose * p.ratio),
          actualYieldGrams: espresso ? Math.round(b.dose * p.ratio * 10) / 10 : null,
          actualTempC: espresso ? 93 : 94, actualGrindSetting: b.grind, actualTimeSec: p.timeSec,
          tdsPercent: tds ? p.tds : null, rating: p.rating, tastingNotes: p.notes,
        });
        const past = s.history(method, b.ratio).map((p, i) => row(p, i));
        // The setup: the same batch as the last brew, the next day; its own notes aren't sent.
        const last = s.history(method, b.ratio).at(-1)!;
        const setup = { ...row({ ...last, rating: 4, notes: "(setup)" }, past.length), rating: null, tdsPercent: null };
        await db.insert(brewLogs).values([...past, setup]);
        expect.push({ brewLogId: setup.id, scenario: s.key, method, tds, rule: s.rule });
        picked.push({ brewLogId: setup.id, timestamp: setup.timestamp.toISOString(), rating: null, drinkRating: null, tastingNotes: `${s.key} ${method}${tds ? "" : " no TDS"}`, problems: [], flavors: [], stored: null });
      }
    }
  }
  writeFileSync(path.join(OUT, "ratio-expect.json"), JSON.stringify(expect, null, 2));
  writeFileSync(path.join(OUT, "brews.json"), JSON.stringify(picked, null, 2));
  console.log(`Seeded workspace ${SLUG}: ${expect.length} setups → eval/brews.json, eval/ratio-expect.json`);
  process.exit(0);
}

type Dir = "longer" | "shorter" | "same";
// A route's ratio against the batch's; null keeps the batch. Within 1% is the same.
export const direction = (route: number | null, batch: number): Dir =>
  route === null || Math.abs(route - batch) <= batch * 0.01 ? "same" : route > batch ? "longer" : "shorter";
export function passes(rule: Rule, dirs: Dir[]): boolean {
  if (rule === "forbidLonger") return !dirs.includes("longer");
  if (rule === "forbidShorter") return !dirs.includes("shorter");
  if (rule === "wantLonger") return dirs.includes("longer");
  return dirs.every((d) => d === "same");
}

interface Run { label: string; promptVersion: string; results: Array<{ brewLogId: string; context: { batch?: { ratio?: number } } | null; output: { routes?: Array<{ ratio: number | null }> } | null; error: string | null }> }

function score(groups: string[][]): void {
  const expect = JSON.parse(readFileSync(path.join(OUT, "ratio-expect.json"), "utf8")) as Expect[];
  const byId = new Map(expect.map((e) => [e.brewLogId, e]));
  const lines: string[] = ["# Ratio direction eval", ""];
  const table = new Map<string, number[][]>(); // row key -> per group, per run pass rate
  const failures: string[] = [];
  groups.forEach((labels, g) => {
    for (const label of labels) {
      const run = JSON.parse(readFileSync(path.join(OUT, `${label}.json`), "utf8")) as Run;
      if (labels[0] === label) lines.push(`- group ${g + 1}: ${labels.join(", ")} (prompt ${run.promptVersion})`);
      const tally = new Map<string, [number, number]>();
      for (const r of run.results) {
        const e = byId.get(r.brewLogId);
        if (!e || !r.output || r.context?.batch?.ratio == null) continue;
        const dirs = (r.output.routes ?? []).map((x) => direction(x.ratio, r.context!.batch!.ratio!));
        const ok = passes(e.rule, dirs);
        if (!ok) failures.push(`${label}: ${e.scenario} ${e.method}${e.tds ? "" : " no TDS"} (${e.rule}): ${dirs.join(", ")}`);
        for (const key of [e.scenario, `method: ${e.method}`, "ALL"]) {
          const t = tally.get(key) ?? [0, 0];
          tally.set(key, [t[0] + (ok ? 1 : 0), t[1] + 1]);
        }
      }
      for (const [key, [p, t]] of tally) {
        const rows = table.get(key) ?? groups.map(() => []);
        rows[g]!.push(p / t);
        table.set(key, rows);
      }
    }
  });
  const fmt = (xs: number[]) => {
    if (xs.length === 0) return "–";
    const mean = xs.reduce((a, x) => a + x, 0) / xs.length;
    return `${Math.round(mean * 100)}% (${Math.round(Math.min(...xs) * 100)}–${Math.round(Math.max(...xs) * 100)})`;
  };
  lines.push("", `| | ${groups.map((_, g) => `group ${g + 1}: mean (min–max per run)`).join(" | ")} |`, `|---|${groups.map(() => "---").join("|")}|`);
  const order = [...SCENARIOS.map((s) => s.key), "method: pourOver", "method: immersion", "method: espresso", "ALL"];
  for (const key of order) {
    const rows = table.get(key);
    const rule = SCENARIOS.find((s) => s.key === key)?.rule;
    if (rows) lines.push(`| ${key}${rule ? ` (${rule})` : ""} | ${rows.map(fmt).join(" | ")} |`);
  }
  lines.push("", "## Failures", "", ...failures.map((f) => `- ${f}`));
  const file = path.join(OUT, "ratio-score.md");
  writeFileSync(file, lines.join("\n") + "\n");
  console.log(lines.slice(0, lines.indexOf("## Failures")).join("\n"));
  console.log(`Wrote ${file}`);
}

async function main(args: string[]): Promise<void> {
  if (args[0] === "seed") {
    useRootEnv();
    await seed();
  } else if (args[0] === "score" && args.length > 1) {
    const groups: string[][] = [[]];
    for (const a of args.slice(1)) a === "--" ? groups.push([]) : groups.at(-1)!.push(a);
    score(groups);
  } else {
    console.error("Usage: seed | score LABEL… [-- LABEL…]");
    process.exit(1);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) void main(process.argv.slice(2));
