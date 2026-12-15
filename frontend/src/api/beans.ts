import { api, API_URL } from './client';
import type { AiRequest, Bean, BeanPhoto, BlendType, CoffeeSpecies, LabelLookUp, LabelReadResult, LabelWebResult, DetailedRoastLevel, OriginArea, RoastLevel, RoastType } from './types';

// Request body for create/update (docs/api/beans.md §4). With roast names,
// roastLevel is left out: the API derives it from detailedRoastLevel (only a
// copy of a bean with a 5-step level and no name sends it). Light to dark
// (settings.roastScale "levels") sends roastLevel with a null name.
export interface BeanInput {
  roasterName: string;
  beanName: string;
  processId: string | null;
  containerId?: string | null;
  roastLevel?: RoastLevel | null;
  roastDate: string | null; // YYYY-MM-DD
  inventoryWeightGrams: number;
  showOnPublicMenu: boolean;
  roastType: RoastType | null;
  detailedRoastLevel?: DetailedRoastLevel | null;
  blendType: BlendType | null;
  decaf: boolean;
  varieties: string[] | null;
  species: CoffeeSpecies[] | null;
  website: string | null;
  priceAmount: number | null;
  priceCurrency: string | null;
  bagWeightGrams: number | null;
  roastWeightLossPercent: number | null;
  notes: string | null;
  flavorProfile: string | null;
  originArea: OriginArea | null;
  country: string | null;
  region: string | null;
  altitudeMasl: number | null;
  producer: string | null;
  purchaseDate: string | null;
  greenSupplier: string | null;
  batchNumber: string | null;
  rating: number | null;
  review: string | null;
  // Resting (docs/api/beans.md §4): the ready day, null = active.
  restingUntil?: string | null;
  restInBrewPicker?: boolean;
}

// How a bean's brews went (§4 brew-summary).
export interface BeanBrewSummary {
  brewCount: number;
  ratedCount: number;
  averageRating: number | null;
  brewers: { id: string; name: string; brewCount: number }[];
}

// What a review draft asks with (docs/api/analysis.md §8e); brewerIds null: every brew.
export interface BeanReviewRequest {
  brewerIds: string[] | null;
  maxBrews: number;
  ratedOnly: boolean;
  note?: string;
}
export interface BeanReviewDraft {
  review: string;
  suggestedRating: number;
  brewCount: number;
}

// One bean's count (docs/api/beans.md, "Inventory count"): weighed, or
// Matches. containerId left out keeps the bean's container.
export type InventoryCount = { beanId: string; containerId?: string | null } & ({ grossGrams: number } | { matches: true });

const base = (workspaceId: string) => `/api/workspaces/${workspaceId}/beans`;

export const beansApi = {
  // All or nothing: Finish sends every counted row, Weigh sends one.
  count: (workspaceId: string, counts: InventoryCount[]) => api.post<{ beans: Bean[] }>(`/api/workspaces/${workspaceId}/inventory`, { counts }),
  list: (workspaceId: string) => api.get<{ beans: Bean[] }>(base(workspaceId)),
  create: (workspaceId: string, input: BeanInput) => api.post<{ bean: Bean }>(base(workspaceId), input),
  // archived: true archives (keeping the first date), false restores (§4).
  update: (workspaceId: string, id: string, input: Partial<BeanInput> & { archived?: boolean }) =>
    api.patch<{ bean: Bean }>(`${base(workspaceId)}/${id}`, input),
  brewSummary: (workspaceId: string, id: string) => api.get<BeanBrewSummary>(`${base(workspaceId)}/${id}/brew-summary`),
  reviewDraft: (workspaceId: string, id: string, body: BeanReviewRequest) => api.post<BeanReviewDraft>(`${base(workspaceId)}/${id}/review-draft`, body),
  reviewPreview: (workspaceId: string, id: string, body: BeanReviewRequest) =>
    api.post<{ request: AiRequest | null }>(`${base(workspaceId)}/${id}/review-draft/preview`, body),
  // date: the user's local YYYY-MM-DD (§4).
  freeze: (workspaceId: string, id: string, date: string, containerId?: string | null) =>
    api.post<{ bean: Bean }>(`${base(workspaceId)}/${id}/freeze`, { date, containerId }),
  thaw: (workspaceId: string, id: string, date: string, containerId?: string | null) =>
    api.post<{ bean: Bean }>(`${base(workspaceId)}/${id}/thaw`, { date, containerId }),
  // Correct the latest freeze period: its dates, or thawedOn null to un-thaw (§4).
  editLatestFreeze: (workspaceId: string, id: string, input: { frozenOn?: string; thawedOn?: string | null }) =>
    api.patch<{ bean: Bean }>(`${base(workspaceId)}/${id}/freezes/latest`, input),
  removeLatestFreeze: (workspaceId: string, id: string) => api.delete<{ bean: Bean }>(`${base(workspaceId)}/${id}/freezes/latest`),
  // Without deleteBrewLogs, a bean with brew logs answers 409 + brewLogCount.
  remove: (workspaceId: string, id: string, deleteBrewLogs = false) =>
    api.delete(`${base(workspaceId)}/${id}${deleteBrewLogs ? '?deleteBrewLogs=true' : ''}`),
  // Photos (docs/api/bean-photos.md §4c): any image; the server resizes it
  // and strips EXIF. 400 not an image, 413 over 15 MB, 409 the bean is full.
  addPhoto: (workspaceId: string, beanId: string, image: Blob) => api.post<{ photo: BeanPhoto }>(`${base(workspaceId)}/${beanId}/photos`, image),
  makeCover: (workspaceId: string, beanId: string, photoId: string) =>
    api.patch<{ photos: BeanPhoto[] }>(`${base(workspaceId)}/${beanId}/photos/${photoId}`, { cover: true }),
  // Every photo of the bean, in the new order; the first is the cover.
  reorderPhotos: (workspaceId: string, beanId: string, photoIds: string[]) =>
    api.put<{ photos: BeanPhoto[] }>(`${base(workspaceId)}/${beanId}/photos/order`, { photoIds }),
  removePhoto: (workspaceId: string, beanId: string, photoId: string) => api.delete(`${base(workspaceId)}/${beanId}/photos/${photoId}`),
  // A cropped image in a photo's place: a new id (images are cached for good), same position.
  replacePhoto: (workspaceId: string, beanId: string, photoId: string, image: Blob) =>
    api.put<{ photo: BeanPhoto; photos: BeanPhoto[] }>(`${base(workspaceId)}/${beanId}/photos/${photoId}/image`, image),
  photoUrl: (workspaceId: string, beanId: string, photoId: string) => `${API_URL}${base(workspaceId)}/${beanId}/photos/${photoId}`,
  // Reads the label off 1–6 photos, base64 (docs/api/bean-label.md §4d). Can
  // take half a minute; 403 when the workspace has it off.
  // web: then look it up on the web (needs labelWebLookup); website: the form's.
  readLabel: (workspaceId: string, images: string[]) => api.post<LabelReadResult>(`/api/workspaces/${workspaceId}/bean-label`, { images }),
  lookUpBean: (workspaceId: string, fields: LabelLookUp) => api.post<LabelWebResult>(`/api/workspaces/${workspaceId}/bean-label/web`, { fields }),
};
