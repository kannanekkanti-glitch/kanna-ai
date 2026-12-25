import { CalendarEvent, FocusSession, Note, Task } from '@/types/models';

/**
 * Web-safe offline cache & sync queue backed by localStorage.
 * Metro automatically selects sqlite.web.ts on web and sqlite.ts (expo-sqlite) on iOS/Android.
 */
const PREFIX = 'kanna_cache_';

function readJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(`${PREFIX}${key}`);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${PREFIX}${key}`, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

function mergeById<T extends { id: string }>(existing: T[], incoming: T[]): T[] {
  const map = new Map<string, T>();
  for (const item of existing) map.set(item.id, item);
  for (const item of incoming) map.set(item.id, item);
  return Array.from(map.values());
}

export async function getLocalDb(): Promise<null> {
  return null;
}

export async function cacheTasks(tasks: Task[]): Promise<void> {
  const existing = readJson<Task[]>('tasks', []);
  writeJson('tasks', mergeById(existing, tasks));
}

export async function getCachedTasks(userId: string): Promise<Task[]> {
  return readJson<Task[]>('tasks', []).filter((t) => t.user_id === userId && !t.deleted_at);
}

export async function cacheNotes(notes: Note[]): Promise<void> {
  const existing = readJson<Note[]>('notes', []);
  writeJson('notes', mergeById(existing, notes));
}

export async function getCachedNotes(userId: string): Promise<Note[]> {
  return readJson<Note[]>('notes', []).filter((n) => n.user_id === userId && !n.deleted_at);
}

export async function cacheEvents(events: CalendarEvent[]): Promise<void> {
  const existing = readJson<CalendarEvent[]>('events', []);
  writeJson('events', mergeById(existing, events));
}

export async function getCachedEvents(userId: string): Promise<CalendarEvent[]> {
  return readJson<CalendarEvent[]>('events', []).filter(
    (e) => e.user_id === userId && !e.deleted_at
  );
}

export async function cacheFocusSession(session: FocusSession): Promise<void> {
  const existing = readJson<FocusSession[]>('focus_sessions', []);
  writeJson('focus_sessions', mergeById(existing, [session]));
}

export async function getCachedFocusSessions(userId: string): Promise<FocusSession[]> {
  return readJson<FocusSession[]>('focus_sessions', [])
    .filter((s) => s.user_id === userId)
    .slice(0, 100);
}

export interface SyncQueueItem {
  id: number;
  entity: 'tasks' | 'notes' | 'calendar_events' | 'focus_sessions';
  entity_id: string;
  operation: 'upsert' | 'delete';
  payload: string;
  queued_at: string;
}

export async function enqueueSync(
  entity: SyncQueueItem['entity'],
  entityId: string,
  operation: SyncQueueItem['operation'],
  payload: Record<string, unknown>
): Promise<void> {
  const queue = readJson<SyncQueueItem[]>('sync_queue', []);
  queue.push({
    id: Date.now() + Math.floor(Math.random() * 1000),
    entity,
    entity_id: entityId,
    operation,
    payload: JSON.stringify(payload),
    queued_at: new Date().toISOString(),
  });
  writeJson('sync_queue', queue);
}

export async function getPendingSyncItems(): Promise<SyncQueueItem[]> {
  return readJson<SyncQueueItem[]>('sync_queue', []);
}

export async function removeSyncItem(id: number): Promise<void> {
  const queue = readJson<SyncQueueItem[]>('sync_queue', []).filter((q) => q.id !== id);
  writeJson('sync_queue', queue);
}

export async function countPendingSync(): Promise<number> {
  return readJson<SyncQueueItem[]>('sync_queue', []).length;
}
