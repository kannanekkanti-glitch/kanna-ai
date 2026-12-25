import { supabase } from './supabase';
import { getPendingSyncItems, removeSyncItem } from './sqlite';

export interface SyncResult {
  flushed: number;
  conflictsResolved: number;
  errors: string[];
}

/**
 * Flushes offline SQLite mutations to Supabase using Last-Write-Wins (LWW)
 * timestamp conflict resolution so newer server edits are preserved.
 */
export async function flushSyncQueue(): Promise<SyncResult> {
  const items = await getPendingSyncItems();
  let flushed = 0;
  let conflictsResolved = 0;
  const errors: string[] = [];

  for (const item of items) {
    try {
      const payload = JSON.parse(item.payload) as Record<string, unknown>;

      if (item.operation === 'delete') {
        const { error } = await supabase
          .from(item.entity)
          .update({ deleted_at: new Date().toISOString() })
          .eq('id', item.entity_id);
        if (error) throw error;
        await removeSyncItem(item.id);
        flushed += 1;
        continue;
      }

      // Check server timestamp for conflict detection on updatable tables
      if (item.entity !== 'focus_sessions' && typeof payload.updated_at === 'string') {
        const { data: existing } = await supabase
          .from(item.entity)
          .select('updated_at')
          .eq('id', item.entity_id)
          .maybeSingle();

        if (existing?.updated_at) {
          const serverTime = new Date(existing.updated_at).getTime();
          const localTime = new Date(payload.updated_at).getTime();
          if (serverTime > localTime) {
            // Server version is newer — drop stale offline write and report resolution
            conflictsResolved += 1;
            await removeSyncItem(item.id);
            continue;
          }
        }
      }

      // Remove non-column nested fields before upsert
      const cleanPayload = { ...payload };
      delete cleanPayload.subtasks;

      const { error } = await supabase.from(item.entity).upsert(cleanPayload, { onConflict: 'id' });
      if (error) throw error;
      await removeSyncItem(item.id);
      flushed += 1;
    } catch (err) {
      errors.push(err instanceof Error ? err.message : 'Sync failed');
    }
  }

  return { flushed, conflictsResolved, errors };
}
