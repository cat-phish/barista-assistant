// Bean photo files (docs/api/bean-photos.md §4c), and the menu logo (§7b): one WebP per photo at
// PHOTO_DIR/<workspaceId>/<photoId>.webp. Rows live in bean_photos; deletes
// there cascade, so whoever deletes beans or a workspace removes the files
// after the commit, and sweepOrphanPhotos catches anything left over.
import { mkdir, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { aiChatPhotos, beanPhotos, beans, workspaces } from "@barista/shared/schema";
import { and, eq, inArray, isNotNull, isNull, lt } from "drizzle-orm";
import { photoDir } from "./config.js";
import { db } from "./db.js";
import { SONG_DIR } from "./routes/yearSong.js";

// One size only, big enough for the edit page; the list shows it smaller.
export const PHOTO_MAX_EDGE = 1024;
export const PHOTO_MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
const WEBP_QUALITY = 80;
// Decoded size cap (SEC-90): a small file can claim 268 MP and need ~1 GB. 100 MP covers any phone.
const PHOTO_MAX_PIXELS = 100_000_000;
// Raster allowlist (S8): reject SVG/PDF/raw before decoding via librsvg.
const ALLOWED_IMAGE_FORMATS = new Set(["jpeg", "png", "webp", "avif", "gif", "heif", "tiff"]);
sharp.concurrency(2);

export interface ProcessedPhoto {
  data: Buffer;
  width: number;
  height: number;
}

// Upright (EXIF orientation applied), inside PHOTO_MAX_EDGE, WebP. sharp
// writes no metadata unless asked, so EXIF (GPS, camera…) is dropped.
// null if it isn't a raster image sharp can read.
export async function processPhoto(input: Buffer, maxEdge = PHOTO_MAX_EDGE): Promise<ProcessedPhoto | null> {
  try {
    const meta = await sharp(input, { failOn: "error", limitInputPixels: PHOTO_MAX_PIXELS }).metadata();
    if (!meta.format || !ALLOWED_IMAGE_FORMATS.has(meta.format)) return null;
    const { data, info } = await sharp(input, { failOn: "error", limitInputPixels: PHOTO_MAX_PIXELS })
      .rotate()
      .resize({ width: maxEdge, height: maxEdge, fit: "inside", withoutEnlargement: true })
      .webp({ quality: WEBP_QUALITY })
      .toBuffer({ resolveWithObject: true });
    return { data, width: info.width, height: info.height };
  } catch {
    return null;
  }
}

const workspaceDir = (workspaceId: string) => join(photoDir(), workspaceId);
export const photoPath = (workspaceId: string, photoId: string) => join(workspaceDir(workspaceId), `${photoId}.webp`);

// Chat photos (docs/api/chat.md §12) in a folder of their own beside the
// workspaces', so the bean photo sweep leaves them to sweepChatPhotos.
const CHAT_DIR = "chats";
const chatWorkspaceDir = (workspaceId: string) => join(photoDir(), CHAT_DIR, workspaceId);
export const chatPhotoPath = (workspaceId: string, photoId: string) => join(chatWorkspaceDir(workspaceId), `${photoId}.webp`);

// Written beside, then renamed, so a reader never sees half a file.
async function writeWhole(dir: string, path: string, data: Buffer): Promise<void> {
  await mkdir(dir, { recursive: true });
  await writeFile(`${path}.partial`, data);
  await rename(`${path}.partial`, path);
}
// The AI chat's picture, one per account (docs/api/auth.md §1, "Chat avatar"),
// swept by sweepOrphanAvatars in routes/chatAvatar.ts.
export const AVATAR_DIR = "avatars";
export const avatarPath = (userId: string) => join(photoDir(), AVATAR_DIR, `${userId}.webp`);
export const writeAvatarFile = (userId: string, data: Buffer): Promise<void> => writeWhole(join(photoDir(), AVATAR_DIR), avatarPath(userId), data);
export const writePhotoFile = (workspaceId: string, photoId: string, data: Buffer): Promise<void> => writeWhole(workspaceDir(workspaceId), photoPath(workspaceId, photoId), data);
export const writeChatPhotoFile = (workspaceId: string, photoId: string, data: Buffer): Promise<void> => writeWhole(chatWorkspaceDir(workspaceId), chatPhotoPath(workspaceId, photoId), data);

// Failures are logged, not thrown: the rows are already gone, and the sweep
// gets another go.
export async function removePhotoFiles(workspaceId: string, photoIds: string[]): Promise<void> {
  await Promise.all(
    photoIds.map((id) => rm(photoPath(workspaceId, id), { force: true }).catch((err: unknown) => console.error(`Photo ${id} not removed:`, err))),
  );
}
export async function removeChatPhotoFiles(workspaceId: string, photoIds: string[]): Promise<void> {
  await Promise.all(
    photoIds.map((id) => rm(chatPhotoPath(workspaceId, id), { force: true }).catch((err: unknown) => console.error(`Chat photo ${id} not removed:`, err))),
  );
}
export async function removeWorkspacePhotos(workspaceId: string): Promise<void> {
  for (const dir of [workspaceDir(workspaceId), chatWorkspaceDir(workspaceId)]) {
    await rm(dir, { recursive: true, force: true }).catch((err: unknown) => console.error(`Photos of ${workspaceId} not removed:`, err));
  }
}

// Grace window for startup orphan sweeps so in-flight uploads/restores whose
// file is written before the DB row commits are never deleted.
const ORPHAN_GRACE_MS = 10 * 60_000;
async function isOlderThan(filePath: string, graceMs: number): Promise<boolean> {
  if (graceMs <= 0) return true;
  const info = await stat(filePath).catch(() => null);
  return info !== null && Date.now() - info.mtimeMs >= graceMs;
}

// Files with no photo row (a cascade nobody cleaned up after, a crash
// mid-upload): removed. Returns how many. A workspace's menu logos
// (workspaces.menuLogoIds, docs/api/menu.md §7b) live beside its bean photos.
export async function sweepOrphanPhotos(graceMs = ORPHAN_GRACE_MS): Promise<number> {
  const rows = await db.select({ id: beanPhotos.id, workspaceId: beans.workspaceId }).from(beanPhotos).innerJoin(beans, eq(beanPhotos.beanId, beans.id));
  const logos = (await db.select({ ids: workspaces.menuLogoIds, workspaceId: workspaces.id }).from(workspaces).where(isNotNull(workspaces.menuLogoIds))).flatMap(
    (w) => (w.ids ?? []).map((id) => ({ id, workspaceId: w.workspaceId })),
  );
  const known = new Set([...rows, ...logos].map((r) => `${r.workspaceId}/${r.id}.webp`));
  let removed = 0;
  const dirs = await readdir(photoDir(), { withFileTypes: true }).catch(() => []);
  for (const dir of dirs) {
    if (!dir.isDirectory() || dir.name === CHAT_DIR || dir.name === SONG_DIR || dir.name === AVATAR_DIR) continue;
    const files = await readdir(join(photoDir(), dir.name));
    let remaining = files.length;
    for (const file of files) {
      if (known.has(`${dir.name}/${file}`)) continue;
      const fullPath = join(photoDir(), dir.name, file);
      if (!(await isOlderThan(fullPath, graceMs))) continue;
      await rm(fullPath, { force: true });
      removed++;
      remaining--;
    }
    if (files.length > 0 && remaining === 0) await rm(join(photoDir(), dir.name), { recursive: true, force: true });
  }
  return removed;
}

const UNSENT_MS = 24 * 3600_000;

// Chat photos never sent, and files with no row (a deleted account's chats).
// Returns how many files went.
export async function sweepChatPhotos(graceMs = ORPHAN_GRACE_MS): Promise<number> {
  const unsent = and(isNull(aiChatPhotos.messageId), lt(aiChatPhotos.createdAt, new Date(Date.now() - UNSENT_MS)));
  const old = await db.select({ id: aiChatPhotos.id, workspaceId: aiChatPhotos.workspaceId }).from(aiChatPhotos).where(unsent);
  let removed = 0;
  if (old.length) {
    await db.delete(aiChatPhotos).where(inArray(aiChatPhotos.id, old.map((p) => p.id)));
    for (const p of old) {
      const fullPath = chatPhotoPath(p.workspaceId, p.id);
      if (await stat(fullPath).then(() => true, () => false)) {
        await rm(fullPath, { force: true });
        removed++;
      }
    }
  }
  const rows = await db.select({ id: aiChatPhotos.id, workspaceId: aiChatPhotos.workspaceId }).from(aiChatPhotos);
  const known = new Set(rows.map((r) => `${r.workspaceId}/${r.id}.webp`));
  const root = join(photoDir(), CHAT_DIR);
  for (const dir of await readdir(root, { withFileTypes: true }).catch(() => [])) {
    if (!dir.isDirectory()) continue;
    for (const file of await readdir(join(root, dir.name))) {
      if (known.has(`${dir.name}/${file}`)) continue;
      const fullPath = join(root, dir.name, file);
      if (!(await isOlderThan(fullPath, graceMs))) continue;
      await rm(fullPath, { force: true });
      removed++;
    }
  }
  return removed;
}

// A photo from a backup zip (docs/api/backup.md §2b) as the server would have
// stored it: a WebP inside PHOTO_MAX_EDGE. Its real size and the bytes to
// store, or null to leave it out. Anything after the RIFF data is cut off
// (SEC-64), and every restored WebP is re-encoded to strip metadata/chunks (S8).
export async function checkStoredPhoto(data: Buffer): Promise<{ width: number; height: number; data: Buffer } | null> {
  try {
    const meta = await sharp(data, { failOn: "error", limitInputPixels: PHOTO_MAX_PIXELS }).metadata();
    if (meta.format !== "webp" || !meta.width || !meta.height) return null;
    if (meta.width > PHOTO_MAX_EDGE || meta.height > PHOTO_MAX_EDGE) return null;
    let clean = data;
    const riff = data.length >= 12 && data.toString("latin1", 0, 4) === "RIFF" ? data.readUInt32LE(4) + 8 : 0;
    if (riff > 0 && riff < data.length) clean = data.subarray(0, riff);
    const reencoded = await processPhoto(clean);
    if (!reencoded) return null;
    return { width: reencoded.width, height: reencoded.height, data: reencoded.data };
  } catch {
    return null;
  }
}
