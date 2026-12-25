# KANNA — Your AI. Your Day. Your Way.

A minimal, cross-platform AI productivity mobile application for **Android and iOS**, built with React Native (Expo Router), Node.js + Express (TypeScript), Supabase (PostgreSQL + Auth + RLS), and OpenAI.

## Repository Layout

```text
KANNA (AI)/
├── supabase/
│   └── migrations/
│       ├── 0001_initial_schema.sql    # Tables, indexes, RLS policies, triggers, security_invoker view
│       └── 0002_storage_buckets.sql   # Private kanna-attachments bucket + scoped policies
├── backend/                           # Express + TypeScript API (keeps secret keys server-side)
│   ├── .env.example
│   └── src/
│       ├── config/env.ts              # Zod-validated env & capability flags
│       ├── lib/clients.ts             # OpenAI + user-scoped Supabase + server-only admin client
│       ├── middleware/auth.ts         # Supabase JWT verification + centralized error handler
│       ├── routes/
│       │   ├── ai.ts                  # SSE streaming chat, action confirm, PDF summary, notes, tasks, student
│       │   ├── intelligence.ts        # KANNA Intelligence briefings from real user data
│       │   ├── calendar.ts            # Google Calendar OAuth & sync (honest 501 when unconfigured)
│       │   └── account.ts             # JSON data export + permanent account deletion
│       └── server.ts
└── mobile/                            # React Native + Expo Router + NativeWind v4 + Reanimated
    ├── .env.example
    ├── app.json                       # iOS & Android permissions, Face ID, Calendar, Speech, Notifications
    ├── eas.json                       # EAS Build profiles (development, preview, production)
    ├── constants/theme.ts             # Minimal dark (midnight black) & light tokens + purple/blue accents
    ├── types/models.ts
    ├── lib/
    │   ├── supabase.ts                # LargeSecureStore (AES-256 + Expo SecureStore)
    │   ├── sqlite.ts                  # Offline SQLite cache + mutation sync queue
    │   ├── sync.ts                    # Last-Write-Wins timestamp conflict resolution
    │   ├── api.ts                     # Authenticated fetch + XHR SSE streaming client
    │   ├── notifications.ts           # Local reminder & daily briefing scheduler
    │   └── utils.ts                   # Haptics, greeting, UUID helper
    ├── stores/useAppStore.ts          # Zustand session, profile, theme, offline & biometric state
    ├── components/ui/                 # Minimal primitives: Screen, GlassCard, Button, Input, ProgressRing, BottomSheet, CustomTabBar
    └── app/
        ├── _layout.tsx                # Auth bootstrap, NetInfo sync listener, biometric app lock gate
        ├── index.tsx                  # Animated splash screen
        ├── onboarding.tsx             # 3-slide interactive onboarding
        ├── (auth)/                    # Login, Signup, Forgot Password, Profile Setup
        ├── (tabs)/                    # Home, Tasks, KANNA AI (center orb), Calendar, Profile
        ├── notes.tsx                  # AI Notes (offline SQLite + AI title/summarize + note→task)
        ├── focus.tsx                  # Focus Mode (Pomodoro, stats, history, offline)
        ├── student.tsx                # Student Space (items, exam countdown, AI flashcards/quiz/timetable)
        ├── habits.tsx                 # Habit & Goal Tracker (streaks, badges, goals)
        ├── intelligence.tsx           # KANNA Intelligence reports & reschedule suggestions
        └── settings.tsx               # Security, notifications, AI memory, privacy policy, export, delete
```

## Security Guarantees

- **Zero private keys in the mobile app**: `OPENAI_API_KEY` and `SUPABASE_SERVICE_ROLE_KEY` live exclusively in `backend/.env`.
- **Encrypted session persistence**: `LargeSecureStore` encrypts Supabase sessions with AES-256-CTR and stores the symmetric key in hardware-backed `expo-secure-store`.
- **Row-Level Security everywhere**: Every `public` table enforces `RLS` using `TO authenticated` and `(select auth.uid()) = user_id` (plus both `USING` and `WITH CHECK` on updates). OAuth tokens live in `calendar_integrations` with client access revoked.
- **Confirmation before AI mutations**: KANNA AI returns `proposed_actions` tool calls; nothing is written to tasks, calendar, or habits until you press **Confirm**.
- **No fake integrations**: Google Calendar OAuth returns `501` if unconfigured; voice recognition gracefully notes when an EAS dev build is required; Focus Mode does not claim OS app-blocking.

## 1. Database Setup (Supabase)

