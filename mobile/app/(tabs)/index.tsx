import React, { useCallback, useEffect, useState } from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { format, isToday } from 'date-fns';
import {
  ArrowRight,
  BookOpen,
  Brain,
  CheckCircle2,
  Circle,
  Clock,
  Flame,
  GraduationCap,
  NotebookPen,
  Sparkles,
  Timer,
} from 'lucide-react-native';
import { Screen } from '@/components/ui/Screen';
import { GlassCard } from '@/components/ui/GlassCard';
import { ProgressRing } from '@/components/ui/ProgressRing';
import { Skeleton } from '@/components/ui/Skeleton';
import { categoryColors } from '@/constants/theme';
import { useTheme } from '@/hooks/useTheme';
import { useAppStore } from '@/stores/useAppStore';
import { supabase } from '@/lib/supabase';
import { cacheEvents, cacheTasks, getCachedEvents, getCachedTasks } from '@/lib/sqlite';
import { generateIntelligenceBriefing } from '@/lib/api';
import { getGreeting, haptics } from '@/lib/utils';
import { CalendarEvent, Habit, IntelligencePayload, Task } from '@/types/models';

const QUICK_ACTIONS = [
  { label: 'Focus', icon: Timer, route: '/focus' as const },
  { label: 'Notes', icon: NotebookPen, route: '/notes' as const },
  { label: 'Student', icon: GraduationCap, route: '/student' as const },
  { label: 'Habits', icon: Flame, route: '/habits' as const },
  { label: 'Insights', icon: Brain, route: '/intelligence' as const },
];

