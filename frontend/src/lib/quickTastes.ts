// The quick tastes, @barista/shared/quickTastes imported as source: the
// frontend image copies that one file in (frontend/Dockerfile).
import { QUICK_TASTE_LABELS, type QuickTaste } from '../../../shared/src/quickTastes';

export * from '../../../shared/src/quickTastes';

// A brew's quick tastes in one line, '' for none.
export const quickTastesText = (tastes: readonly QuickTaste[] | null): string => (tastes ?? []).map((t) => QUICK_TASTE_LABELS[t]).join(' · ');
