export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';
export type TaskStatus = 'pending' | 'in_progress' | 'completed';
export type RecurrenceRule = 'daily' | 'weekdays' | 'weekly' | 'monthly' | null;

export interface Subtask {
  id: string;
  task_id: string;
  user_id: string;
  title: string;
  completed: boolean;
  position: number;
  updated_at: string;
}

export interface Task {
  id: string;
  user_id: string;
  title: string;
  description: string;
  category: string;
  priority: TaskPriority;
  ai_priority_score: number | null;
  ai_priority_reason: string | null;
  status: TaskStatus;
  due_at: string | null;
  reminder_at: string | null;
  recurrence_rule: RecurrenceRule;
  estimated_minutes: number | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  subtasks?: Subtask[];
}

export interface CalendarEvent {
  id: string;
  user_id: string;
  title: string;
  description: string;
  location: string | null;
  category: 'personal' | 'work' | 'academic' | 'health' | 'focus' | 'deadline';
  color: string;
  start_at: string;
  end_at: string;
  all_day: boolean;
  reminder_minutes: number | null;
  source: 'kanna' | 'device' | 'google';
  external_event_id: string | null;
  updated_at: string;
  deleted_at: string | null;
}

export interface NoteAttachment {
  name: string;
  uri: string;
  mimeType?: string;
}

export interface Note {
  id: string;
  user_id: string;
  title: string;
  content: string;
  summary: string | null;
  subject: string | null;
  tags: string[];
  is_pinned: boolean;
  attachments: NoteAttachment[];
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface Habit {
  id: string;
  user_id: string;
  title: string;
  description: string;
  frequency: 'daily' | 'weekdays' | 'weekly';
  target_per_day: number;
  unit: string;
  color: string;
  reminder_time: string | null;
  current_streak: number;
  best_streak: number;
  updated_at: string;
  deleted_at: string | null;
}

export interface HabitLog {
  id: string;
  habit_id: string;
  user_id: string;
  log_date: string;
  completed_count: number;
  updated_at: string;
}

export interface Goal {
  id: string;
  user_id: string;
  title: string;
  description: string;
  category: 'personal' | 'academic' | 'career' | 'health' | 'financial';
  target_value: number;
  current_value: number;
  unit: string;
  target_date: string | null;
  status: 'active' | 'completed' | 'archived';
  updated_at: string;
}

export interface FocusSession {
  id: string;
  user_id: string;
  task_id: string | null;
  label: string;
  mode: 'pomodoro' | 'short_break' | 'long_break' | 'custom';
  duration_minutes: number;
  completed: boolean;
  started_at: string;
  ended_at: string;
}

export interface StudentItem {
  id: string;
  user_id: string;
  item_type: 'assignment' | 'exam' | 'project' | 'revision';
  subject: string;
  title: string;
  description: string;
  due_at: string | null;
  progress: number;
  status: 'pending' | 'in_progress' | 'completed';
  updated_at: string;
}

export interface Flashcard {
  front: string;
  back: string;
  hint?: string;
}

export interface StudyDeck {
  id: string;
  user_id: string;
  subject: string;
  title: string;
  cards: Flashcard[];
  updated_at: string;
}

export interface ProposedAction {
  id: string;
  type: 'create_task' | 'create_event' | 'create_habit';
  payload: Record<string, unknown>;
}

export interface ChatSession {
  id: string;
  user_id: string;
  title: string;
  created_at: string;
  updated_at: string;
}

export interface ChatMessage {
  id: string;
  session_id: string;
  user_id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  attachments: Array<{ name: string; type: string }>;
  proposed_actions: ProposedAction[];
  actions_status: 'none' | 'pending' | 'confirmed' | 'dismissed';
  created_at: string;
}

export interface Profile {
  id: string;
  email: string;
  full_name: string;
  avatar_url: string | null;
  role_focus: 'student' | 'professional' | 'creator' | 'balanced';
  timezone: string;
  theme_preference: 'dark' | 'light' | 'system';
  biometric_lock_enabled: boolean;
  ai_memory_enabled: boolean;
  onboarding_completed: boolean;
  daily_focus_goal_minutes: number;
}

export interface IntelligencePayload {
  headline: string;
  summary: string;
  motivationalMessage: string;
  topPriorities: string[];
  recommendations: string[];
  rescheduleSuggestions: Array<{
    taskTitle: string;
    reason: string;
    suggestedWindow: string;
  }>;
  productivityScore: number;
}

export interface NotificationPrefs {
  user_id: string;
  deadlines_enabled: boolean;
  reminders_enabled: boolean;
  daily_briefing_enabled: boolean;
  daily_briefing_time: string;
  habit_reminders_enabled: boolean;
  focus_completion_enabled: boolean;
  calendar_events_enabled: boolean;
  weekly_summary_enabled: boolean;
  quiet_hours_enabled: boolean;
  quiet_hours_start: string;
  quiet_hours_end: string;
}
