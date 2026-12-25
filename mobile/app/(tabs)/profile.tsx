import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import {
  Brain,
  ChevronRight,
  Flame,
  GraduationCap,
  LogOut,
  Moon,
  NotebookPen,
  RefreshCw,
  Settings,
  Smartphone,
  Sun,
  Timer,
} from 'lucide-react-native';
import { Screen } from '@/components/ui/Screen';
import { GlassCard } from '@/components/ui/GlassCard';
import { useTheme } from '@/hooks/useTheme';
import { useAppStore } from '@/stores/useAppStore';
import { supabase } from '@/lib/supabase';
import { flushSyncQueue } from '@/lib/sync';
import { countPendingSync } from '@/lib/sqlite';
import { ThemeMode } from '@/constants/theme';
import { haptics } from '@/lib/utils';

const WORKSPACE_LINKS = [
  { label: 'AI Notes', sub: 'Rich notes, voice & auto-summary', icon: NotebookPen, route: '/notes' as const },
  { label: 'Focus Mode', sub: 'Pomodoro timer & session stats', icon: Timer, route: '/focus' as const },
  { label: 'Student Space', sub: 'Exams, assignments, flashcards', icon: GraduationCap, route: '/student' as const },
  { label: 'Habits & Goals', sub: 'Streaks, badges & milestones', icon: Flame, route: '/habits' as const },
  { label: 'KANNA Intelligence', sub: 'Briefings, weekly analysis & coaching', icon: Brain, route: '/intelligence' as const },
  { label: 'Settings & Privacy', sub: 'Security, notifications, data export', icon: Settings, route: '/settings' as const },
];

const THEMES: Array<{ mode: ThemeMode; label: string; icon: typeof Sun }> = [
  { mode: 'dark', label: 'Dark', icon: Moon },
  { mode: 'light', label: 'Light', icon: Sun },
  { mode: 'system', label: 'Auto', icon: Smartphone },
];

export default function ProfileScreen() {
  const colors = useTheme();
  const router = useRouter();
  const { session, profile, themeMode, setThemeMode, pendingSyncCount, setPendingSyncCount } =
    useAppStore();
  const [syncing, setSyncing] = useState(false);

  const handleTheme = async (mode: ThemeMode) => {
    haptics.select();
    setThemeMode(mode);
    if (session?.user?.id) {
      await supabase.from('profiles').update({ theme_preference: mode }).eq('id', session.user.id);
    }
  };

  const handleSyncNow = async () => {
    setSyncing(true);
    try {
      await flushSyncQueue();
      setPendingSyncCount(await countPendingSync());
      haptics.success();
    } finally {
      setSyncing(false);
    }
  };

  const handleSignOut = async () => {
    haptics.medium();
    await supabase.auth.signOut();
    router.replace('/(auth)/login');
  };

  const name = profile?.full_name || 'KANNA User';

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <Text style={[styles.heading, { color: colors.text }]}>Profile</Text>

        {/* Identity Card */}
        <GlassCard style={styles.identity}>
          <View style={[styles.avatar, { backgroundColor: colors.accentSoft }]}>
            <Text style={[styles.avatarText, { color: colors.accent }]}>
              {name.charAt(0).toUpperCase()}
            </Text>
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[styles.name, { color: colors.text }]}>{name}</Text>
            <Text style={{ color: colors.textSecondary, fontSize: 13 }}>
              {profile?.email || session?.user?.email || ''}
            </Text>
            <Text style={{ color: colors.accent, fontSize: 11.5, fontWeight: '600', textTransform: 'capitalize' }}>
              {profile?.role_focus || 'balanced'} mode
            </Text>
          </View>
        </GlassCard>

        {/* Theme Switcher */}
        <View style={styles.themeRow}>
          {THEMES.map((t) => {
            const active = themeMode === t.mode;
            const Icon = t.icon;
            return (
              <Pressable
                key={t.mode}
                onPress={() => handleTheme(t.mode)}
                style={[
                  styles.themeBtn,
                  {
                    backgroundColor: active ? colors.accentSoft : colors.surface,
                    borderColor: active ? colors.accent : colors.border,
                  },
                ]}
              >
                <Icon size={15} color={active ? colors.accent : colors.textSecondary} />
                <Text style={{ color: active ? colors.text : colors.textSecondary, fontSize: 13, fontWeight: '600' }}>
                  {t.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Workspace Sections */}
        <GlassCard padded={false}>
          {WORKSPACE_LINKS.map((item, idx) => {
            const Icon = item.icon;
            return (
              <Pressable
                key={item.label}
                onPress={() => {
                  haptics.select();
                  router.push(item.route);
                }}
                style={[
                  styles.menuRow,
                  idx < WORKSPACE_LINKS.length - 1 && {
                    borderBottomWidth: 1,
                    borderBottomColor: colors.borderSubtle,
                  },
                ]}
              >
                <View style={[styles.iconBox, { backgroundColor: colors.elevated }]}>
                  <Icon size={18} color={colors.accent} strokeWidth={1.9} />
                </View>
                <View style={{ flex: 1, gap: 1 }}>
                  <Text style={[styles.menuLabel, { color: colors.text }]}>{item.label}</Text>
                  <Text style={{ color: colors.textMuted, fontSize: 12 }}>{item.sub}</Text>
                </View>
                <ChevronRight size={17} color={colors.textMuted} />
              </Pressable>
            );
          })}
        </GlassCard>

        {/* Sync Status */}
        <Pressable
          onPress={handleSyncNow}
          style={[styles.syncRow, { backgroundColor: colors.surface, borderColor: colors.border }]}
        >
          <RefreshCw size={16} color={colors.accentBlue} />
          <Text style={{ color: colors.text, fontSize: 13.5, fontWeight: '500', flex: 1 }}>
            {syncing
              ? 'Synchronizing...'
              : pendingSyncCount > 0
                ? `${pendingSyncCount} offline changes pending`
                : 'All data synced'}
          </Text>
          <Text style={{ color: colors.accentBlue, fontSize: 12.5, fontWeight: '600' }}>Sync</Text>
        </Pressable>

        {/* Sign Out */}
        <Pressable
          onPress={handleSignOut}
          style={[styles.signOutBtn, { borderColor: colors.border }]}
        >
          <LogOut size={16} color={colors.danger} />
          <Text style={{ color: colors.danger, fontSize: 14.5, fontWeight: '600' }}>Sign out</Text>
        </Pressable>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 36, gap: 16 },
  heading: { fontSize: 28, fontWeight: '700', letterSpacing: -0.6 },
  identity: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  avatar: { width: 54, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 22, fontWeight: '700' },
  name: { fontSize: 17, fontWeight: '700' },
  themeRow: { flexDirection: 'row', gap: 8 },
  themeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    borderRadius: 14,
    borderWidth: 1,
  },
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  iconBox: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  menuLabel: { fontSize: 14.5, fontWeight: '600' },
  syncRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
  },
  signOutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
  },
});
