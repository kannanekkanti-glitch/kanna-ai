import React, { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ArrowLeft, Brain, Sparkles } from 'lucide-react-native';
import { Screen } from '@/components/ui/Screen';
import { GlassCard } from '@/components/ui/GlassCard';
import { Button } from '@/components/ui/Button';
import { ProgressRing } from '@/components/ui/ProgressRing';
import { useTheme } from '@/hooks/useTheme';
import { useAppStore } from '@/stores/useAppStore';
import { generateIntelligenceBriefing } from '@/lib/api';
import { haptics } from '@/lib/utils';
import { IntelligencePayload } from '@/types/models';

const REPORT_TYPES = [
  { id: 'morning_briefing', label: 'Morning Briefing' },
  { id: 'action_plan', label: 'Action Plan' },
  { id: 'evening_summary', label: 'Evening Summary' },
  { id: 'weekly_review', label: 'Weekly Review' },
] as const;

export default function IntelligenceScreen() {
  const colors = useTheme();
  const router = useRouter();
  const isOffline = useAppStore((s) => s.isOffline);

  const [selected, setSelected] = useState<(typeof REPORT_TYPES)[number]['id']>('morning_briefing');
  const [loading, setLoading] = useState(false);
  const [report, setReport] = useState<IntelligencePayload | null>(null);

  const run = async () => {
    if (isOffline) {
      Alert.alert('Offline', 'KANNA Intelligence requires an internet connection.');
      return;
    }
    setLoading(true);
    try {
      const res = await generateIntelligenceBriefing(selected);
      setReport(res.payload);
      haptics.success();
    } catch (err) {
      Alert.alert('Analysis failed', err instanceof Error ? err.message : 'Check backend setup.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Screen>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={10}>
          <ArrowLeft size={22} color={colors.text} />
        </Pressable>
        <Text style={[styles.title, { color: colors.text }]}>KANNA Intelligence</Text>
        <View style={{ width: 22 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <Text style={{ color: colors.textSecondary, fontSize: 14, lineHeight: 20 }}>
          Analyzes your real tasks, schedule, habits, and focus sessions to generate grounded coaching and reschedule suggestions.
        </Text>

        <View style={styles.grid}>
          {REPORT_TYPES.map((rt) => {
            const active = selected === rt.id;
            return (
              <Pressable
                key={rt.id}
                onPress={() => setSelected(rt.id)}
                style={[
                  styles.typeCard,
                  {
                    backgroundColor: active ? colors.accentSoft : colors.surface,
                    borderColor: active ? colors.accent : colors.border,
                  },
                ]}
              >
                <Text style={{ color: colors.text, fontSize: 13.5, fontWeight: '600' }}>{rt.label}</Text>
              </Pressable>
            );
          })}
        </View>

        <Button
          title="Generate report"
          loading={loading}
          onPress={run}
          icon={<Sparkles size={16} color="#FFFFFF" />}
        />

        {report ? (
          <View style={{ gap: 12 }}>
            <GlassCard style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
              <ProgressRing
                size={84}
                progress={(report.productivityScore ?? 0) / 100}
                label={`${report.productivityScore ?? 0}`}
                sublabel="score"
                id="intelScore"
              />
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={{ color: colors.text, fontSize: 16, fontWeight: '700' }}>{report.headline}</Text>
                <Text style={{ color: colors.textSecondary, fontSize: 13.5, lineHeight: 19 }}>{report.summary}</Text>
              </View>
            </GlassCard>

            {report.topPriorities?.length > 0 ? (
              <GlassCard subtle style={{ gap: 6 }}>
                <Text style={[styles.sec, { color: colors.accent }]}>TOP PRIORITIES</Text>
                {report.topPriorities.map((p) => (
                  <Text key={p} style={{ color: colors.text, fontSize: 14 }}>· {p}</Text>
                ))}
              </GlassCard>
            ) : null}

            {report.recommendations?.length > 0 ? (
              <GlassCard subtle style={{ gap: 6 }}>
                <Text style={[styles.sec, { color: colors.accentBlue }]}>RECOMMENDATIONS</Text>
                {report.recommendations.map((r) => (
                  <Text key={r} style={{ color: colors.textSecondary, fontSize: 13.5, lineHeight: 19 }}>
                    · {r}
                  </Text>
                ))}
              </GlassCard>
            ) : null}

            {report.rescheduleSuggestions?.length > 0 ? (
              <GlassCard subtle style={{ gap: 8 }}>
                <Text style={[styles.sec, { color: colors.warning }]}>SMART RESCHEDULING</Text>
                {report.rescheduleSuggestions.map((s) => (
                  <View key={s.taskTitle} style={{ gap: 2 }}>
                    <Text style={{ color: colors.text, fontSize: 14, fontWeight: '600' }}>
                      {s.taskTitle} → {s.suggestedWindow}
                    </Text>
                    <Text style={{ color: colors.textMuted, fontSize: 12.5 }}>{s.reason}</Text>
                  </View>
                ))}
              </GlassCard>
            ) : null}
          </View>
        ) : (
          <GlassCard subtle style={{ alignItems: 'center', paddingVertical: 32, gap: 10 }}>
            <Brain size={30} color={colors.textMuted} />
            <Text style={{ color: colors.textMuted, fontSize: 13.5 }}>
              Select a report above to analyze your workspace.
            </Text>
          </GlassCard>
        )}
      </ScrollView>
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
  scroll: { padding: 20, gap: 14, paddingBottom: 36 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  typeCard: {
    width: '48.5%',
    paddingVertical: 14,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
  },
  sec: { fontSize: 11, fontWeight: '700', letterSpacing: 0.6 },
});
