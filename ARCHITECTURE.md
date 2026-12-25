# KANNA Architecture & Phased Delivery

## Phased Build Plan

1. **Phase 1 — Core Foundation (Implemented)**: Supabase schema + RLS, Express TypeScript API, encrypted Expo Auth (`LargeSecureStore`), splash/onboarding/auth, Home Dashboard, KANNA AI streaming chat with action confirmations, Intelligent Task Manager, Smart Calendar.
2. **Phase 2 — Productivity Suite (Implemented)**: AI Notes (offline SQLite + AI enhance + note-to-task), Focus Mode (Pomodoro + stats + notifications), Student Space (assignments, exam countdown, AI flashcards/quiz/timetable), Habits & Goals (streaks, badges, progress), KANNA Intelligence (briefings, weekly analysis, smart rescheduling), Settings & Privacy (AI memory, JSON export, account deletion).
3. **Phase 3 — Production Polish (Ready for Configuration)**: Add licensed ambient audio files to `mobile/assets/audio/`, supply app icon/adaptive icon PNGs in `mobile/assets/`, configure Google OAuth credentials, Apple Developer capabilities, and EAS secrets.

## API Contract Summary

All `/api/*` endpoints require `Authorization: Bearer <supabase_access_token>` (except Google's OAuth callback).

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/health` | Readiness & non-secret capability flags |
| `POST` | `/api/ai/chat/stream` | SSE OpenAI stream (`delta`, `actions`, `done`, `error`) |
| `POST` | `/api/ai/actions/confirm` | Execute user-confirmed tasks/events/habits |
| `POST` | `/api/ai/summarize-pdf` | Multipart PDF extraction (`pdf-parse`) + OpenAI summary |
| `POST` | `/api/ai/notes/enhance` | Auto-title, summarize, and extract tasks from a note |
| `POST` | `/api/ai/tasks/parse` | Natural language task parser |
| `POST` | `/api/ai/tasks/prioritize` | Rank open tasks (0–100 score + reason) |
| `POST` | `/api/ai/student/generate` | Generate `timetable`, `flashcards`, or `quiz` JSON |
| `POST` | `/api/intelligence/briefing` | Morning/evening/weekly/action-plan report |
| `GET` | `/api/intelligence/latest` | Recent saved intelligence reports |
| `GET` | `/api/calendar/google/status` | Check Google Calendar configuration & connection |
| `POST` | `/api/calendar/google/auth-url` | Generate Google OAuth URL (501 if unconfigured) |
| `GET` | `/api/calendar/google/callback` | Store tokens server-side in `calendar_integrations` |
| `POST` | `/api/calendar/google/sync` | Import primary Google Calendar events |
| `GET` | `/api/account/export` | Export all user-owned rows as JSON |
| `DELETE` | `/api/account` | Delete storage files and Supabase Auth user |

## Offline Sync Strategy

- Reads fall back to `expo-sqlite` tables (`local_tasks`, `local_notes`, `local_events`, `local_focus_sessions`).
- Writes made offline append to `sync_queue`.
- When connectivity returns (`NetInfo`), `flushSyncQueue()` replays queued writes using **Last-Write-Wins (LWW)** based on `updated_at`: if the server row has a strictly newer `updated_at`, the stale offline edit is skipped to avoid clobbering newer edits from another device.
