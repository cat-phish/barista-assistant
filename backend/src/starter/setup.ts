import { randomUUID } from "node:crypto";
import { brewerMethods, brewers, drinkCategories, workspaces } from "@barista/shared/schema";
import { eq, max } from "drizzle-orm";
import { z } from "zod";
import { checkBackup } from "../backup.js";
import { db } from "../db.js";
import { MAX_STARTING_POINTS } from "../grinderStart.js";
import { MATCH_KEYS, selectExport, writeImport, type ExportFile } from "../listImport.js";
import { grindSettingSchema } from "../validation.js";
import starterJson from "./starter.json" with { type: "json" };

const starter = starterJson as ExportFile;
const name = z.string().trim().min(1).max(100);
// A brewer's generic starter recipe shares its id; the others are named recipes (STARTER-EXTRAS-1).
const namedRecipes = starterJson.tables.recipes.filter((recipe) => recipe.id !== recipe.brewerId);
const names = <T extends { name: string }>(rows: T[]) => z.array(z.enum(rows.map((row) => row.name))).max(rows.length).default([]);

export const setupSchema = z.strictObject({
  brewers: z.array(z.enum(starterJson.tables.brewers.map((brewer) => brewer.name))).max(starterJson.tables.brewers.length),
  customBrewers: z.array(z.strictObject({ name, methodId: z.uuid() })).max(100),
  grinder: z.strictObject({
    name,
    startingPoints: z.array(z.strictObject({ methodId: z.uuid(), setting: grindSettingSchema })).max(MAX_STARTING_POINTS),
  }).optional(),
  namedRecipes: names(namedRecipes),
  waterProfiles: names(starterJson.tables.water_profiles),
  drinkCategories: names(starterJson.tables.drink_categories),
});

// docs/api/workspaces.md §2 and docs/api/backup.md §2b
export function installStarter(workspaceId: string, userId: string, body: z.infer<typeof setupSchema>) {
  return db.transaction(async (tx) => {
    const [workspace] = await tx.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.id, workspaceId)).for("update");
    if (!workspace) return { status: 404, error: "Workspace not found" } as const;

    const named = namedRecipes.filter((recipe) => body.namedRecipes.includes(recipe.name));
    // A named recipe brings its brewer, but not that brewer's generic recipe (STARTER-EXTRAS-15).
    const selected = starterJson.tables.brewers.filter((brewer) => body.brewers.includes(brewer.name) || named.some((recipe) => recipe.brewerId === brewer.id));
    const ticked = starterJson.tables.brewers.filter((brewer) => body.brewers.includes(brewer.name)).map((brewer) => brewer.id);
    const water = starterJson.tables.water_profiles.filter((profile) => body.waterProfiles.includes(profile.name)).map((profile) => profile.id);
    const file = selectExport(starter, water.length ? [...starter.lists, "water_profiles"] : starter.lists, {
      brewers: selected.map((brewer) => brewer.id),
      recipes: [...ticked, ...named.map((recipe) => recipe.id)],
      water_profiles: water,
    });
    // Categories aren't a list: add them by hand, after the workspace's last one (STARTER-EXTRAS-11).
    const [{ last }] = await tx.select({ last: max(drinkCategories.position) }).from(drinkCategories).where(eq(drinkCategories.workspaceId, workspaceId));
    file.tables.drink_categories = starterJson.tables.drink_categories
      .filter((category) => body.drinkCategories.includes(category.name))
      .map((category, i) => ({ ...category, position: (last ?? 0) + i + 1 }));

    const methods = await tx.select({
      id: brewerMethods.id, name: brewerMethods.name, behaviour: brewerMethods.behaviour,
      builtin: brewerMethods.builtin, position: brewerMethods.position,
    }).from(brewerMethods).where(eq(brewerMethods.workspaceId, workspaceId)).for("update");
    const methodById = new Map(methods.map((method) => [method.id, method]));
    const selectedMethods = new Set(methods.filter((method) => selected.some((brewer) => brewer.kind === method.builtin)).map((method) => method.id));
    for (const brewer of body.customBrewers) {
      const method = methodById.get(brewer.methodId);
      if (!method) return { status: 400, error: "customBrewers: methodId must be a method of this workspace" } as const;
      selectedMethods.add(method.id);
      if (!file.tables.brewer_methods.some((row) => row.id === method.id)) file.tables.brewer_methods.push(method);
      file.tables.brewers.push({ ...brewer, id: randomUUID(), kind: method.behaviour });
    }

    const existing = await tx.select({ name: brewers.name, kind: brewers.kind }).from(brewers).where(eq(brewers.workspaceId, workspaceId));
    const existingKinds = new Map(existing.map((brewer) => [MATCH_KEYS.brewers(brewer)[0], brewer.kind]));
    for (const brewer of selected) {
      const kind = existingKinds.get(MATCH_KEYS.brewers(brewer)[0]);
      if (kind && kind !== brewer.kind) return { status: 409, error: `${brewer.name} already belongs to a different brew method` } as const;
    }

    if (body.grinder) {
      const settings = new Map<string, number>();
      for (const point of body.grinder.startingPoints) {
        const method = methodById.get(point.methodId);
        if (!method || !selectedMethods.has(method.id)) {
          return { status: 400, error: "startingPoints: methodId must be a method of a selected brewer in this workspace" } as const;
        }
        if (settings.has(method.behaviour)) {
          return { status: 400, error: "startingPoints: send one setting per brew method kind" } as const;
        }
        settings.set(method.behaviour, point.setting);
      }

      const grinderId = randomUUID();
      const startingPoints = [...settings].map(([method, setting]) => ({ method, style: null, setting }));
      file.lists = [...file.lists, "grinders"];
      file.tables.grinders = [{ id: grinderId, name: body.grinder.name, startingPoints: startingPoints.length ? startingPoints : null }];
      // Copy the recipe rows before adding grinder references to this install.
      file.tables.recipes = file.tables.recipes.map((recipe) => ({ ...recipe }));
      for (const recipe of file.tables.recipes) {
        const kind = selected.find((brewer) => brewer.id === recipe.brewerId)!.kind;
        const setting = settings.get(kind);
        if (setting === undefined) continue;
        recipe.defaultGrinderId = grinderId;
        file.tables.recipe_grind_settings.push({ id: randomUUID(), recipeId: recipe.id, grinderId, setting });
      }
    }

    const checked = checkBackup(file);
    if (!checked.ok) return { status: 400, error: checked.error } as const;
    const summary = await writeImport(tx, workspaceId, userId, checked.file, [...file.lists, "drink_categories"], "existing");
    return { summary: { ...summary, lists: file.lists } };
  });
}
