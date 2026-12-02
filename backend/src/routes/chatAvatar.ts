// The AI chat's picture (docs/api/auth.md §1, "Chat avatar"): one per
// account, at PHOTO_DIR/avatars/<userId>.webp, re-encoded by sharp so only a
// clean WebP is ever served. Only its owner can fetch it; it isn't in
// workspace backups.
import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import express, { Router, type Request, type Response } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { eq, isNotNull } from "drizzle-orm";
import { users } from "@barista/shared/schema";
import { photoDir } from "../config.js";
import { db } from "../db.js";
import { sendError } from "../http.js";
import { authedUserId, requireAuth } from "../middleware/requireAuth.js";
import { AVATAR_DIR, avatarPath, PHOTO_MAX_UPLOAD_BYTES, processPhoto, writeAvatarFile } from "../photos.js";

export const AVATAR_MAX_EDGE = 256;
const AVATAR_UPLOADS_PER_HOUR = 20;

export async function removeChatAvatarFile(userId: string): Promise<void> {
  await rm(avatarPath(userId), { force: true });
}

// Files whose account is gone, or whose row no longer has an avatar.
export async function sweepOrphanAvatars(): Promise<number> {
  const files = await readdir(join(photoDir(), AVATAR_DIR)).catch(() => [] as string[]);
  if (files.length === 0) return 0;
  const rows = await db.select({ id: users.id }).from(users).where(isNotNull(users.chatAvatarUploadedAt));
  const known = new Set(rows.map((r) => `${r.id}.webp`));
  let removed = 0;
  for (const f of files) {
    if (known.has(f)) continue;
    await rm(join(photoDir(), AVATAR_DIR, f), { force: true });
    removed++;
  }
  return removed;
}

const avatarUploadLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: AVATAR_UPLOADS_PER_HOUR,
  keyGenerator: (req: Request) => `avatarup:${req.userId ?? ipKeyGenerator(req.ip ?? "unknown")}`,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: (_req: Request, res: Response) => {
    sendError(res, 429, "Too many picture uploads. Try again later.");
  },
});

const avatarBody = express.raw({ type: () => true, limit: PHOTO_MAX_UPLOAD_BYTES });

// Mounted at /api/auth/me/chat-avatar
export const chatAvatarRouter = Router();
chatAvatarRouter.use(requireAuth);

chatAvatarRouter.put("/", avatarUploadLimiter, avatarBody, async (req: Request, res: Response<{ chatAvatar: { uploadedAt: string } }>) => {
  const userId = authedUserId(req);
  const photo = await processPhoto(Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0), AVATAR_MAX_EDGE);
  if (!photo) {
    sendError(res, 415, "Not an image that can be read");
    return;
  }
  await writeAvatarFile(userId, photo.data);
  // Whole seconds, as the column keeps it, so the ?v= URL matches GET /me's.
  const uploadedAt = new Date(Math.floor(Date.now() / 1000) * 1000);
  await db.update(users).set({ chatAvatarUploadedAt: uploadedAt }).where(eq(users.id, userId));
  res.json({ chatAvatar: { uploadedAt: uploadedAt.toISOString() } });
});

chatAvatarRouter.get("/", async (req: Request, res: Response) => {
  const userId = authedUserId(req);
  const [row] = await db.select({ at: users.chatAvatarUploadedAt }).from(users).where(eq(users.id, userId));
  if (!row?.at) {
    sendError(res, 404, "No picture uploaded");
    return;
  }
  // Shown as an image and nothing else.
  res.set({
    "X-Content-Type-Options": "nosniff",
    "Content-Disposition": 'inline; filename="avatar.webp"',
    "Content-Security-Policy": "sandbox; default-src 'none'",
    "Cache-Control": "private, max-age=31536000, immutable", // the URL carries ?v=<uploadedAt>
  });
  res.sendFile(avatarPath(userId), { headers: { "Content-Type": "image/webp" } }, (err) => {
    if (err && !res.headersSent) sendError(res, 404, "No picture uploaded");
  });
});

chatAvatarRouter.delete("/", async (req: Request, res: Response) => {
  const userId = authedUserId(req);
  await db.update(users).set({ chatAvatarUploadedAt: null }).where(eq(users.id, userId));
  await removeChatAvatarFile(userId);
  res.status(204).end();
});
