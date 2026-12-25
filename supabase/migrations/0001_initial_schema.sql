-- KANNA Database Schema Migration (0001_initial_schema.sql)
-- Follows Supabase & Postgres best practices:
-- - RLS enabled on every public table
-- - Policies target `TO authenticated` explicitly (no deprecated auth.role())
-- - auth.uid() wrapped in (select auth.uid()) for planner caching
-- - UPDATE policies define both USING and WITH CHECK
-- - Views use security_invoker = true
-- - Foreign key and RLS predicate columns are indexed
-- - Soft-delete + updated_at columns support offline-first LWW sync

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Helper functions
-- ---------------------------------------------------------------------------
create or replace function public.handle_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

-- Automatically provision profile & notification preferences on signup
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name, avatar_url)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', split_part(coalesce(new.email, 'user'), '@', 1)),
    new.raw_user_meta_data ->> 'avatar_url'
  )
  on conflict (id) do nothing;

  insert into public.notification_preferences (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 1. Profiles
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text not null default '',
  avatar_url text,
  role_focus text not null default 'professional' check (role_focus in ('student', 'professional', 'creator', 'balanced')),
  timezone text not null default 'UTC',
  theme_preference text not null default 'system' check (theme_preference in ('dark', 'light', 'system')),
  biometric_lock_enabled boolean not null default false,
  ai_memory_enabled boolean not null default true,
  onboarding_completed boolean not null default false,
  daily_focus_goal_minutes integer not null default 120 check (daily_focus_goal_minutes between 15 and 720),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create trigger profiles_updated_at
  before update on public.profiles
  for each row execute function public.handle_updated_at();

alter table public.profiles enable row level security;

create policy "profiles_select_own"
  on public.profiles for select
  to authenticated
  using ((select auth.uid()) = id);

create policy "profiles_insert_own"
  on public.profiles for insert
  to authenticated
  with check ((select auth.uid()) = id);

create policy "profiles_update_own"
  on public.profiles for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

create policy "profiles_delete_own"
  on public.profiles for delete
  to authenticated
  using ((select auth.uid()) = id);

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- 2. Notification preferences & Push tokens
-- ---------------------------------------------------------------------------
create table if not exists public.notification_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  deadlines_enabled boolean not null default true,
  reminders_enabled boolean not null default true,
  daily_briefing_enabled boolean not null default true,
  daily_briefing_time text not null default '08:00',
  habit_reminders_enabled boolean not null default true,
  focus_completion_enabled boolean not null default true,
  calendar_events_enabled boolean not null default true,
  weekly_summary_enabled boolean not null default true,
  quiet_hours_enabled boolean not null default false,
  quiet_hours_start text not null default '22:00',
  quiet_hours_end text not null default '07:00',
  updated_at timestamptz not null default timezone('utc', now())
);

create trigger notification_preferences_updated_at
  before update on public.notification_preferences
  for each row execute function public.handle_updated_at();

alter table public.notification_preferences enable row level security;

create policy "notif_prefs_select_own" on public.notification_preferences
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "notif_prefs_insert_own" on public.notification_preferences
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "notif_prefs_update_own" on public.notification_preferences
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create table if not exists public.push_tokens (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  token text not null,
  platform text not null check (platform in ('ios', 'android')),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (user_id, token)
);

create index if not exists push_tokens_user_id_idx on public.push_tokens (user_id);
alter table public.push_tokens enable row level security;

create policy "push_tokens_select_own" on public.push_tokens
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "push_tokens_insert_own" on public.push_tokens
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "push_tokens_update_own" on public.push_tokens
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "push_tokens_delete_own" on public.push_tokens
  for delete to authenticated using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- 3. Tasks & Subtasks
-- ---------------------------------------------------------------------------
create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  description text not null default '',
  category text not null default 'personal',
  priority text not null default 'medium' check (priority in ('low', 'medium', 'high', 'urgent')),
  ai_priority_score integer check (ai_priority_score between 0 and 100),
  ai_priority_reason text,
  status text not null default 'pending' check (status in ('pending', 'in_progress', 'completed')),
  due_at timestamptz,
  reminder_at timestamptz,
  recurrence_rule text check (recurrence_rule in ('daily', 'weekdays', 'weekly', 'monthly') or recurrence_rule is null),
  estimated_minutes integer check (estimated_minutes is null or estimated_minutes > 0),
  completed_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  deleted_at timestamptz
);

