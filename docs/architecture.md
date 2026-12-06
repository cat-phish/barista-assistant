# Architecture

How the parts of the app fit together. For field-level detail, read the spec
files named below, not this page.

## Parts

| Part | Folder | What it does |
| --- | --- | --- |
| Frontend | `frontend/` | Vue 3 PWA (Vite, Pinia, Vue Router). Calls the backend at `/api`. |
| Backend | `backend/` | Express API. Owns auth, validation, and all writes the user makes. Puts slow AI work on queues. |
| Worker | `worker/` | Takes jobs from Redis (BullMQ), builds the prompt, calls the LLM, writes the result to the database. Also runs timers: reminders, recaps, bean-rest checks, DB backups. |
| Shared | `shared/` (`@barista/shared`) | Code both backend and worker import: Drizzle schema (`schema`), job contracts (`jobs`), env helpers, date and time-zone helpers. |
| MariaDB | `db` service | The only store of record. Schema in `docs/schema.md`, migrations in `backend/drizzle/`. |
| Redis | `redis` service | BullMQ queues only. No application data. |
| Caddy | inside the `frontend` image | Serves the built app over HTTPS and proxies `/api` to the backend (`frontend/Caddyfile`). |
| Files | `./photos`, `./backups` | Bean photos, chat photos, and backup files live on disk, mounted into the containers. |

`docker-compose.yml` starts all of these. The backend runs migrations on start
(`backend/src/migrate.ts`).

## Request flow

Normal request (no AI):

1. Browser sends `/api/...` with an httpOnly JWT cookie to Caddy.
2. Caddy forwards to the backend. `requireAuth` reads the cookie and resolves
   the user and workspace.
3. The route validates the input, reads or writes MariaDB through Drizzle, and
   replies.

AI request (analysis, parameter suggestion, chat, label read, recap summary, ...):

1. The route saves a row (for example a `parameter_suggestions` row with status
   pending) and adds a job to a BullMQ queue. The backend replies at once.
2. The worker takes the job, builds the context from the database
   (`worker/src/context.ts`), calls the LLM with a structured-output schema,
   and writes the result to the row.
3. The frontend polls (or reads the SSE stream) until the row is done.

A few jobs are request/response: the backend adds the job and waits for its
return value (the "Preview what's sent" calls on the `ai-preview` queue).

## Queues

Names and payload types are in `shared/src/jobs.ts`. They include
`brew-analysis`, `parameter-suggestion`, `ai-preview`, `ai-check`,
`label-read`, `bean-review`, `research-draft`, `recap-summary`,
`ai-preferences`, `ai-chat`, `reminders` and `maintenance`. Contract details:
`docs/api/llm-contract.md`. One job per brew log is kept while waiting or
running, so repeated clicks do not queue duplicate LLM calls.

## Workspaces and access

Data belongs to a workspace. Members have a role (owner or member). Owners see
all members' data inside their workspace; only the server admin crosses
workspaces (`docs/api/workspaces.md`, `docs/api/auth.md`).

## Where to read next

| Topic | File |
| --- | --- |
| Database tables | `docs/schema.md` |
| API routes (index of all sections) | `docs/api/README.md` |
| LLM worker jobs and what the AI sees | `docs/api/llm-contract.md` |
| Timer UI, PWA, mobile viewport | `docs/timer_architecture.md` |
| Workspace backup and restore | `docs/api/backup.md` |
| Planned work | `docs/backlog.md` |
| Project terms | `docs/glossary.md` |
