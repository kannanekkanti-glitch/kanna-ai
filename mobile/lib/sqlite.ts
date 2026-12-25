import * as SQLite from 'expo-sqlite';
import { Note, Task, CalendarEvent, FocusSession } from '@/types/models';

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

export async function getLocalDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync('kanna_local.db');
      await db.execAsync(`
        PRAGMA journal_mode = WAL;

        CREATE TABLE IF NOT EXISTS local_tasks (
          id TEXT PRIMARY KEY NOT NULL,
          user_id TEXT NOT NULL,
          payload TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          deleted_at TEXT
        );

        CREATE TABLE IF NOT EXISTS local_notes (
          id TEXT PRIMARY KEY NOT NULL,
          user_id TEXT NOT NULL,
          payload TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          deleted_at TEXT
        );

        CREATE TABLE IF NOT EXISTS local_events (
          id TEXT PRIMARY KEY NOT NULL,
          user_id TEXT NOT NULL,
          payload TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          deleted_at TEXT
        );

        CREATE TABLE IF NOT EXISTS local_focus_sessions (
          id TEXT PRIMARY KEY NOT NULL,
          user_id TEXT NOT NULL,
          payload TEXT NOT NULL,
          started_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS sync_queue (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          entity TEXT NOT NULL,
          entity_id TEXT NOT NULL,
          operation TEXT NOT NULL,
          payload TEXT NOT NULL,
          queued_at TEXT NOT NULL
        );
      `);
      return db;
    })();
  }
  return dbPromise;
}

export async function cacheTasks(tasks: Task[]): Promise<void> {
  const db = await getLocalDb();
  await db.withTransactionAsync(async () => {
    for (const task of tasks) {
      await db.runAsync(
        `INSERT OR REPLACE INTO local_tasks (id, user_id, payload, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?)`,
        [task.id, task.user_id, JSON.stringify(task), task.updated_at, task.deleted_at]
      );
    }
  });
}

export async function getCachedTasks(userId: string): Promise<Task[]> {
  const db = await getLocalDb();
  const rows = await db.getAllAsync<{ payload: string }>(
    `SELECT payload FROM local_tasks WHERE user_id = ? AND deleted_at IS NULL ORDER BY updated_at DESC`,
    [userId]
  );
  return rows.map((r) => JSON.parse(r.payload) as Task);
}

export async function cacheNotes(notes: Note[]): Promise<void> {
  const db = await getLocalDb();
  await db.withTransactionAsync(async () => {
    for (const note of notes) {
      await db.runAsync(
        `INSERT OR REPLACE INTO local_notes (id, user_id, payload, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?)`,
        [note.id, note.user_id, JSON.stringify(note), note.updated_at, note.deleted_at]
      );
    }
  });
}

export async function getCachedNotes(userId: string): Promise<Note[]> {
  const db = await getLocalDb();
  const rows = await db.getAllAsync<{ payload: string }>(
    `SELECT payload FROM local_notes WHERE user_id = ? AND deleted_at IS NULL ORDER BY updated_at DESC`,
    [userId]
  );
  return rows.map((r) => JSON.parse(r.payload) as Note);
}

export async function cacheEvents(events: CalendarEvent[]): Promise<void> {
  const db = await getLocalDb();
  await db.withTransactionAsync(async () => {
    for (const event of events) {
      await db.runAsync(
        `INSERT OR REPLACE INTO local_events (id, user_id, payload, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?)`,
        [event.id, event.user_id, JSON.stringify(event), event.updated_at, event.deleted_at]
      );
    }
  });
}

export async function getCachedEvents(userId: string): Promise<CalendarEvent[]> {
  const db = await getLocalDb();
  const rows = await db.getAllAsync<{ payload: string }>(
    `SELECT payload FROM local_events WHERE user_id = ? AND deleted_at IS NULL ORDER BY updated_at DESC`,
    [userId]
  );
  return rows.map((r) => JSON.parse(r.payload) as CalendarEvent);
}

export async function cacheFocusSession(session: FocusSession): Promise<void> {
  const db = await getLocalDb();
  await db.runAsync(
    `INSERT OR REPLACE INTO local_focus_sessions (id, user_id, payload, started_at) VALUES (?, ?, ?, ?)`,
    [session.id, session.user_id, JSON.stringify(session), session.started_at]
  );
}

export async function getCachedFocusSessions(userId: string): Promise<FocusSession[]> {
  const db = await getLocalDb();
  const rows = await db.getAllAsync<{ payload: string }>(
    `SELECT payload FROM local_focus_sessions WHERE user_id = ? ORDER BY started_at DESC LIMIT 100`,
    [userId]
  );
  return rows.map((r) => JSON.parse(r.payload) as FocusSession);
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
  const db = await getLocalDb();
  await db.runAsync(
    `INSERT INTO sync_queue (entity, entity_id, operation, payload, queued_at) VALUES (?, ?, ?, ?, ?)`,
    [entity, entityId, operation, JSON.stringify(payload), new Date().toISOString()]
  );
}

export async function getPendingSyncItems(): Promise<SyncQueueItem[]> {
  const db = await getLocalDb();
  return db.getAllAsync<SyncQueueItem>(`SELECT * FROM sync_queue ORDER BY id ASC`);
}

export async function removeSyncItem(id: number): Promise<void> {
  const db = await getLocalDb();
  await db.runAsync(`DELETE FROM sync_queue WHERE id = ?`, [id]);
}

export async function countPendingSync(): Promise<number> {
  const db = await getLocalDb();
  const row = await db.getFirstAsync<{ cnt: number }>(`SELECT COUNT(*) as cnt FROM sync_queue`);
  return row?.cnt ?? 0;
}
