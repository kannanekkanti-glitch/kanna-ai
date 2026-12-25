import React, { useEffect, useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import * as LocalAuthentication from 'expo-local-authentication';
import { ArrowLeft, Download, Shield, Trash2 } from 'lucide-react-native';
import { Screen } from '@/components/ui/Screen';
import { GlassCard } from '@/components/ui/GlassCard';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { useTheme } from '@/hooks/useTheme';
import { useAppStore } from '@/stores/useAppStore';
import { supabase } from '@/lib/supabase';
import { apiRequest } from '@/lib/api';
import { requestNotificationPermissions, scheduleDailyBriefing } from '@/lib/notifications';
import { haptics } from '@/lib/utils';

export default function SettingsScreen() {
  const colors = useTheme();
  const router = useRouter();
  const { session, profile, refreshProfile } = useAppStore();
  const userId = session?.user?.id;

  const [biometric, setBiometric] = useState(profile?.biometric_lock_enabled ?? false);
  const [aiMemory, setAiMemory] = useState(profile?.ai_memory_enabled ?? true);
  const [briefings, setBriefings] = useState(true);
  const [quietHours, setQuietHours] = useState(false);
  const [memories, setMemories] = useState<Array<{ id: string; content: string; category: string }>>([]);
  const [newMemory, setNewMemory] = useState('');
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    if (!userId) return;
    supabase
      .from('ai_memories')
      .select('id, content, category')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .then(({ data }) => {
        if (data) setMemories(data);
      });
  }, [userId]);

  const toggleBiometric = async (next: boolean) => {
    if (next) {
      const ok =
        (await LocalAuthentication.hasHardwareAsync()) &&
        (await LocalAuthentication.isEnrolledAsync());
      if (!ok) {
        Alert.alert('Biometrics unavailable', 'Set up Face ID or fingerprint on this device first.');
        return;
      }
    }
    setBiometric(next);
    if (userId) {
      await supabase.from('profiles').update({ biometric_lock_enabled: next }).eq('id', userId);
      await refreshProfile();
    }
  };

  const toggleMemory = async (next: boolean) => {
    setAiMemory(next);
    if (userId) {
      await supabase.from('profiles').update({ ai_memory_enabled: next }).eq('id', userId);
      await refreshProfile();
    }
  };

  const toggleBriefings = async (next: boolean) => {
    setBriefings(next);
    if (next) {
      const granted = await requestNotificationPermissions();
      if (granted) await scheduleDailyBriefing(8, 0);
    }
    if (userId) {
      await supabase
        .from('notification_preferences')
        .upsert({ user_id: userId, daily_briefing_enabled: next });
    }
  };

  const addMemory = async () => {
    if (!userId || !newMemory.trim()) return;
    const { data } = await supabase
      .from('ai_memories')
      .insert({ user_id: userId, content: newMemory.trim(), category: 'preference' })
      .select('id, content, category')
      .single();
    if (data) {
      setMemories((p) => [data, ...p]);
      setNewMemory('');
      haptics.success();
    }
  };

  const removeMemory = async (id: string) => {
    setMemories((p) => p.filter((m) => m.id !== id));
    await supabase.from('ai_memories').delete().eq('id', id);
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      const data = await apiRequest<Record<string, unknown>>('/api/account/export');
      await Share.share({ message: JSON.stringify(data, null, 2), title: 'KANNA Data Export' });
    } catch (err) {
      Alert.alert('Export failed', err instanceof Error ? err.message : 'Check backend setup.');
    } finally {
      setExporting(false);
    }
  };

  const handleDeleteAccount = () => {
    Alert.alert(
      'Delete account?',
      'This permanently deletes your KANNA profile, tasks, notes, events, and chats. This action cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete permanently',
          style: 'destructive',
          onPress: async () => {
            try {
              await apiRequest('/api/account', { method: 'DELETE' });
              await supabase.auth.signOut();
              router.replace('/(auth)/login');
            } catch (err) {
              Alert.alert('Delete failed', err instanceof Error ? err.message : 'Try again.');
            }
          },
        },
      ]
    );
  };

  return (
    <Screen>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={10}>
          <ArrowLeft size={22} color={colors.text} />
        </Pressable>
        <Text style={[styles.title, { color: colors.text }]}>Settings & Privacy</Text>
        <View style={{ width: 22 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <Text style={[styles.sec, { color: colors.textMuted }]}>SECURITY & PREFERENCES</Text>
        <GlassCard subtle padded={false}>
          <View style={[styles.row, { borderBottomWidth: 1, borderBottomColor: colors.borderSubtle }]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowTitle, { color: colors.text }]}>Biometric app lock</Text>
              <Text style={{ color: colors.textMuted, fontSize: 12 }}>Face ID or fingerprint on reopen</Text>
            </View>
            <Switch value={biometric} onValueChange={toggleBiometric} trackColor={{ false: colors.border, true: colors.accent }} />
          </View>
          <View style={[styles.row, { borderBottomWidth: 1, borderBottomColor: colors.borderSubtle }]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowTitle, { color: colors.text }]}>Daily AI briefing</Text>
              <Text style={{ color: colors.textMuted, fontSize: 12 }}>Local reminder at 8:00 AM</Text>
            </View>
            <Switch value={briefings} onValueChange={toggleBriefings} trackColor={{ false: colors.border, true: colors.accent }} />
          </View>
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowTitle, { color: colors.text }]}>Quiet hours (10 PM – 7 AM)</Text>
              <Text style={{ color: colors.textMuted, fontSize: 12 }}>Pause non-urgent reminders</Text>
            </View>
            <Switch value={quietHours} onValueChange={setQuietHours} trackColor={{ false: colors.border, true: colors.accent }} />
          </View>
        </GlassCard>

        <Text style={[styles.sec, { color: colors.textMuted }]}>AI MEMORY CONTROLS</Text>
        <GlassCard subtle style={{ gap: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowTitle, { color: colors.text }]}>Use personal memory</Text>
              <Text style={{ color: colors.textMuted, fontSize: 12 }}>Only store details you approve</Text>
            </View>
            <Switch value={aiMemory} onValueChange={toggleMemory} trackColor={{ false: colors.border, true: colors.accent }} />
          </View>
          <Input
            placeholder="e.g. Prefer morning deep work before 11 AM"
            value={newMemory}
            onChangeText={setNewMemory}
            rightSlot={
              <Pressable onPress={addMemory}>
                <Text style={{ color: colors.accent, fontWeight: '600', fontSize: 13 }}>Add</Text>
              </Pressable>
            }
          />
          {memories.map((m) => (
            <View key={m.id} style={styles.memRow}>
              <Text style={{ color: colors.textSecondary, fontSize: 13, flex: 1 }}>· {m.content}</Text>
              <Pressable onPress={() => removeMemory(m.id)} hitSlop={8}>
                <Trash2 size={14} color={colors.textMuted} />
              </Pressable>
            </View>
          ))}
        </GlassCard>

        <Text style={[styles.sec, { color: colors.textMuted }]}>PRIVACY & DATA</Text>
        <View style={{ gap: 10 }}>
          <Button
            title="Privacy policy"
            variant="secondary"
            icon={<Shield size={16} color={colors.text} />}
            onPress={() => setPrivacyOpen(true)}
          />
          <Button
            title="Export my data (JSON)"
            variant="secondary"
            loading={exporting}
            icon={<Download size={16} color={colors.text} />}
            onPress={handleExport}
          />
          <Button
            title="Delete account"
            variant="danger"
            icon={<Trash2 size={16} color={colors.danger} />}
            onPress={handleDeleteAccount}
          />
        </View>
      </ScrollView>

      <BottomSheet visible={privacyOpen} onClose={() => setPrivacyOpen(false)} title="Privacy Policy">
        <Text style={{ color: colors.textSecondary, fontSize: 14, lineHeight: 22 }}>
          1. Data Isolation: All user data is stored in Supabase PostgreSQL with Row-Level Security (RLS) so only your authenticated account can read or modify your records.{'\n\n'}
          2. API Keys: Private OpenAI and Supabase service keys live strictly on the backend server and are never bundled inside the mobile application.{'\n\n'}
          3. AI Memory: Optional and fully user-controlled. You can inspect, delete, or disable memory at any time.{'\n\n'}
          4. Permissions: Microphone, camera, calendar, and notification permissions are requested only when you use those features.{'\n\n'}
          5. Control: Export your complete dataset as JSON or permanently delete your account at any time from Settings.
        </Text>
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
  title: { fontSize: 19, fontWeight: '700', letterSpacing: -0.4 },
  scroll: { padding: 20, gap: 14, paddingBottom: 40 },
  sec: { fontSize: 11, fontWeight: '700', letterSpacing: 0.8, marginLeft: 4, marginTop: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  rowTitle: { fontSize: 14.5, fontWeight: '600' },
  memRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});
