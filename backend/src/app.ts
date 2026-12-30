import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import { sql } from "drizzle-orm";
import { config } from "./config.js";
import { db } from "./db.js";
import { pingRedis } from "./queue.js";
import { sendError } from "./http.js";
import { analyzeRouter } from "./routes/analyze.js";
import { ACCOUNT_IMPORT_PATH, authRouter } from "./routes/auth.js";
import { yearSongRouter } from "./routes/yearSong.js";
import { chatAvatarRouter } from "./routes/chatAvatar.js";
import { aiPromptRouter } from "./routes/aiPrompt.js";
import { aiPreferencesRouter, workspaceAiPreferencesRouter } from "./routes/aiPreferences.js";
import { researchRouter, workspaceResearchRouter } from "./routes/research.js";
import { notificationsRouter } from "./routes/notifications.js";
import { beanReviewRouter } from "./routes/beanReview.js";
import { beansRouter } from "./routes/beans.js";
import { beanPhotosRouter } from "./routes/beanPhotos.js";
import { beanLabelRouter, LABEL_BODY_PATH } from "./routes/beanLabel.js";
import { brewLogsRouter } from "./routes/brewLogs.js";
import { brewServingsRouter } from "./routes/brewServings.js";
import { statsRouter } from "./routes/stats.js";
import { recapsRouter } from "./routes/recaps.js";
import { chatsRouter, myChatsRouter } from "./routes/chats.js";
import { aiConfigRouter } from "./routes/aiConfig.js";
import { brewersRouter } from "./routes/brewers.js";
import { grinderLookupRouter } from "./routes/grinderLookup.js";
import { grindersRouter } from "./routes/grinders.js";
import { roastingMachinesRouter } from "./routes/roastingMachines.js";
import { greenCoffeesRouter } from "./routes/greenCoffees.js";
import { roastsRouter } from "./routes/roasts.js";
import { containersRouter } from "./routes/containers.js";
import { inventoryRouter } from "./routes/inventory.js";
import { vesselsRouter } from "./routes/vessels.js";
import { experimentsRouter, experimentTemplatesRouter } from "./routes/experiments.js";
import { guestsRouter } from "./routes/guests.js";
import { waterProfilesRouter } from "./routes/waterProfiles.js";
import { prepToolsRouter } from "./routes/prepTools.js";
import { backupRouter, LARGE_BODY_PATH } from "./routes/backup.js";
import { serverRouter } from "./routes/server.js";
import { brewProblemsRouter } from "./routes/brewProblems.js";
import { NOTE_BODY_PATH, notesRouter } from "./routes/notes.js";
import { flavorLexiconRouter } from "./routes/flavorLexicon.js";
import { ingredientsRouter } from "./routes/ingredients.js";
import { drinkCategoriesRouter } from "./routes/drinkCategories.js";
import { beanProcessesRouter } from "./routes/beanProcesses.js";
import { recipeStylesRouter } from "./routes/recipeStyles.js";
import { brewerMethodsRouter } from "./routes/brewerMethods.js";
import { drinksRouter } from "./routes/drinks.js";
import { emailVerifyRouter } from "./routes/emailVerification.js";
import { myInvitesRouter, workspaceInvitesRouter } from "./routes/invites.js";
import { membersRouter } from "./routes/members.js";
import { menuRouter } from "./routes/menu.js";
import { publicMenuRouter } from "./routes/publicMenu.js";
import { recipesRouter } from "./routes/recipes.js";
import { parameterSuggestionsRouter } from "./routes/parameterSuggestions.js";
import { suggestHistoryRouter } from "./routes/suggestHistory.js";
import { workspacesRouter } from "./routes/workspaces.js";

interface HealthResponse {
  status: "ok" | "error";
  db: "up" | "down";
  redis: "up" | "down";
}

// The Express app without a listening server, so tests can drive it directly.
export const app = express();
app.set("trust proxy", config.trustProxy);
// SEC-34: no response is ever type-sniffed (photos, backups and CSVs come from user content).
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  next();
});

app.use(cors({ origin: config.corsOrigin, credentials: true }));
// A restore or import uploads a backup file (docs/api/backup.md §2b);
// everything else keeps the default 100 kB limit.
const jsonBody = express.json();
const restoreBody = express.json({ limit: "50mb" });
const labelBody = express.json({ limit: "25mb" }); // up to 6 photos, base64
const noteBody = express.json({ limit: "1mb" }); // a note's blocks (docs/api/notes.md §3h), an account file (auth.md §1)
const bodyParser = (path: string) =>
  LARGE_BODY_PATH.test(path) ? restoreBody : LABEL_BODY_PATH.test(path) ? labelBody : NOTE_BODY_PATH.test(path) || ACCOUNT_IMPORT_PATH.test(path) ? noteBody : jsonBody;
app.use((req, res, next) => bodyParser(req.path)(req, res, next));
app.use(cookieParser());

// The container's healthcheck: both the database and Redis (every queue and
// chat stream needs it) must answer.
app.get("/health", async (_req: Request, res: Response<HealthResponse>) => {
  const [dbUp, redisUp] = await Promise.all([
    db.execute(sql`select 1`).then(
      () => true,
      (err: unknown) => {
        console.error("Health check failed:", err);
        return false;
      },
    ),
    pingRedis(),
  ]);
  const body: HealthResponse = { status: dbUp && redisUp ? "ok" : "error", db: dbUp ? "up" : "down", redis: redisUp ? "up" : "down" };
  res.status(body.status === "ok" ? 200 : 503).json(body);
});