1. Create a Supabase project at https://supabase.com.
2. Run the two migrations in order using the Supabase SQL Editor or CLI:
   - `supabase/migrations/0001_initial_schema.sql`
   - `supabase/migrations/0002_storage_buckets.sql`
3. In **Authentication → Providers**, enable:
   - Email/Password (confirm email enabled)
   - Google OAuth (optional)
   - Apple Sign-In (required for iOS App Store if offering social login)

## 2. Backend Setup (Node.js + Express)

```bash
cd backend
cp .env.example .env
# Fill in SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, OPENAI_API_KEY
npm install
npm run typecheck
npm run dev
```

Verify health: `GET http://localhost:4000/health` returns active server capability flags (without leaking secrets).

## 3. Mobile Setup (Expo)

```bash
cd mobile
cp .env.example .env
# Set EXPO_PUBLIC_SUPABASE_URL, EXPO_PUBLIC_SUPABASE_ANON_KEY, and EXPO_PUBLIC_API_URL
# Note: On a physical phone, use your machine's LAN IP (e.g. http://192.168.1.10:4000) instead of localhost.
npm install
npm run typecheck
npx expo start
# Or run in a web browser:
npm run web
# Export static SPA web bundle to mobile/dist/:
npm run build:web
```

> **Cross-platform support (iOS, Android & Web):** Platform-specific adapters under `mobile/lib/` automatically keep web builds clean:
> - `supabase.web.ts` (uses browser `localStorage` + OAuth URL session detection; native uses encrypted `LargeSecureStore`)
> - `sqlite.web.ts` (uses `localStorage` offline queue; native uses `expo-sqlite`)
> - `notifications.web.ts` (uses Web Notifications API; native uses `expo-notifications`)
> - `voice.web.ts` (uses Web Speech API in Chrome/Edge/Safari; native uses `expo-speech-recognition` in EAS dev builds)
> - Native-only device APIs (Face ID/fingerprint lock, device calendar import, Apple Sign-In) gracefully degrade on web.

> **Note on Native Development Builds**: `expo-speech-recognition`, `expo-local-authentication` (Face ID), `expo-apple-authentication`, and native push notifications require a native development build rather than Expo Go.

## 4. Testing Checklist

- **Auth**: Sign up with email → verify inbox → sign in → complete profile setup → enable biometric lock → background & reopen app.
- **Offline mode**: Turn on Airplane Mode → confirm amber offline banner appears → create/edit a task and a note → turn off Airplane Mode → verify automatic sync flush in Profile.
- **KANNA AI**: Send `"Plan my day."` → verify real token-by-token streaming → ask `"Remind me to submit my assignment tomorrow"` → verify **Confirm / Dismiss** card appears before saving.
- **Calendar**: Add overlapping events → verify conflict banner appears. Test device calendar sync after granting permission.
- **Privacy**: Toggle AI Memory off/on in Settings, add/delete a memory item, and run **Export my data (JSON)**.

## 6. Desktop Apps (macOS, Windows & Linux — Electron)

KANNA packages the shared Expo Web SPA (`mobile/dist/`) into native **macOS** (`.dmg` / `.zip` for Apple Silicon & Intel), **Windows** (`.exe` NSIS installer & portable), and **Linux** (`.AppImage` & `.deb` for `x64` & `arm64`) apps via Electron:

```bash
cd desktop
npm install
# Run locally in a native desktop window (reads ../mobile/dist):
npm start
# Build Windows installers (.exe installer + portable):
npm run dist:win
# Build macOS installers (.dmg + .zip, run on macOS or via GitHub Actions):
npm run dist:mac
# Build Linux packages (.AppImage + .deb, run on Linux or via GitHub Actions):
npm run dist:linux
```

A ready-to-use GitHub Actions workflow template is included at `desktop/desktop-build.workflow.yml` — copy it to `.github/workflows/desktop-build.yml` (requires the GitHub `workflow` token scope or uploading via the GitHub web UI) to build macOS, Windows, and Linux installers on native runners and download the artifacts.

## 7. EAS Build & Deployment (Android & iOS)

```bash
npm install -g eas-cli
eas login
cd mobile
eas init
# Development client (includes native speech recognition, Face ID, Apple Sign-In)
eas build --profile development --platform all
# Production builds
eas build --profile production --platform android
eas build --profile production --platform ios
eas submit --platform all
```

Deploy `backend/` to any HTTPS Node host (Railway, Render, Fly.io, Cloud Run, etc.) with production env vars configured, then update `EXPO_PUBLIC_API_URL` in your EAS production environment secrets.
