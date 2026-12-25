import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  FlatList,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Swipeable } from 'react-native-gesture-handler';
import { format, isFuture } from 'date-fns';
import {
  CheckCircle2,
  Circle,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react-native';
import { Screen } from '@/components/ui/Screen';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { priorityColors } from '@/constants/theme';
import { useTheme } from '@/hooks/useTheme';
import { useAppStore } from '@/stores/useAppStore';
import { supabase } from '@/lib/supabase';
import { cacheTasks, enqueueSync, getCachedTasks } from '@/lib/sqlite';
import { apiRequest } from '@/lib/api';
import { scheduleLocalReminder } from '@/lib/notifications';
import { haptics, uuid } from '@/lib/utils';
import { RecurrenceRule, Task, TaskPriority } from '@/types/models';

const VIEWS = ['pending', 'upcoming', 'completed'] as const;
const CATEGORIES = ['all', 'personal', 'work', 'study', 'health', 'errands'];
const PRIORITIES: TaskPriority[] = ['low', 'medium', 'high', 'urgent'];
const RECURRENCES: Array<{ label: string; value: RecurrenceRule }> = [
  { label: 'None', value: null },
  { label: 'Daily', value: 'daily' },
  { label: 'Weekdays', value: 'weekdays' },
  { label: 'Weekly', value: 'weekly' },
  { label: 'Monthly', value: 'monthly' },
];

export default function TasksScreen() {
  const colors = useTheme();
  const { session, isOffline } = useAppStore();
  const userId = session?.user?.id;

  const [tasks, setTasks] = useState<Task[]>([]);
  const [view, setView] = useState<(typeof VIEWS)[number]>('pending');
  const [category, setCategory] = useState('all');
  const [search, setSearch] = useState('');
  const [nlInput, setNlInput] = useState('');
  const [parsing, setParsing] = useState(false);
  const [prioritizing, setPrioritizing] = useState(false);

  const [sheetOpen, setSheetOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [taskCategory, setTaskCategory] = useState('personal');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [dueDateStr, setDueDateStr] = useState('');
  const [recurrence, setRecurrence] = useState<RecurrenceRule>(null);
  const [subtaskDraft, setSubtaskDraft] = useState('');
  const [subtasksList, setSubtasksList] = useState<string[]>([]);

  const loadTasks = useCallback(async () => {
    if (!userId) return;
    if (isOffline) {
      setTasks(await getCachedTasks(userId));
      return;
    }
    const { data, error } = await supabase
      .from('tasks')
      .select('*, subtasks(*)')
      .eq('user_id', userId)
      .is('deleted_at', null)
      .order('ai_priority_score', { ascending: false, nullsFirst: false })
      .order('due_at', { ascending: true, nullsFirst: false });

    if (!error && data) {
      const next = data as Task[];
      setTasks(next);
      await cacheTasks(next).catch(() => {});
    } else {
      setTasks(await getCachedTasks(userId));
    }
  }, [isOffline, userId]);

  useEffect(() => {
    loadTasks();
  }, [loadTasks]);

  const persistTask = async (task: Task, subtaskTitles: string[] = []) => {
    setTasks((prev) => [task, ...prev]);
    await cacheTasks([task]).catch(() => {});
    if (task.reminder_at) {
      scheduleLocalReminder({
        title: 'Task reminder',
        body: task.title,
        date: new Date(task.reminder_at),
      }).catch(() => {});
    }

    if (isOffline) {
      await enqueueSync('tasks', task.id, 'upsert', task as unknown as Record<string, unknown>);
      return;
    }

    const { subtasks: _ignore, ...dbTask } = task;
    const { error } = await supabase.from('tasks').upsert(dbTask);
    if (error) {
      await enqueueSync('tasks', task.id, 'upsert', task as unknown as Record<string, unknown>);
      return;
    }
    if (subtaskTitles.length > 0) {
      await supabase.from('subtasks').insert(
        subtaskTitles.map((st, idx) => ({
          id: uuid(),
          task_id: task.id,
          user_id: task.user_id,
          title: st,
          position: idx,
        }))
      );
      loadTasks();
    }
  };

  const handleCreateTask = async () => {
    if (!userId || !title.trim()) return;
    haptics.success();
    const parsedDue = dueDateStr.trim() ? new Date(dueDateStr.trim()) : null;
    const validDue = parsedDue && !Number.isNaN(parsedDue.getTime()) ? parsedDue.toISOString() : null;

    const newTask: Task = {
      id: uuid(),
      user_id: userId,
      title: title.trim(),
      description: description.trim(),
      category: taskCategory,
      priority,
      ai_priority_score: null,
      ai_priority_reason: null,
      status: 'pending',
      due_at: validDue,
      reminder_at: validDue,
      recurrence_rule: recurrence,
      estimated_minutes: null,
      completed_at: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      deleted_at: null,
    };

    await persistTask(newTask, subtasksList);
    setSheetOpen(false);
    setTitle('');
    setDescription('');
    setDueDateStr('');
    setRecurrence(null);
    setSubtasksList([]);
    setSubtaskDraft('');
  };

  const handleNaturalAdd = async () => {
    if (!nlInput.trim() || !userId) return;
    if (isOffline) {
      Alert.alert('Offline', 'Natural language parsing needs internet. Use the + button offline.');
      return;
    }
    setParsing(true);
    try {
      const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
      const parsed = await apiRequest<Partial<Task>>('/api/ai/tasks/parse', {
        method: 'POST',
        body: JSON.stringify({ input: nlInput.trim(), timezone }),
      });
      const newTask: Task = {
        id: uuid(),
        user_id: userId,
        title: parsed.title || nlInput.trim(),
        description: parsed.description || '',
        category: parsed.category || 'personal',
        priority: parsed.priority || 'medium',
        ai_priority_score: null,
        ai_priority_reason: null,
        status: 'pending',
        due_at: parsed.due_at || null,
        reminder_at: parsed.reminder_at || parsed.due_at || null,
        recurrence_rule: parsed.recurrence_rule || null,
        estimated_minutes: parsed.estimated_minutes || null,
        completed_at: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        deleted_at: null,
      };
      await persistTask(newTask);
      setNlInput('');
      haptics.success();
    } catch (err) {
      Alert.alert('Could not parse task', err instanceof Error ? err.message : 'Check backend setup.');
    } finally {
      setParsing(false);
    }
  };

  const handlePrioritize = async () => {
    if (isOffline) {
      Alert.alert('Offline', 'AI prioritization requires an internet connection.');
      return;
    }
    setPrioritizing(true);
    try {
      await apiRequest('/api/ai/tasks/prioritize', { method: 'POST' });
      haptics.success();
      await loadTasks();
    } catch (err) {
      Alert.alert('Prioritization failed', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setPrioritizing(false);
    }
  };

  const toggleComplete = async (task: Task) => {
    haptics.success();
    const nextStatus = task.status === 'completed' ? 'pending' : 'completed';
    const updated: Task = {
      ...task,
      status: nextStatus,
      completed_at: nextStatus === 'completed' ? new Date().toISOString() : null,
      updated_at: new Date().toISOString(),
    };
    setTasks((prev) => prev.map((t) => (t.id === task.id ? updated : t)));
    await cacheTasks([updated]).catch(() => {});
    if (isOffline) {
      await enqueueSync('tasks', updated.id, 'upsert', updated as unknown as Record<string, unknown>);
      return;
    }
    await supabase
      .from('tasks')
      .update({ status: updated.status, completed_at: updated.completed_at })
      .eq('id', task.id);
  };

  const deleteTask = async (task: Task) => {
    haptics.warning();
    setTasks((prev) => prev.filter((t) => t.id !== task.id));
    if (isOffline) {
      await enqueueSync('tasks', task.id, 'delete', { id: task.id });
      return;
    }
    await supabase.from('tasks').update({ deleted_at: new Date().toISOString() }).eq('id', task.id);
  };

  const filtered = tasks.filter((t) => {
    if (category !== 'all' && t.category !== category) return false;
    if (search.trim() && !t.title.toLowerCase().includes(search.toLowerCase())) return false;
    if (view === 'completed') return t.status === 'completed';
    if (view === 'upcoming') return t.status !== 'completed' && t.due_at && isFuture(new Date(t.due_at));
    return t.status !== 'completed';
  });

  return (
    <Screen>
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.text }]}>Tasks</Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Pressable
            onPress={handlePrioritize}
            disabled={prioritizing}
            style={[styles.iconBtn, { backgroundColor: colors.accentSoft }]}
            accessibilityLabel="AI Prioritize Tasks"
          >
            <Sparkles size={17} color={colors.accent} />
          </Pressable>
          <Pressable
            onPress={() => setSheetOpen(true)}
            style={[styles.iconBtn, { backgroundColor: colors.accent }]}
            accessibilityLabel="Add Task"
          >
            <Plus size={19} color="#FFFFFF" />
          </Pressable>
        </View>
      </View>

      {/* Natural Language Quick Add */}
      <View style={styles.nlWrap}>
        <View
          style={[styles.nlBar, { backgroundColor: colors.surface, borderColor: colors.border }]}
        >
          <Sparkles size={15} color={colors.accent} />
          <TextInput
            value={nlInput}
            onChangeText={setNlInput}
            placeholder="e.g. Submit math lab tomorrow at 5pm high priority"
            placeholderTextColor={colors.textMuted}
            style={[styles.nlInput, { color: colors.text }]}
            onSubmitEditing={handleNaturalAdd}
            returnKeyType="done"
          />
          {nlInput.trim() ? (
            <Pressable onPress={handleNaturalAdd} disabled={parsing}>
              <Text style={{ color: colors.accent, fontWeight: '600', fontSize: 13 }}>
                {parsing ? '...' : 'Add'}
              </Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      {/* Search */}
      <View style={styles.searchWrap}>
        <View
          style={[styles.searchBar, { backgroundColor: colors.elevated, borderColor: colors.borderSubtle }]}
        >
          <Search size={15} color={colors.textMuted} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search tasks"
            placeholderTextColor={colors.textMuted}
            style={[styles.nlInput, { color: colors.text }]}
          />
        </View>
      </View>

      {/* View Segmented Tabs */}
      <View style={styles.segment}>
        {VIEWS.map((v) => {
          const active = view === v;
          return (
            <Pressable
              key={v}
              onPress={() => {
                haptics.select();
                setView(v);
              }}
              style={[
                styles.segBtn,
                { backgroundColor: active ? colors.elevated : 'transparent', borderColor: active ? colors.border : 'transparent' },
              ]}
            >
              <Text
                style={{
                  color: active ? colors.text : colors.textMuted,
                  fontSize: 13,
                  fontWeight: '600',
                  textTransform: 'capitalize',
                }}
              >
                {v}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* Category chips */}
      <FlatList
        data={CATEGORIES}
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ maxHeight: 42 }}
        contentContainerStyle={{ paddingHorizontal: 20, gap: 6, alignItems: 'center' }}
        keyExtractor={(c) => c}
        renderItem={({ item }) => {
          const active = category === item;
          return (
            <Pressable
              onPress={() => setCategory(item)}
              style={[
                styles.chip,
                {
                  backgroundColor: active ? colors.accentSoft : colors.surface,
                  borderColor: active ? colors.accent : colors.borderSubtle,
                },
              ]}
            >
              <Text
                style={{
                  color: active ? colors.accent : colors.textSecondary,
                  fontSize: 12,
                  fontWeight: '600',
                  textTransform: 'capitalize',
                }}
              >
                {item}
              </Text>
            </Pressable>
          );
        }}
      />

      {/* Task List */}
      <FlatList
        data={filtered}
        keyExtractor={(t) => t.id}
        contentContainerStyle={{ padding: 20, gap: 10, paddingBottom: 40 }}
        ListEmptyComponent={
          <Text style={{ color: colors.textMuted, textAlign: 'center', marginTop: 40 }}>
            No {view} tasks yet.
          </Text>
        }
        renderItem={({ item }) => (
          <Swipeable
            renderLeftActions={() => (
              <View style={[styles.swipeLeft, { backgroundColor: colors.success }]}>
                <CheckCircle2 size={20} color="#FFFFFF" />
              </View>
            )}
            renderRightActions={() => (
              <View style={[styles.swipeRight, { backgroundColor: colors.danger }]}>
                <Trash2 size={20} color="#FFFFFF" />
              </View>
            )}
            onSwipeableOpen={(direction) => {
              if (direction === 'left') toggleComplete(item);
              if (direction === 'right') deleteTask(item);
            }}
          >
            <Pressable
              onPress={() => toggleComplete(item)}
              style={[
                styles.taskCard,
                { backgroundColor: colors.surface, borderColor: colors.borderSubtle },
              ]}
            >
              {item.status === 'completed' ? (
                <CheckCircle2 size={21} color={colors.success} />
              ) : (
                <Circle size={21} color={priorityColors[item.priority]} strokeWidth={1.8} />
              )}
              <View style={{ flex: 1, gap: 3 }}>
                <Text
                  style={[
                    styles.taskTitle,
                    {
                      color: item.status === 'completed' ? colors.textMuted : colors.text,
                      textDecorationLine: item.status === 'completed' ? 'line-through' : 'none',
                    },
                  ]}
                >
                  {item.title}
                </Text>
                <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                  {item.category}
                  {item.due_at ? ` · ${format(new Date(item.due_at), 'MMM d, p')}` : ''}
                  {item.recurrence_rule ? ` · ${item.recurrence_rule}` : ''}
                </Text>
                {item.ai_priority_reason ? (
                  <Text style={{ color: colors.accent, fontSize: 11.5 }}>
                    AI {item.ai_priority_score ?? ''} · {item.ai_priority_reason}
                  </Text>
                ) : null}
                {item.subtasks && item.subtasks.length > 0 ? (
                  <Text style={{ color: colors.textSecondary, fontSize: 11.5 }}>
                    {item.subtasks.filter((s) => s.completed).length}/{item.subtasks.length} subtasks
                  </Text>
                ) : null}
              </View>
              {Platform.OS === 'web' ? (
                <Pressable onPress={() => deleteTask(item)} hitSlop={8} accessibilityLabel="Delete task">
                  <Trash2 size={16} color={colors.textMuted} />
                </Pressable>
              ) : null}
            </Pressable>
          </Swipeable>
        )}
      />

      <BottomSheet visible={sheetOpen} onClose={() => setSheetOpen(false)} title="New task">
        <Input label="Title" value={title} onChangeText={setTitle} placeholder="What needs to be done?" />
        <Input
          label="Notes"
          value={description}
          onChangeText={setDescription}
          placeholder="Optional details"
          multiline
        />
        <Input
          label="Due date (ISO or YYYY-MM-DD HH:mm)"
          value={dueDateStr}
          onChangeText={setDueDateStr}
          placeholder="2026-12-26 17:00"
        />

        <Text style={[styles.sheetLabel, { color: colors.textSecondary }]}>Priority</Text>
        <View style={styles.chipRow}>
          {PRIORITIES.map((p) => (
            <Pressable
              key={p}
              onPress={() => setPriority(p)}
              style={[
                styles.chip,
                {
                  backgroundColor: priority === p ? colors.accentSoft : colors.elevated,
                  borderColor: priority === p ? priorityColors[p] : colors.border,
                },
              ]}
            >
              <Text style={{ color: colors.text, fontSize: 12, textTransform: 'capitalize' }}>{p}</Text>
            </Pressable>
          ))}
        </View>

        <Text style={[styles.sheetLabel, { color: colors.textSecondary }]}>Category</Text>
        <View style={styles.chipRow}>
          {CATEGORIES.filter((c) => c !== 'all').map((c) => (
            <Pressable
              key={c}
              onPress={() => setTaskCategory(c)}
              style={[
                styles.chip,
                {
                  backgroundColor: taskCategory === c ? colors.accentSoft : colors.elevated,
                  borderColor: taskCategory === c ? colors.accent : colors.border,
                },
              ]}
            >
              <Text style={{ color: colors.text, fontSize: 12, textTransform: 'capitalize' }}>{c}</Text>
            </Pressable>
          ))}
        </View>

        <Text style={[styles.sheetLabel, { color: colors.textSecondary }]}>Repeat</Text>
        <View style={styles.chipRow}>
          {RECURRENCES.map((r) => (
            <Pressable
              key={r.label}
              onPress={() => setRecurrence(r.value)}
              style={[
                styles.chip,
                {
                  backgroundColor: recurrence === r.value ? colors.accentSoft : colors.elevated,
                  borderColor: recurrence === r.value ? colors.accent : colors.border,
                },
              ]}
            >
              <Text style={{ color: colors.text, fontSize: 12 }}>{r.label}</Text>
            </Pressable>
          ))}
        </View>

        <Input
          label="Subtasks"
          value={subtaskDraft}
          onChangeText={setSubtaskDraft}
          placeholder="Add checklist item"
          rightSlot={
            <Pressable
              onPress={() => {
                if (subtaskDraft.trim()) {
                  setSubtasksList((p) => [...p, subtaskDraft.trim()]);
                  setSubtaskDraft('');
                }
              }}
            >
              <Text style={{ color: colors.accent, fontWeight: '600', fontSize: 13 }}>Add</Text>
            </Pressable>
          }
        />
        {subtasksList.map((st, idx) => (
          <Text key={`${st}_${idx}`} style={{ color: colors.textSecondary, fontSize: 13 }}>
            · {st}
          </Text>
        ))}

        <Button title="Save task" onPress={handleCreateTask} />
      </BottomSheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 10,
  },
  title: { fontSize: 28, fontWeight: '700', letterSpacing: -0.6 },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nlWrap: { paddingHorizontal: 20, marginBottom: 10 },
  nlBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    height: 44,
  },
  nlInput: { flex: 1, fontSize: 14 },
  searchWrap: { paddingHorizontal: 20, marginBottom: 10 },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    height: 38,
  },
  segment: {
    flexDirection: 'row',
    marginHorizontal: 20,
    marginBottom: 8,
    gap: 6,
  },
  segBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: 11,
    borderWidth: 1,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 99,
    borderWidth: 1,
  },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  sheetLabel: { fontSize: 13, fontWeight: '500' },
  taskCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
  },
  taskTitle: { fontSize: 15, fontWeight: '600' },
  swipeLeft: {
    justifyContent: 'center',
    alignItems: 'flex-start',
    paddingLeft: 18,
    borderRadius: 16,
    width: 72,
  },
  swipeRight: {
    justifyContent: 'center',
    alignItems: 'flex-end',
    paddingRight: 18,
    borderRadius: 16,
    width: 72,
  },
});