create index if not exists tasks_user_status_due_idx on public.tasks (user_id, status, due_at) where deleted_at is null;
create index if not exists tasks_user_updated_idx on public.tasks (user_id, updated_at);

create trigger tasks_updated_at
  before update on public.tasks
  for each row execute function public.handle_updated_at();

alter table public.tasks enable row level security;

create policy "tasks_select_own" on public.tasks
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "tasks_insert_own" on public.tasks
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "tasks_update_own" on public.tasks
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "tasks_delete_own" on public.tasks
  for delete to authenticated using ((select auth.uid()) = user_id);

create table if not exists public.subtasks (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  completed boolean not null default false,
  position integer not null default 0,
  updated_at timestamptz not null default timezone('utc', now()),
  deleted_at timestamptz
);

create index if not exists subtasks_task_id_idx on public.subtasks (task_id);
create index if not exists subtasks_user_id_idx on public.subtasks (user_id);

create trigger subtasks_updated_at
  before update on public.subtasks
  for each row execute function public.handle_updated_at();

alter table public.subtasks enable row level security;

create policy "subtasks_select_own" on public.subtasks
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "subtasks_insert_own" on public.subtasks
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "subtasks_update_own" on public.subtasks
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "subtasks_delete_own" on public.subtasks
  for delete to authenticated using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- 4. Calendar Events
-- ---------------------------------------------------------------------------
create table if not exists public.calendar_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  description text not null default '',
  location text,
  category text not null default 'personal' check (category in ('personal', 'work', 'academic', 'health', 'focus', 'deadline')),
  color text not null default '#7C3AED',
  start_at timestamptz not null,
  end_at timestamptz not null,
  all_day boolean not null default false,
  reminder_minutes integer default 15,
  source text not null default 'kanna' check (source in ('kanna', 'device', 'google')),
  external_event_id text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  deleted_at timestamptz,
  constraint calendar_events_valid_range check (end_at >= start_at)
);

create index if not exists calendar_events_user_start_idx on public.calendar_events (user_id, start_at) where deleted_at is null;
create index if not exists calendar_events_user_updated_idx on public.calendar_events (user_id, updated_at);

create trigger calendar_events_updated_at
  before update on public.calendar_events
  for each row execute function public.handle_updated_at();

alter table public.calendar_events enable row level security;

create policy "events_select_own" on public.calendar_events
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "events_insert_own" on public.calendar_events
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "events_update_own" on public.calendar_events
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "events_delete_own" on public.calendar_events
  for delete to authenticated using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- 5. Notes
-- ---------------------------------------------------------------------------
create table if not exists public.notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'Untitled note',
  content text not null default '',
  summary text,
  subject text,
  tags text[] not null default '{}',
  is_pinned boolean not null default false,
  attachments jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  deleted_at timestamptz
);

create index if not exists notes_user_pinned_updated_idx on public.notes (user_id, is_pinned desc, updated_at desc) where deleted_at is null;

create trigger notes_updated_at
  before update on public.notes
  for each row execute function public.handle_updated_at();

alter table public.notes enable row level security;

create policy "notes_select_own" on public.notes
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "notes_insert_own" on public.notes
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "notes_update_own" on public.notes
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "notes_delete_own" on public.notes
  for delete to authenticated using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- 6. Habits, Habit Logs & Goals
-- ---------------------------------------------------------------------------
create table if not exists public.habits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  description text not null default '',
  frequency text not null default 'daily' check (frequency in ('daily', 'weekdays', 'weekly')),
  target_per_day integer not null default 1 check (target_per_day between 1 and 50),
  unit text not null default 'times',
  color text not null default '#7C3AED',
  reminder_time text,
  current_streak integer not null default 0,
  best_streak integer not null default 0,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  deleted_at timestamptz
);

create index if not exists habits_user_id_idx on public.habits (user_id) where deleted_at is null;

