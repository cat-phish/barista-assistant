// What the AI chat calls itself and shows on its replies (docs/api/auth.md
// §1, chatName and "Chat avatar"): the person's own, else "AI".
import { authApi } from '../api/auth';
import type { User } from '../api/types';

export interface ChatResponder {
  name: string;
  badge: string; // up to 2 letters for the round badge when there's no picture
  avatarUrl: string | null;
}

export function badgeText(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'AI';
  // Whole characters (emoji too), not UTF-16 halves.
  const first = (w: string) => Array.from(w)[0] ?? '';
  return words.length === 1 ? Array.from(words[0]!).slice(0, 2).join('') : first(words[0]!) + first(words[1]!);
}

export function chatResponder(user: Pick<User, 'preferences' | 'chatAvatar'> | null | undefined): ChatResponder {
  const name = user?.preferences.chatName || 'AI';
  return { name, badge: badgeText(name), avatarUrl: user?.chatAvatar ? authApi.chatAvatarUrl(user.chatAvatar.uploadedAt) : null };
}
