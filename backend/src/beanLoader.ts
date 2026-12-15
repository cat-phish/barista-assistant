import { asc, inArray, type SQL } from "drizzle-orm";
import { beanFreezes, beanPhotos, beans, type Bean, type BeanFreeze } from "@barista/shared/schema";
import { db } from "./db.js";

// A photo as beans carry it (docs/api/bean-photos.md §4c); the image is at
// GET …/beans/:beanId/photos/:id.
export interface PhotoInfo {
  id: string;
  width: number;
  height: number;
}

export type FreezePeriod = Pick<BeanFreeze, "id" | "frozenOn" | "thawedOn">;

// Every bean the API returns carries its freeze history (docs/api/beans.md §4).
// frozen: whether a period is still open (frozen now), worked out from the
// history so the two can't disagree.
// photos: cover first (docs/api/bean-photos.md §4c).
export type BeanWithFreezes = Bean & { freezePeriods: FreezePeriod[]; frozen: boolean; photos: PhotoInfo[] };

export async function loadBeans(where: SQL | undefined): Promise<BeanWithFreezes[]> {
  const rows = await db.select().from(beans).where(where).orderBy(asc(beans.roasterName), asc(beans.beanName));
  if (rows.length === 0) return [];
  const ids = rows.map((b) => b.id);
  const [periods, photoRows] = await Promise.all([
    db
      .select({ id: beanFreezes.id, beanId: beanFreezes.beanId, frozenOn: beanFreezes.frozenOn, thawedOn: beanFreezes.thawedOn })
      .from(beanFreezes)
      .where(inArray(beanFreezes.beanId, ids))
      .orderBy(asc(beanFreezes.frozenOn), asc(beanFreezes.createdAt)),
    db
      .select({ id: beanPhotos.id, beanId: beanPhotos.beanId, width: beanPhotos.width, height: beanPhotos.height })
      .from(beanPhotos)
      .where(inArray(beanPhotos.beanId, ids))
      .orderBy(asc(beanPhotos.position), asc(beanPhotos.createdAt)),
  ]);
  const byBean = new Map<string, FreezePeriod[]>();
  for (const { beanId, ...period } of periods) {
    byBean.set(beanId, [...(byBean.get(beanId) ?? []), period]);
  }
  const photosByBean = new Map<string, PhotoInfo[]>();
  for (const { beanId, ...photo } of photoRows) {
    photosByBean.set(beanId, [...(photosByBean.get(beanId) ?? []), photo]);
  }
  return rows.map((bean) => {
    const freezePeriods = byBean.get(bean.id) ?? [];
    return { ...bean, freezePeriods, frozen: freezePeriods.some((p) => p.thawedOn === null), photos: photosByBean.get(bean.id) ?? [] };
  });
}