create trigger habits_updated_at
  before update on public.habits
  for each row execute function public.handle_updated_at();

alter table public.habits enable row level security;

create policy "habits_select_own" on public.habits
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "habits_insert_own" on public.habits
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "habits_update_own" on public.habits
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "habits_delete_own" on public.habits
  for delete to authenticated using ((select auth.uid()) = user_id);

create table if not exists public.habit_logs (
  id uuid primary key default gen_random_uuid(),
  habit_id uuid not null references public.habits(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  log_date date not null,
  completed_count integer not null default 1 check (completed_count >= 0),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (habit_id, log_date)
);

create index if not exists habit_logs_user_date_idx on public.habit_logs (user_id, log_date desc);

alter table public.habit_logs enable row level security;

create policy "habit_logs_select_own" on public.habit_logs
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "habit_logs_insert_own" on public.habit_logs
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "habit_logs_update_own" on public.habit_logs
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "habit_logs_delete_own" on public.habit_logs
  for delete to authenticated using ((select auth.uid()) = user_id);

create table if not exists public.goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  description text not null default '',
  category text not null default 'personal' check (category in ('personal', 'academic', 'career', 'health', 'financial')),
  target_value numeric not null default 100 check (target_value > 0),
  current_value numeric not null default 0 check (current_value >= 0),
  unit text not null default '%',
  target_date date,
  status text not null default 'active' check (status in ('active', 'completed', 'archived')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  deleted_at timestamptz
);

create index if not exists goals_user_id_idx on public.goals (user_id) where deleted_at is null;

create trigger goals_updated_at
  before update on public.goals
  for each row execute function public.handle_updated_at();

alter table public.goals enable row level security;

create policy "goals_select_own" on public.goals
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "goals_insert_own" on public.goals
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "goals_update_own" on public.goals
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "goals_delete_own" on public.goals
  for delete to authenticated using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- 7. Focus Sessions
-- ---------------------------------------------------------------------------
create table if not exists public.focus_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  task_id uuid references public.tasks(id) on delete set null,
  label text not null default 'Deep Focus',
  mode text not null default 'pomodoro' check (mode in ('pomodoro', 'short_break', 'long_break', 'custom')),
  duration_minutes integer not null check (duration_minutes between 1 and 240),
  completed boolean not null default true,
  started_at timestamptz not null,
  ended_at timestamptz not null,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists focus_sessions_user_started_idx on public.focus_sessions (user_id, started_at desc);

alter table public.focus_sessions enable row level security;

create policy "focus_select_own" on public.focus_sessions
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "focus_insert_own" on public.focus_sessions
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "focus_update_own" on public.focus_sessions
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "focus_delete_own" on public.focus_sessions
  for delete to authenticated using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- 8. Student Space (Assignments, Exams, Study Decks & Flashcards, Projects)
-- ---------------------------------------------------------------------------
create table if not exists public.student_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  item_type text not null check (item_type in ('assignment', 'exam', 'project', 'revision')),
  subject text not null,
  title text not null,
  description text not null default '',
  due_at timestamptz,
  progress integer not null default 0 check (progress between 0 and 100),
  status text not null default 'pending' check (status in ('pending', 'in_progress', 'completed')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  deleted_at timestamptz
);

create index if not exists student_items_user_type_due_idx on public.student_items (user_id, item_type, due_at) where deleted_at is null;

create trigger student_items_updated_at
  before update on public.student_items
  for each row execute function public.handle_updated_at();

alter table public.student_items enable row level security;

create policy "student_items_select_own" on public.student_items
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "student_items_insert_own" on public.student_items
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "student_items_update_own" on public.student_items
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "student_items_delete_own" on public.student_items
  for delete to authenticated using ((select auth.uid()) = user_id);

create table if not exists public.study_decks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  subject text not null,
  title text not null,
  cards jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists study_decks_user_id_idx on public.study_decks (user_id);

create trigger study_decks_updated_at
  before update on public.study_decks
  for each row execute function public.handle_updated_at();

alter table public.study_decks enable row level security;

create policy "study_decks_select_own" on public.study_decks
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "study_decks_insert_own" on public.study_decks
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "study_decks_update_own" on public.study_decks
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "study_decks_delete_own" on public.study_decks
  for delete to authenticated using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- 9. AI Chat Sessions, Messages & User-Controlled AI Memory
-- ---------------------------------------------------------------------------
create table if not exists public.chat_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'New conversation',
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists chat_sessions_user_updated_idx on public.chat_sessions (user_id, updated_at desc);

create trigger chat_sessions_updated_at
  before update on public.chat_sessions
  for each row execute function public.handle_updated_at();

alter table public.chat_sessions enable row level security;

create policy "chat_sessions_select_own" on public.chat_sessions
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "chat_sessions_insert_own" on public.chat_sessions
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "chat_sessions_update_own" on public.chat_sessions
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "chat_sessions_delete_own" on public.chat_sessions
  for delete to authenticated using ((select auth.uid()) = user_id);

create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.chat_sessions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user', 'assistant', 'system')),
  content text not null,
  attachments jsonb not null default '[]'::jsonb,
  proposed_actions jsonb not null default '[]'::jsonb,
  actions_status text not null default 'none' check (actions_status in ('none', 'pending', 'confirmed', 'dismissed')),
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists chat_messages_session_created_idx on public.chat_messages (session_id, created_at asc);
create index if not exists chat_messages_user_id_idx on public.chat_messages (user_id);

alter table public.chat_messages enable row level security;

create policy "chat_messages_select_own" on public.chat_messages
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "chat_messages_insert_own" on public.chat_messages
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "chat_messages_update_own" on public.chat_messages
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "chat_messages_delete_own" on public.chat_messages
  for delete to authenticated using ((select auth.uid()) = user_id);

create table if not exists public.ai_memories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  content text not null,
  category text not null default 'preference' check (category in ('preference', 'routine', 'goal', 'academic', 'context')),
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists ai_memories_user_id_idx on public.ai_memories (user_id, created_at desc);

alter table public.ai_memories enable row level security;

create policy "ai_memories_select_own" on public.ai_memories
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "ai_memories_insert_own" on public.ai_memories
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "ai_memories_update_own" on public.ai_memories
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "ai_memories_delete_own" on public.ai_memories
  for delete to authenticated using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- 10. KANNA Intelligence Reports (Briefings, Reviews, Reschedule Suggestions)
-- ---------------------------------------------------------------------------
create table if not exists public.intelligence_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  report_type text not null check (report_type in ('morning_briefing', 'evening_summary', 'weekly_review', 'action_plan')),
  report_date date not null default current_date,
  payload jsonb not null,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists intelligence_reports_user_date_idx on public.intelligence_reports (user_id, report_type, report_date desc);

alter table public.intelligence_reports enable row level security;

create policy "intelligence_select_own" on public.intelligence_reports
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "intelligence_insert_own" on public.intelligence_reports
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "intelligence_delete_own" on public.intelligence_reports
  for delete to authenticated using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- 11. External Calendar Connections (Tokens stored server-side only!)
-- Note: RLS enabled with NO client policies so only service_role backend reads tokens.
-- ---------------------------------------------------------------------------
create table if not exists public.calendar_integrations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('google')),
  access_token text not null,
  refresh_token text,
  expires_at timestamptz,
  calendar_email text,
  updated_at timestamptz not null default timezone('utc', now()),
  unique (user_id, provider)
);

alter table public.calendar_integrations enable row level security;
revoke all on public.calendar_integrations from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 12. Security-Invoker Analytics View
-- ---------------------------------------------------------------------------
create or replace view public.v_daily_productivity_stats
with (security_invoker = true) as
select
  t.user_id,
  current_date as stat_date,
  count(*) filter (where t.status = 'completed' and t.completed_at::date = current_date) as tasks_completed_today,
  count(*) filter (where t.status <> 'completed' and t.deleted_at is null) as tasks_open,
  coalesce((
    select sum(fs.duration_minutes)
    from public.focus_sessions fs
    where fs.user_id = t.user_id
      and fs.completed = true
      and fs.started_at::date = current_date
  ), 0) as focus_minutes_today
from public.tasks t
where t.deleted_at is null
group by t.user_id;

grant select on public.v_daily_productivity_stats to authenticated;
