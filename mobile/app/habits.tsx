import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { format } from 'date-fns';
import { ArrowLeft, Award, Check, Flame, Plus, Target } from 'lucide-react-native';
import { Screen } from '@/components/ui/Screen';
import { GlassCard } from '@/components/ui/GlassCard';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { useTheme } from '@/hooks/useTheme';
import { useAppStore } from '@/stores/useAppStore';
import { supabase } from '@/lib/supabase';
import { haptics, uuid } from '@/lib/utils';
import { Goal, Habit } from '@/types/models';

export default function HabitsScreen() {
  const colors = useTheme();
  const router = useRouter();
  const { session, isOffline } = useAppStore();
  const userId = session?.user?.id;
  const todayStr = format(new Date(), 'yyyy-MM-dd');

  const [habits, setHabits] = useState<Habit[]>([]);
  const [doneIds, setDoneIds] = useState<string[]>([]);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [habitModal, setHabitModal] = useState(false);
  const [goalModal, setGoalModal] = useState(false);
  const [title, setTitle] = useState('');
  const [goalTitle, setGoalTitle] = useState('');
  const [goalTarget, setGoalTarget] = useState('100');

  const loadData = useCallback(async () => {
    if (!userId || isOffline) return;
    const [hRes, lRes, gRes] = await Promise.all([
      supabase.from('habits').select('*').eq('user_id', userId).is('deleted_at', null),
      supabase.from('habit_logs').select('habit_id, completed_count').eq('user_id', userId).eq('log_date', todayStr),
      supabase.from('goals').select('*').eq('user_id', userId).is('deleted_at', null),
    ]);
    setHabits((hRes.data ?? []) as Habit[]);
    setDoneIds((lRes.data ?? []).filter((l) => l.completed_count > 0).map((l) => l.habit_id));
    setGoals((gRes.data ?? []) as Goal[]);
  }, [isOffline, todayStr, userId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const toggleHabit = async (habit: Habit) => {
    if (!userId) return;
    haptics.success();
    const isDone = doneIds.includes(habit.id);
    setDoneIds((prev) => (isDone ? prev.filter((id) => id !== habit.id) : [...prev, habit.id]));
    const nextStreak = isDone ? Math.max(0, habit.current_streak - 1) : habit.current_streak + 1;
    setHabits((prev) =>
      prev.map((h) =>
        h.id === habit.id
          ? { ...h, current_streak: nextStreak, best_streak: Math.max(h.best_streak, nextStreak) }
          : h
      )
    );
    if (!isOffline) {
      await supabase.from('habit_logs').upsert(
        {
          habit_id: habit.id,
          user_id: userId,
          log_date: todayStr,
          completed_count: isDone ? 0 : 1,
        },
        { onConflict: 'habit_id,log_date' }
      );
      await supabase
        .from('habits')
        .update({ current_streak: nextStreak, best_streak: Math.max(habit.best_streak, nextStreak) })
        .eq('id', habit.id);
    }
  };

  const addHabit = async () => {
    if (!userId || !title.trim()) return;
    const row = {
      id: uuid(),
      user_id: userId,
      title: title.trim(),
      description: '',
      frequency: 'daily' as const,
      target_per_day: 1,
      unit: 'times',
      color: '#7C3AED',
      reminder_time: null,
      current_streak: 0,
      best_streak: 0,
      updated_at: new Date().toISOString(),
      deleted_at: null,
    };
    setHabits((p) => [...p, row]);
    if (!isOffline) await supabase.from('habits').insert(row);
    setHabitModal(false);
    setTitle('');
  };

  const addGoal = async () => {
    if (!userId || !goalTitle.trim()) return;
    const row: Goal = {
      id: uuid(),
      user_id: userId,
      title: goalTitle.trim(),
      description: '',
      category: 'personal',
      target_value: Math.max(1, Number(goalTarget) || 100),
      current_value: 0,
      unit: 'units',
      target_date: null,
      status: 'active',
      updated_at: new Date().toISOString(),
    };
    setGoals((p) => [...p, row]);
    if (!isOffline) await supabase.from('goals').insert(row);
    setGoalModal(false);
    setGoalTitle('');
  };

  const bumpGoal = async (goal: Goal) => {
    haptics.light();
    const step = Math.max(1, Math.round(goal.target_value * 0.1));
    const next = Math.min(goal.target_value, Number(goal.current_value) + step);
    setGoals((p) => p.map((g) => (g.id === goal.id ? { ...g, current_value: next } : g)));
    if (!isOffline) await supabase.from('goals').update({ current_value: next }).eq('id', goal.id);
  };

  const bestStreak = habits.reduce((m, h) => Math.max(m, h.best_streak), 0);

  return (
    <Screen>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={10}>
          <ArrowLeft size={22} color={colors.text} />
        </Pressable>
        <Text style={[styles.title, { color: colors.text }]}>Habits & Goals</Text>
        <Pressable onPress={() => setHabitModal(true)} style={[styles.addBtn, { backgroundColor: colors.accent }]}>
          <Plus size={19} color="#FFFFFF" />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {/* Badges Row */}
        <GlassCard subtle style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Award size={26} color={colors.warning} />
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.text, fontSize: 15, fontWeight: '700' }}>
              Best streak: {bestStreak} day{bestStreak === 1 ? '' : 's'}
            </Text>
            <Text style={{ color: colors.textMuted, fontSize: 12.5 }}>
              {bestStreak >= 7
                ? 'Badge unlocked: 7-Day Consistency'
                : 'Complete a habit 7 days in a row to unlock your first badge.'}
            </Text>
          </View>
        </GlassCard>

        {/* Daily Habits */}
        <Text style={[styles.secTitle, { color: colors.text }]}>Today's habits</Text>
        {habits.length === 0 ? (
          <Text style={{ color: colors.textMuted, fontSize: 14 }}>Tap + to create your first daily habit.</Text>
        ) : (
          habits.map((h) => {
            const done = doneIds.includes(h.id);
            return (
              <Pressable
                key={h.id}
                onPress={() => toggleHabit(h)}
                style={[
                  styles.habitRow,
                  { backgroundColor: colors.surface, borderColor: done ? colors.success : colors.borderSubtle },
                ]}
              >
                <View
                  style={[
                    styles.checkBox,
                    { backgroundColor: done ? colors.success : colors.elevated },
                  ]}
                >
                  {done ? <Check size={15} color="#FFFFFF" /> : null}
                </View>
                <Text style={{ color: colors.text, fontSize: 15, fontWeight: '600', flex: 1 }}>
                  {h.title}
                </Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Flame size={14} color={colors.warning} />
                  <Text style={{ color: colors.textSecondary, fontSize: 13, fontWeight: '600' }}>
                    {h.current_streak}
                  </Text>
                </View>
              </Pressable>
            );
          })
        )}

        {/* Personal Goals */}
        <View style={styles.secHeader}>
          <Text style={[styles.secTitle, { color: colors.text }]}>Personal goals</Text>
          <Pressable onPress={() => setGoalModal(true)}>
            <Text style={{ color: colors.accent, fontSize: 13, fontWeight: '600' }}>+ Goal</Text>
          </Pressable>
        </View>
        {goals.map((g) => {
          const pct = Math.min(100, Math.round((Number(g.current_value) / Number(g.target_value)) * 100));
          return (
            <Pressable key={g.id} onPress={() => bumpGoal(g)}>
              <GlassCard subtle style={{ gap: 8 }}>
                <View style={styles.secHeader}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Target size={15} color={colors.accent} />
                    <Text style={{ color: colors.text, fontSize: 15, fontWeight: '600' }}>{g.title}</Text>
                  </View>
                  <Text style={{ color: colors.textSecondary, fontSize: 13, fontWeight: '600' }}>{pct}%</Text>
                </View>
                <View style={[styles.barTrack, { backgroundColor: colors.elevated }]}>
                  <View style={[styles.barFill, { width: `${pct}%`, backgroundColor: colors.accent }]} />
                </View>
                <Text style={{ color: colors.textMuted, fontSize: 11.5 }}>
                  {g.current_value} / {g.target_value} · Tap to log +10%
                </Text>
              </GlassCard>
            </Pressable>
          );
        })}
      </ScrollView>

      <BottomSheet visible={habitModal} onClose={() => setHabitModal(false)} title="New habit">
        <Input label="Habit name" value={title} onChangeText={setTitle} placeholder="Read 20 pages, drink water..." />
        <Button title="Create habit" onPress={addHabit} />
      </BottomSheet>

      <BottomSheet visible={goalModal} onClose={() => setGoalModal(false)} title="New goal">
        <Input label="Goal title" value={goalTitle} onChangeText={setGoalTitle} placeholder="Complete 10 chapters" />
        <Input label="Target value" value={goalTarget} onChangeText={setGoalTarget} keyboardType="number-pad" />
        <Button title="Create goal" onPress={addGoal} />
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
    paddingVertical: 12,
  },
  title: { fontSize: 20, fontWeight: '700', letterSpacing: -0.4 },
  addBtn: { width: 36, height: 36, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  scroll: { padding: 20, gap: 12, paddingBottom: 36 },
  secHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 },
  secTitle: { fontSize: 15, fontWeight: '700' },
  habitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
  },
  checkBox: { width: 26, height: 26, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  barTrack: { height: 7, borderRadius: 4, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 4 },
});