app.use("/api/auth/me/song", yearSongRouter); // docs/api/auth.md §1, "Year song"
app.use("/api/auth/me/chat-avatar", chatAvatarRouter); // docs/api/auth.md §1, "Chat avatar"
app.use("/api/auth/me/notifications", notificationsRouter);
app.use("/api/auth/me/ai-prompt", aiPromptRouter);
app.use("/api/auth/me/ai-preferences", aiPreferencesRouter);
app.use("/api/auth/me/research", researchRouter); // docs/api/research.md §1f
app.use("/api/auth/me", myChatsRouter); // docs/api/chat.md §12
app.use("/api/auth", emailVerifyRouter);
app.use("/api/auth", authRouter);
app.use("/api/public/menu", publicMenuRouter);
app.use("/api/workspaces/:workspaceId/ai-config", aiConfigRouter); // docs/api/workspaces.md §2d
app.use("/api/workspaces/:workspaceId/brewers", brewersRouter);
app.use("/api/workspaces/:workspaceId/grinders/:grinderId/lookup", grinderLookupRouter);
app.use("/api/workspaces/:workspaceId/grinders", grindersRouter);
app.use("/api/workspaces/:workspaceId/roasting-machines", roastingMachinesRouter); // docs/api/roasting-machines.md §3f
app.use("/api/workspaces/:workspaceId/green-coffees", greenCoffeesRouter); // docs/api/green-coffees.md §4e
app.use("/api/workspaces/:workspaceId/roasts", roastsRouter); // docs/api/roasts.md §4f
app.use("/api/workspaces/:workspaceId/water-profiles", waterProfilesRouter);
app.use("/api/workspaces/:workspaceId/vessels", vesselsRouter); // docs/api/vessels.md §3g
app.use("/api/workspaces/:workspaceId/containers", containersRouter); // docs/api/containers.md §3i
app.use("/api/workspaces/:workspaceId/inventory", inventoryRouter); // docs/api/beans.md, "Inventory count"
app.use("/api/workspaces/:workspaceId/experiment-templates", experimentTemplatesRouter); // docs/api/experiments.md §6d
app.use("/api/workspaces/:workspaceId/experiments", experimentsRouter); // docs/api/experiments.md §6d
app.use("/api/workspaces/:workspaceId/guests", guestsRouter); // docs/api/guests.md §2d
app.use("/api/workspaces/:workspaceId/prep-tools", prepToolsRouter);
app.use("/api/workspaces/:workspaceId/brew-problems", brewProblemsRouter);
app.use("/api/workspaces/:workspaceId/notes", notesRouter);
app.use("/api/workspaces/:workspaceId/flavor-lexicon", flavorLexiconRouter);
app.use("/api/workspaces/:workspaceId/ingredients", ingredientsRouter);
app.use("/api/workspaces/:workspaceId/drink-categories", drinkCategoriesRouter);
app.use("/api/workspaces/:workspaceId/bean-processes", beanProcessesRouter);
app.use("/api/workspaces/:workspaceId/recipe-styles", recipeStylesRouter);
app.use("/api/workspaces/:workspaceId/brewer-methods", brewerMethodsRouter);
app.use("/api/workspaces/:workspaceId/drinks", drinksRouter);
app.use("/api/workspaces/:workspaceId/members", membersRouter);
app.use("/api/workspaces/:workspaceId/invites", workspaceInvitesRouter); // docs/api/workspaces.md §2 "Invites"
app.use("/api/invites", myInvitesRouter);
app.use("/api/workspaces/:workspaceId/menu", menuRouter);
app.use("/api/workspaces/:workspaceId/beans/:beanId/photos", beanPhotosRouter);
app.use("/api/workspaces/:workspaceId/beans/:beanId/review-draft", beanReviewRouter);
app.use("/api/workspaces/:workspaceId/bean-label", beanLabelRouter);
app.use("/api/workspaces/:workspaceId/beans/:beanId/suggest-history", suggestHistoryRouter);
app.use("/api/workspaces/:workspaceId/beans", beansRouter);
app.use("/api/workspaces/:workspaceId/recipes", recipesRouter);
app.use("/api/workspaces/:workspaceId/brew-logs/:brewLogId", brewServingsRouter); // docs/api/brew-servings.md §6c
app.use("/api/workspaces/:workspaceId/brew-logs", brewLogsRouter);
app.use("/api/workspaces/:workspaceId/stats", statsRouter); // docs/api/stats.md §11
app.use("/api/workspaces/:workspaceId/recaps", recapsRouter); // docs/api/recaps.md §11c
app.use("/api/workspaces/:workspaceId/chats", chatsRouter); // docs/api/chat.md §12
app.use("/api/workspaces/:workspaceId/parameter-suggestions", parameterSuggestionsRouter);
app.use("/api/workspaces/:workspaceId/ai-preferences", workspaceAiPreferencesRouter);
app.use("/api/workspaces/:workspaceId/research", workspaceResearchRouter); // docs/api/research.md §1f
app.use("/api/brew-logs", analyzeRouter);
app.use("/api/server", serverRouter); // server admins (docs/api/server.md §10)
app.use("/api/workspaces", backupRouter); // GET /:workspaceId/backup, POST /restore
app.use("/api/workspaces", workspacesRouter);

app.use("/api", (_req: Request, res: Response) => {
  sendError(res, 404, "Not found");
});

// Express 5 forwards rejected promises from async handlers here.
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof SyntaxError && "body" in err) {
    sendError(res, 400, "Malformed JSON body");
    return;
  }
  if (typeof err === "object" && err !== null && "type" in err && err.type === "entity.too.large") {
    sendError(res, 413, "Request body too large");
    return;
  }
  console.error("Unhandled error:", err);
  if (!res.headersSent) {
    sendError(res, 500, "Internal server error");
  }
});
