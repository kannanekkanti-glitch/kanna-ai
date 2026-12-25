import React, { useState } from 'react';
import { Alert, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import * as LocalAuthentication from 'expo-local-authentication';
import { Screen } from '@/components/ui/Screen';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { GlassCard } from '@/components/ui/GlassCard';
import { supabase } from '@/lib/supabase';
import { useAppStore } from '@/stores/useAppStore';
import { useTheme } from '@/hooks/useTheme';
import { Profile } from '@/types/models';

const FOCUS_MODES: Array<{ id: Profile['role_focus']; label: string; desc: string }> = [
  { id: 'student', label: 'Student', desc: 'Exams, study plans & assignments' },
  { id: 'professional', label: 'Professional', desc: 'Meetings, projects & deep work' },
  { id: 'creator', label: 'Creator', desc: 'Ideas, writing & flexible flow' },
  { id: 'balanced', label: 'Balanced', desc: 'Habits, wellness & daily clarity' },
];

export default function ProfileSetupScreen() {
  const colors = useTheme();
  const router = useRouter();
  const { session, refreshProfile } = useAppStore();
  const [name, setName] = useState(session?.user?.user_metadata?.full_name ?? '');
  const [focus, setFocus] = useState<Profile['role_focus']>('balanced');
  const [dailyGoal, setDailyGoal] = useState('120');
  const [biometric, setBiometric] = useState(false);
  const [loading, setLoading] = useState(false);

  const toggleBiometric = async (next: boolean) => {
    if (next && Platform.OS === 'web') {
      Alert.alert('Mobile only', 'Face ID and fingerprint lock are available on Android & iOS.');
      return;
    }
    if (next) {
      const hasHardware = await LocalAuthentication.hasHardwareAsync();
      const enrolled = await LocalAuthentication.isEnrolledAsync();
      if (!hasHardware || !enrolled) return;
    }
    setBiometric(next);
  };

  const handleSave = async () => {
    if (!session?.user) return;
    setLoading(true);
    try {
      const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
      await supabase.from('profiles').upsert({
        id: session.user.id,
        email: session.user.email ?? '',
        full_name: name.trim() || 'KANNA User',
        role_focus: focus,
        timezone,
        daily_focus_goal_minutes: Math.max(15, Math.min(720, Number(dailyGoal) || 120)),
        biometric_lock_enabled: biometric,
        onboarding_completed: true,
      });
      await refreshProfile();
      router.replace('/(tabs)');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Screen edges={['top', 'bottom']} keyboardAvoiding>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={{ gap: 6 }}>
          <Text style={[styles.title, { color: colors.text }]}>Personalize KANNA</Text>
          <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
            Helps tailor your daily briefing and recommendations.
          </Text>
        </View>

        <Input label="Display name" value={name} onChangeText={setName} placeholder="Your name" />

        <View style={{ gap: 10 }}>
          <Text style={[styles.label, { color: colors.textSecondary }]}>Primary focus</Text>
          <View style={styles.grid}>
            {FOCUS_MODES.map((mode) => {
              const active = focus === mode.id;
              return (
                <Pressable
                  key={mode.id}
                  onPress={() => setFocus(mode.id)}
                  style={[
                    styles.modeCard,
                    {
                      backgroundColor: active ? colors.accentSoft : colors.surface,
                      borderColor: active ? colors.accent : colors.border,
                    },
                  ]}
                >
                  <Text style={[styles.modeTitle, { color: colors.text }]}>{mode.label}</Text>
                  <Text style={[styles.modeDesc, { color: colors.textMuted }]}>{mode.desc}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <Input
          label="Daily focus goal (minutes)"
          value={dailyGoal}
          onChangeText={setDailyGoal}
          keyboardType="number-pad"
          placeholder="120"
        />

        <GlassCard style={styles.rowCard}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[styles.modeTitle, { color: colors.text }]}>Biometric app lock</Text>
            <Text style={[styles.modeDesc, { color: colors.textMuted }]}>
              Require Face ID or fingerprint when reopening
            </Text>
          </View>
          <Switch
            value={biometric}
            onValueChange={toggleBiometric}
            trackColor={{ false: colors.border, true: colors.accent }}
          />
        </GlassCard>

        <Button title="Finish setup" onPress={handleSave} loading={loading} />
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: 24, gap: 20, paddingBottom: 40 },
  title: { fontSize: 28, fontWeight: '700', letterSpacing: -0.6 },
  subtitle: { fontSize: 15, lineHeight: 21 },
  label: { fontSize: 13, fontWeight: '500', marginLeft: 2 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  modeCard: {
    width: '48%',
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    gap: 4,
  },
  modeTitle: { fontSize: 15, fontWeight: '600' },
  modeDesc: { fontSize: 12, lineHeight: 16 },
  rowCard: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
