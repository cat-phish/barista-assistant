import { api, API_URL } from './client';
import type { AccountFile, AccountSection } from '../lib/accountSettings';
import type { AiPreferences, AiPreferencesSettings, AiPrompt, AiPromptSettings, MyResearch, NotificationChannel, ResearchPut, SongInfo, User, UserPreferences } from './types';

// Your brews with quick tastes, and how many of them would get a score (§1 "Turning Easy mode off").
export interface QuickTasteCounts {
  brews: number;
  wouldChange: number;
}

export const authApi = {
  me: () => api.get<{ user: User }>('/api/auth/me'),
  setName: (name: string | null) => api.patch<{ user: User }>('/api/auth/me', { name }),
  // Your own Year in Coffee song (§1, "Year song"): the file itself, up to 10 MB.
  uploadSong: (file: File) => api.put<{ song: SongInfo }>(`/api/auth/me/song?name=${encodeURIComponent(file.name.replace(/\.[^.]+$/, ''))}`, file),
  removeSong: () => api.delete('/api/auth/me/song'),
  // The AI chat's picture (§1, "Chat avatar"): any image, re-encoded by the server.
  uploadChatAvatar: (file: File) => api.put<{ chatAvatar: { uploadedAt: string } }>('/api/auth/me/chat-avatar', file),
  removeChatAvatar: () => api.delete('/api/auth/me/chat-avatar'),
  chatAvatarUrl: (uploadedAt: string) => `${API_URL}/api/auth/me/chat-avatar?v=${encodeURIComponent(uploadedAt)}`,
  login: (email: string, password: string) => api.post<{ user: User }>('/api/auth/login', { email, password }),
  register: (email: string, password: string) => api.post<{ user: User } | { pending: true }>('/api/auth/register', { email, password }),
  // Whether this server takes new accounts (ALLOW_REGISTRATION, §1).
  registration: () => api.get<{ open: boolean; inviteOnly: boolean; emailVerification: boolean }>('/api/auth/registration'),
  // §1e, only on servers with EMAIL_VERIFICATION on: mail me a link / redeem the link's token.
  sendVerification: () => api.post<void>('/api/auth/verify-email/send'),
  verifyEmail: (token: string) => api.post<void>('/api/auth/verify-email', { token }),
  logout: () => api.post<void>('/api/auth/logout'),
  // Any subset; the response is the whole set, defaults filled in.
  setPreferences: (changes: Partial<UserPreferences>) => api.patch<{ preferences: UserPreferences }>('/api/auth/me/preferences', changes),
  // Turning Easy mode off, with or without scores from your quick tastes (§1).
  quickTasteCounts: () => api.get<QuickTasteCounts>('/api/auth/me/quick-tastes'),
  easyModeOff: (convert: boolean) => api.post<{ preferences: UserPreferences }>('/api/auth/me/easy-mode/off', { convert }),
  // docs/api/auth.md §1: logs out the caller's other sessions; this one gets a fresh cookie.
  changePassword: (currentPassword: string, newPassword: string) => api.post<void>('/api/auth/password', { currentPassword, newPassword }),
  // 409 while the caller is the only owner of a workspace (body.workspaces lists them).
  deleteAccount: (password: string) => api.delete('/api/auth/me', { password }),
  // Your own AI prompt (§1c), with the default sections to show.
  aiPrompt: () => api.get<AiPromptSettings>('/api/auth/me/ai-prompt'),
  setAiPrompt: (prompt: AiPrompt) => api.put<AiPromptSettings>('/api/auth/me/ai-prompt', prompt),
  // Learned preferences (docs/api/auth.md §1d).
  aiPreferences: () => api.get<AiPreferencesSettings>('/api/auth/me/ai-preferences'),
  setAiPreferences: (body: { learn: AiPreferences['learn']; apply: AiPreferences['apply']; items: Array<{ id?: string; text: string }> }) =>
    api.put<AiPreferencesSettings>('/api/auth/me/ai-preferences', body),
  answerProposal: (id: string, action: 'accept' | 'dismiss') => api.post<AiPreferencesSettings>(`/api/auth/me/ai-preferences/proposals/${encodeURIComponent(id)}/${action}`),
  // Research settings (docs/api/research.md §1f): yours.
  research: () => api.get<MyResearch>('/api/auth/me/research'),
  setResearch: (body: ResearchPut) => api.put<MyResearch>('/api/auth/me/research', body),
  researchSeen: () => api.post<MyResearch>('/api/auth/me/research/seen'),
  // Account settings file (§1 "Account settings"): your own, channel secrets blank.
  exportSettings: () => api.get<AccountFile>('/api/auth/me/settings/export'),
  importSettings: (file: AccountFile, sections: AccountSection[]) =>
    api.post<{ preferences: UserPreferences; channels: NotificationChannel[] }>('/api/auth/me/settings/import', { file, sections }),
  learnNow: (workspaceId: string) => api.post<{ queued: true }>(`/api/workspaces/${encodeURIComponent(workspaceId)}/ai-preferences/update`),
};