export default function HomeScreen() {
  const colors = useTheme();
  const router = useRouter();
  const { session, profile, isOffline } = useAppStore();
  const userId = session?.user?.id;

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [habits, setHabits] = useState<Habit[]>([]);
  const [habitsDoneToday, setHabitsDoneToday] = useState(0);
  const [focusMinutesToday, setFocusMinutesToday] = useState(0);
  const [briefing, setBriefing] = useState<IntelligencePayload | null>(null);
  const [briefingLoading, setBriefingLoading] = useState(false);

  const loadDashboard = useCallback(async () => {
    if (!userId) {
      setLoading(false);
      return;
    }
    try {
      if (isOffline) {
        const [cachedT, cachedE] = await Promise.all([
          getCachedTasks(userId),
          getCachedEvents(userId),
        ]);
        setTasks(cachedT);
        setEvents(cachedE);
        return;
      }

      const todayStr = format(new Date(), 'yyyy-MM-dd');
      const [tasksRes, eventsRes, habitsRes, logsRes, focusRes, reportRes] = await Promise.all([
        supabase
          .from('tasks')
          .select('*')
          .eq('user_id', userId)
          .is('deleted_at', null)
          .order('due_at', { ascending: true, nullsFirst: false })
          .limit(30),
        supabase
          .from('calendar_events')
          .select('*')
          .eq('user_id', userId)
          .is('deleted_at', null)
          .gte('start_at', new Date(new Date().setHours(0, 0, 0, 0)).toISOString())
          .order('start_at', { ascending: true })
          .limit(10),
        supabase.from('habits').select('*').eq('user_id', userId).is('deleted_at', null),
        supabase
          .from('habit_logs')
          .select('habit_id, completed_count')
          .eq('user_id', userId)
          .eq('log_date', todayStr),
        supabase
          .from('focus_sessions')
          .select('duration_minutes')
          .eq('user_id', userId)
          .eq('completed', true)
          .gte('started_at', new Date(new Date().setHours(0, 0, 0, 0)).toISOString()),
        supabase
          .from('intelligence_reports')
          .select('payload')
          .eq('user_id', userId)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);

      const nextTasks = (tasksRes.data ?? []) as Task[];
      const nextEvents = (eventsRes.data ?? []) as CalendarEvent[];
      setTasks(nextTasks);
      setEvents(nextEvents);
      setHabits((habitsRes.data ?? []) as Habit[]);
      setHabitsDoneToday((logsRes.data ?? []).filter((l) => l.completed_count > 0).length);
      setFocusMinutesToday(
        (focusRes.data ?? []).reduce((sum, s) => sum + (s.duration_minutes || 0), 0)
      );
      if (reportRes.data?.payload) {
        setBriefing(reportRes.data.payload as IntelligencePayload);
      }

      await Promise.all([cacheTasks(nextTasks), cacheEvents(nextEvents)]).catch(() => {});
    } catch {
      const [cachedT, cachedE] = await Promise.all([
        getCachedTasks(userId),
        getCachedEvents(userId),
      ]);
      setTasks(cachedT);
      setEvents(cachedE);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [isOffline, userId]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const handleToggleTask = async (task: Task) => {
    haptics.success();
    const nextStatus = task.status === 'completed' ? 'pending' : 'completed';
    setTasks((prev) =>
      prev.map((t) =>
        t.id === task.id
          ? { ...t, status: nextStatus, completed_at: nextStatus === 'completed' ? new Date().toISOString() : null }
          : t
      )
    );
    await supabase
      .from('tasks')
      .update({
        status: nextStatus,
        completed_at: nextStatus === 'completed' ? new Date().toISOString() : null,
      })
      .eq('id', task.id);
  };

  const handleGenerateBriefing = async () => {
    if (isOffline) return;
    haptics.medium();
    setBriefingLoading(true);
    try {
      const res = await generateIntelligenceBriefing('morning_briefing');
      setBriefing(res.payload);
    } catch {
      router.push('/intelligence');
    } finally {
      setBriefingLoading(false);
    }
  };

  const completedTasks = tasks.filter((t) => t.status === 'completed').length;
  const openTasks = tasks.filter((t) => t.status !== 'completed');
  const todayEvents = events.filter((e) => isToday(new Date(e.start_at)));

  const taskRatio = tasks.length > 0 ? completedTasks / tasks.length : 0;
  const habitRatio = habits.length > 0 ? habitsDoneToday / habits.length : 0;
  const focusGoal = profile?.daily_focus_goal_minutes || 120;
  const focusRatio = Math.min(1, focusMinutesToday / focusGoal);
  const score = Math.round((taskRatio * 0.45 + habitRatio * 0.3 + focusRatio * 0.25) * 100);
  const firstName = profile?.full_name?.split(' ')[0] || 'there';

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            tintColor={colors.accent}
            onRefresh={() => {
              setRefreshing(true);
              loadDashboard();
            }}
          />
        }
      >
        {/* Header */}
        <View style={styles.header}>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={[styles.date, { color: colors.textMuted }]}>
              {format(new Date(), 'EEEE, MMM d')}
            </Text>
            <Text style={[styles.greeting, { color: colors.text }]}>
              {getGreeting()}, {firstName}
            </Text>
            <Text style={[styles.subGreeting, { color: colors.textSecondary }]}>
              I'm KANNA. Ready to make today productive?
            </Text>
          </View>
          <Pressable
            onPress={() => router.push('/(tabs)/profile')}
            style={[styles.avatar, { backgroundColor: colors.accentSoft, borderColor: colors.border }]}
          >
            <Text style={[styles.avatarText, { color: colors.accent }]}>
              {firstName.charAt(0).toUpperCase()}
            </Text>
          </Pressable>
        </View>

        {/* Productivity Score Card */}
        {loading ? (
          <Skeleton height={124} radius={20} />
        ) : (
          <GlassCard style={styles.scoreCard}>
            <ProgressRing
              size={88}
              strokeWidth={8}
              progress={score / 100}
              label={`${score}`}
              sublabel="score"
              id="homeScore"
            />
            <View style={{ flex: 1, gap: 10 }}>
              <View style={styles.statRow}>
                <Text style={[styles.statLabel, { color: colors.textSecondary }]}>Tasks done</Text>
                <Text style={[styles.statValue, { color: colors.text }]}>
                  {completedTasks}/{tasks.length}
                </Text>
              </View>
              <View style={styles.statRow}>
                <Text style={[styles.statLabel, { color: colors.textSecondary }]}>Habits today</Text>
                <Text style={[styles.statValue, { color: colors.text }]}>
                  {habitsDoneToday}/{habits.length}
                </Text>
              </View>
              <View style={styles.statRow}>
                <Text style={[styles.statLabel, { color: colors.textSecondary }]}>Focus time</Text>
                <Text style={[styles.statValue, { color: colors.text }]}>
                  {focusMinutesToday}m / {focusGoal}m
                </Text>
              </View>
            </View>
          </GlassCard>
        )}

        {/* Quick Actions */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.quickRow}
        >
          {QUICK_ACTIONS.map((item) => {
            const Icon = item.icon;
            return (
              <Pressable
                key={item.label}
                onPress={() => {
                  haptics.select();
                  router.push(item.route);
                }}
                style={[
                  styles.quickChip,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ]}
              >
                <Icon size={16} color={colors.accent} strokeWidth={1.9} />
                <Text style={[styles.quickLabel, { color: colors.text }]}>{item.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* AI Daily Briefing */}
        <GlassCard subtle style={{ gap: 10 }}>
          <View style={styles.sectionHeader}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Sparkles size={15} color={colors.accent} />
              <Text style={[styles.sectionTitle, { color: colors.text }]}>KANNA Briefing</Text>
            </View>
            <Pressable onPress={handleGenerateBriefing} hitSlop={8} disabled={isOffline || briefingLoading}>
              <Text style={{ color: isOffline ? colors.textMuted : colors.accent, fontSize: 12.5, fontWeight: '600' }}>
                {briefingLoading ? 'Thinking...' : isOffline ? 'Offline' : 'Refresh'}
              </Text>
            </Pressable>
          </View>
          {briefing ? (
            <>
              <Text style={[styles.briefHeadline, { color: colors.text }]}>{briefing.headline}</Text>
              <Text style={[styles.briefBody, { color: colors.textSecondary }]}>{briefing.summary}</Text>
              {briefing.motivationalMessage ? (
                <Text style={[styles.quote, { color: colors.textMuted }]}>
                  "{briefing.motivationalMessage}"
                </Text>
              ) : null}
            </>
          ) : (
            <Pressable onPress={() => router.push('/intelligence')} style={styles.briefCta}>
              <Text style={[styles.briefBody, { color: colors.textSecondary, flex: 1 }]}>
                Generate a personalized daily action plan from your real tasks, schedule, and habits.
              </Text>
              <ArrowRight size={16} color={colors.accent} />
            </Pressable>
          )}
        </GlassCard>

        {/* Upcoming Tasks */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Up next</Text>
            <Pressable onPress={() => router.push('/(tabs)/tasks')}>
              <Text style={{ color: colors.accent, fontSize: 13, fontWeight: '500' }}>See all</Text>
            </Pressable>
          </View>
          {loading ? (
            <View style={{ gap: 8 }}>
              <Skeleton height={54} radius={14} />
              <Skeleton height={54} radius={14} />
            </View>
          ) : openTasks.length === 0 ? (
            <GlassCard subtle>
              <Text style={{ color: colors.textMuted, fontSize: 14 }}>
                All clear. Add a task or ask KANNA to plan your day.
              </Text>
            </GlassCard>
          ) : (
            <View style={{ gap: 8 }}>
              {openTasks.slice(0, 4).map((task) => (
                <Pressable
                  key={task.id}
                  onPress={() => handleToggleTask(task)}
                  style={[
                    styles.taskRow,
                    { backgroundColor: colors.surface, borderColor: colors.borderSubtle },
                  ]}
                >
                  {task.status === 'completed' ? (
                    <CheckCircle2 size={20} color={colors.success} />
                  ) : (
                    <Circle size={20} color={colors.textMuted} strokeWidth={1.6} />
                  )}
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={[styles.rowTitle, { color: colors.text }]} numberOfLines={1}>
                      {task.title}
                    </Text>
                    <Text style={[styles.rowMeta, { color: colors.textMuted }]}>
                      {task.category}
                      {task.due_at ? ` · Due ${format(new Date(task.due_at), 'MMM d, p')}` : ''}
                    </Text>
                  </View>
                </Pressable>
              ))}
            </View>
          )}
        </View>

        {/* Today's Schedule */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Today's schedule</Text>
            <Pressable onPress={() => router.push('/(tabs)/calendar')}>
              <Text style={{ color: colors.accent, fontSize: 13, fontWeight: '500' }}>Calendar</Text>
            </Pressable>
          </View>
          {todayEvents.length === 0 ? (
            <GlassCard subtle style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Clock size={16} color={colors.textMuted} />
              <Text style={{ color: colors.textMuted, fontSize: 14 }}>No events scheduled today.</Text>
            </GlassCard>
          ) : (
            <View style={{ gap: 8 }}>
              {todayEvents.slice(0, 3).map((ev) => (
                <View
                  key={ev.id}
                  style={[
                    styles.taskRow,
                    { backgroundColor: colors.surface, borderColor: colors.borderSubtle },
                  ]}
                >
                  <View
                    style={[
                      styles.eventBar,
                      { backgroundColor: ev.color || categoryColors[ev.category] || colors.accent },
                    ]}
                  />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={[styles.rowTitle, { color: colors.text }]} numberOfLines={1}>
                      {ev.title}
                    </Text>
                    <Text style={[styles.rowMeta, { color: colors.textMuted }]}>
                      {format(new Date(ev.start_at), 'p')} – {format(new Date(ev.end_at), 'p')}
                    </Text>
                  </View>
                </View>
              ))}
            </View>
          )}
        </View>

        {/* Habits progress */}
        <GlassCard subtle style={{ gap: 10 }}>
          <View style={styles.sectionHeader}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <BookOpen size={15} color={colors.accentBlue} />
              <Text style={[styles.sectionTitle, { color: colors.text }]}>Daily habits</Text>
            </View>
            <Pressable onPress={() => router.push('/habits')}>
              <Text style={{ color: colors.accent, fontSize: 13, fontWeight: '500' }}>Track</Text>
            </Pressable>
          </View>
          <View style={[styles.progressTrack, { backgroundColor: colors.elevated }]}>
            <View
              style={[
                styles.progressFill,
                { width: `${Math.round(habitRatio * 100)}%`, backgroundColor: colors.accent },
              ]}
            />
          </View>
          <Text style={{ color: colors.textMuted, fontSize: 12.5 }}>
            {habits.length === 0
              ? 'Add habits to build daily momentum.'
              : `${habitsDoneToday} of ${habits.length} completed today`}
          </Text>
        </GlassCard>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 32, gap: 18 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  date: { fontSize: 12, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.8 },
  greeting: { fontSize: 26, fontWeight: '700', letterSpacing: -0.6 },
  subGreeting: { fontSize: 13.5 },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { fontSize: 17, fontWeight: '700' },
  scoreCard: { flexDirection: 'row', alignItems: 'center', gap: 20 },
  statRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  statLabel: { fontSize: 13 },
  statValue: { fontSize: 14, fontWeight: '600' },
  quickRow: { gap: 8, paddingVertical: 2 },
  quickChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
  },
  quickLabel: { fontSize: 13, fontWeight: '600' },
  section: { gap: 10 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitle: { fontSize: 15, fontWeight: '700', letterSpacing: -0.2 },
  briefHeadline: { fontSize: 16, fontWeight: '600', letterSpacing: -0.2 },
  briefBody: { fontSize: 13.5, lineHeight: 20 },
  quote: { fontSize: 12.5, fontStyle: 'italic' },
  briefCta: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  taskRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderRadius: 16,
    borderWidth: 1,
  },
  eventBar: { width: 3, height: 32, borderRadius: 2 },
  rowTitle: { fontSize: 14.5, fontWeight: '600' },
  rowMeta: { fontSize: 12 },
  progressTrack: { height: 7, borderRadius: 4, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 4 },
});
