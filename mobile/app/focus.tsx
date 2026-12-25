import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { format } from 'date-fns';
import { ArrowLeft, Pause, Play, RotateCcw, Volume2 } from 'lucide-react-native';
import { Screen } from '@/components/ui/Screen';
import { GlassCard } from '@/components/ui/GlassCard';
import { ProgressRing } from '@/components/ui/ProgressRing';
import { useTheme } from '@/hooks/useTheme';
import { useAppStore } from '@/stores/useAppStore';
import { supabase } from '@/lib/supabase';
import { cacheFocusSession, enqueueSync, getCachedFocusSessions } from '@/lib/sqlite';
import { notifyFocusComplete } from '@/lib/notifications';
import { haptics, uuid } from '@/lib/utils';
import { FocusSession } from '@/types/models';

const PRESETS = [
  { id: 'pomodoro', label: 'Focus', minutes: 25 },
  { id: 'deep', label: 'Deep 50', minutes: 50 },
  { id: 'short_break', label: 'Short', minutes: 5 },
  { id: 'long_break', label: 'Long', minutes: 15 },
] as const;

const AMBIENT_MODES = ['Silence', 'Rain (bundled)', 'Brown Noise', 'Soft Cafe'];

export default function FocusScreen() {
  const colors = useTheme();
  const router = useRouter();
  const { session, isOffline } = useAppStore();
  const userId = session?.user?.id;

  const [preset, setPreset] = useState<(typeof PRESETS)[number]>(PRESETS[0]);
  const [secondsLeft, setSecondsLeft] = useState(preset.minutes * 60);
  const [running, setRunning] = useState(false);
  const [ambient, setAmbient] = useState('Silence');
  const [history, setHistory] = useState<FocusSession[]>([]);
  const startedAtRef = useRef<Date | null>(null);

  const loadHistory = useCallback(async () => {
    if (!userId) return;
    if (isOffline) {
      setHistory(await getCachedFocusSessions(userId));
      return;
    }
    const { data } = await supabase
      .from('focus_sessions')
      .select('*')
      .eq('user_id', userId)
      .order('started_at', { ascending: false })
      .limit(20);
    if (data) setHistory(data as FocusSession[]);
  }, [isOffline, userId]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const recordSession = useCallback(async () => {
    if (!userId) return;
    const ended = new Date();
    const started = startedAtRef.current ?? new Date(ended.getTime() - preset.minutes * 60 * 1000);
    const entry: FocusSession = {
      id: uuid(),
      user_id: userId,
      task_id: null,
      label: preset.label,
      mode: preset.id === 'deep' ? 'custom' : preset.id,
      duration_minutes: preset.minutes,
      completed: true,
      started_at: started.toISOString(),
      ended_at: ended.toISOString(),
    };
    setHistory((p) => [entry, ...p]);
    await cacheFocusSession(entry).catch(() => {});
    if (isOffline) {
      await enqueueSync('focus_sessions', entry.id, 'upsert', entry as unknown as Record<string, unknown>);
    } else {
      await supabase.from('focus_sessions').insert(entry);
    }
    notifyFocusComplete(preset.label).catch(() => {});
    haptics.success();
  }, [isOffline, preset, userId]);

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setRunning(false);
          recordSession();
          return preset.minutes * 60;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [preset.minutes, recordSession, running]);

  const selectPreset = (p: (typeof PRESETS)[number]) => {
    haptics.select();
    setRunning(false);
    setPreset(p);
    setSecondsLeft(p.minutes * 60);
    startedAtRef.current = null;
  };

  const toggleRun = () => {
    haptics.medium();
    if (!running && !startedAtRef.current) startedAtRef.current = new Date();
    setRunning((r) => !r);
  };

  const reset = () => {
    haptics.light();
    setRunning(false);
    setSecondsLeft(preset.minutes * 60);
    startedAtRef.current = null;
  };

  const totalSec = preset.minutes * 60;
  const progress = 1 - secondsLeft / totalSec;
  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const ss = String(secondsLeft % 60).padStart(2, '0');

  const todayMin = history
    .filter((h) => h.started_at.slice(0, 10) === format(new Date(), 'yyyy-MM-dd'))
    .reduce((acc, s) => acc + s.duration_minutes, 0);
  const weekMin = history.reduce((acc, s) => acc + s.duration_minutes, 0);

  return (
    <Screen edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <Pressable onPress={() => router.back()} hitSlop={10}>
            <ArrowLeft size={22} color={colors.text} />
          </Pressable>
          <Text style={[styles.title, { color: colors.text }]}>Focus Mode</Text>
          <View style={{ width: 22 }} />
        </View>

        {/* Presets */}
        <View style={styles.presets}>
          {PRESETS.map((p) => {
            const active = preset.id === p.id;
            return (
              <Pressable
                key={p.id}
                onPress={() => selectPreset(p)}
                style={[
                  styles.presetBtn,
                  {
                    backgroundColor: active ? colors.accentSoft : colors.surface,
                    borderColor: active ? colors.accent : colors.borderSubtle,
                  },
                ]}
              >
                <Text style={{ color: active ? colors.accent : colors.textSecondary, fontSize: 12.5, fontWeight: '600' }}>
                  {p.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Timer Ring */}
        <View style={styles.timerWrap}>
          <ProgressRing
            size={240}
            strokeWidth={10}
            progress={progress}
            id="focusRing"
          />
          <View style={styles.timerOverlay}>
            <Text style={[styles.clock, { color: colors.text }]}>
              {mm}:{ss}
            </Text>
            <Text style={{ color: colors.textMuted, fontSize: 13 }}>
              {running ? 'Stay present' : 'Ready when you are'}
            </Text>
          </View>
        </View>

        {/* Controls */}
        <View style={styles.controls}>
          <Pressable
            onPress={reset}
            style={[styles.secondaryCtrl, { backgroundColor: colors.elevated, borderColor: colors.border }]}
          >
            <RotateCcw size={20} color={colors.textSecondary} />
          </Pressable>
          <Pressable
            onPress={toggleRun}
            style={[styles.primaryCtrl, { backgroundColor: colors.accent }]}
          >
            {running ? <Pause size={26} color="#FFFFFF" /> : <Play size={26} color="#FFFFFF" style={{ marginLeft: 3 }} />}
          </Pressable>
          <View style={{ width: 52 }} />
        </View>

        {/* Ambient selector (honest platform note) */}
        <GlassCard subtle style={{ gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Volume2 size={15} color={colors.accent} />
            <Text style={{ color: colors.text, fontSize: 14, fontWeight: '600' }}>Ambient sound</Text>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {AMBIENT_MODES.map((m) => (
              <Pressable
                key={m}
                onPress={() => setAmbient(m)}
                style={[
                  styles.presetBtn,
                  {
                    backgroundColor: ambient === m ? colors.accentSoft : colors.elevated,
                    borderColor: ambient === m ? colors.accent : colors.border,
                  },
                ]}
              >
                <Text style={{ color: colors.text, fontSize: 12 }}>{m}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={{ color: colors.textMuted, fontSize: 11.5, lineHeight: 16 }}>
            Add licensed audio loops to assets/audio/ to enable playback. Focus Mode works fully offline and does not restrict other apps without OS Screen Time / Focus APIs.
          </Text>
        </GlassCard>

        {/* Stats */}
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <GlassCard subtle style={{ flex: 1, gap: 2 }}>
            <Text style={{ color: colors.textMuted, fontSize: 12 }}>Today</Text>
            <Text style={{ color: colors.text, fontSize: 22, fontWeight: '700' }}>{todayMin}m</Text>
          </GlassCard>
          <GlassCard subtle style={{ flex: 1, gap: 2 }}>
            <Text style={{ color: colors.textMuted, fontSize: 12 }}>Recent total</Text>
            <Text style={{ color: colors.text, fontSize: 22, fontWeight: '700' }}>{weekMin}m</Text>
          </GlassCard>
        </View>

        {/* Recent History */}
        {history.length > 0 ? (
          <View style={{ gap: 8 }}>
            <Text style={{ color: colors.text, fontSize: 15, fontWeight: '700' }}>Recent sessions</Text>
            {history.slice(0, 6).map((h) => (
              <View
                key={h.id}
                style={[styles.histRow, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}
              >
                <Text style={{ color: colors.text, fontSize: 14, fontWeight: '600' }}>{h.label}</Text>
                <Text style={{ color: colors.textMuted, fontSize: 12.5 }}>
                  {h.duration_minutes}m · {format(new Date(h.started_at), 'MMM d, p')}
                </Text>
              </View>
            ))}
          </View>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingHorizontal: 20, paddingBottom: 40, gap: 20 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 12,
  },
  title: { fontSize: 18, fontWeight: '700' },
  presets: { flexDirection: 'row', gap: 8, justifyContent: 'center' },
  presetBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 99,
    borderWidth: 1,
  },
  timerWrap: { alignItems: 'center', justifyContent: 'center', marginVertical: 12 },
  timerOverlay: { position: 'absolute', alignItems: 'center', gap: 4 },
  clock: { fontSize: 52, fontWeight: '300', letterSpacing: -2, fontVariant: ['tabular-nums'] },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 24 },
  secondaryCtrl: {
    width: 52,
    height: 52,
    borderRadius: 26,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryCtrl: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  histRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    padding: 13,
    borderRadius: 14,
    borderWidth: 1,
  },
});
