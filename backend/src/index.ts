import "dotenv/config";
import { app } from "./app.js";
import { config } from "./config.js";
import { pool } from "./db.js";
import { closeQueue, syncBackupSchedule, syncBeanRestSchedule, syncRecapSchedule } from "./queue.js";
import { getBackupSettings } from "./serverSettings.js";
import { sweepChatPhotos, sweepOrphanPhotos } from "./photos.js";
import { sweepOrphanSongs } from "./routes/yearSong.js";
import { sweepOrphanAvatars } from "./routes/chatAvatar.js";
import { pruneAllChats } from "./chatData.js";
import { endChatStreams } from "./routes/chats.js";

const server = app.listen(config.port, () => {
  console.log(`Backend listening on port ${config.port}`);
});

// Chats past their limits (docs/api/chat.md §12): the worker can't reach the
// photo files, so this runs here.
const prune = (): void => void pruneAllChats().catch((err: unknown) => console.error("Chat prune failed:", err instanceof Error ? err.message : err));
prune();
setInterval(prune, 3600_000).unref();

// Photo files whose rows are gone (docs/api/bean-photos.md §4c).
Promise.all([sweepOrphanPhotos(), sweepChatPhotos(), sweepOrphanSongs(), sweepOrphanAvatars()])
  .then((counts) => {
    const n = counts.reduce((a, b) => a + b, 0);
    if (n > 0) console.log(`Removed ${n} orphaned photo, song or avatar file(s)`);
  })
  .catch((err: unknown) => console.error("Photo sweep failed:", err instanceof Error ? err.message : err));

// The backup schedule follows the saved settings (docs/api/server.md §10),
// also after a change of BACKUP_TIMEZONE or a lost Redis.
getBackupSettings()
  .then(syncBackupSchedule)
  .catch((err: unknown) => console.error("Backup schedule not synced:", err instanceof Error ? err.message : err));

// Recap notifications (docs/api/notifications.md §1b, "Recaps").
syncRecapSchedule().catch((err: unknown) => console.error("Recap schedule not set:", err instanceof Error ? err.message : err));
syncBeanRestSchedule().catch((err: unknown) => console.error("Resting beans schedule not set:", err instanceof Error ? err.message : err));

// How long open connections get to finish before the process exits anyway.
const SHUTDOWN_TIMEOUT_MS = 10_000;
let shuttingDown = false;
function shutdown(signal: string): void {
  if (shuttingDown) return; // a second signal while closing changes nothing
  shuttingDown = true;
  console.log(`${signal} received, shutting down`);
  setTimeout(() => {
    console.error(`Shutdown took over ${SHUTDOWN_TIMEOUT_MS / 1000} s; exiting`);
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS).unref();
  server.close(() => {
    Promise.allSettled([pool.end(), closeQueue()])
      .then((results) => {
        for (const r of results) {
          if (r.status === "rejected") console.error("Error during shutdown:", r.reason);
        }
      })
      .finally(() => process.exit(0));
  });
  // Chat reply streams would keep server.close() waiting; idle keep-alive
  // connections too.
  const streams = endChatStreams();
  if (streams) console.log(`Ended ${streams} chat stream(s)`);
  server.closeIdleConnections();
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
