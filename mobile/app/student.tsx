import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { differenceInDays } from 'date-fns';
import { ArrowLeft, Plus, Sparkles } from 'lucide-react-native';
import { Screen } from '@/components/ui/Screen';
import { GlassCard } from '@/components/ui/GlassCard';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { useTheme } from '@/hooks/useTheme';
import { useAppStore } from '@/stores/useAppStore';
import { supabase } from '@/lib/supabase';
import { apiRequest } from '@/lib/api';
import { haptics, uuid } from '@/lib/utils';
import { Flashcard, StudentItem } from '@/types/models';

const TABS = ['items', 'flashcards', 'quiz', 'timetable'] as const;

export default function StudentSpaceScreen() {
  const colors = useTheme();
  const router = useRouter();
  const { session, isOffline } = useAppStore();
  const userId = session?.user?.id;

  const [tab, setTab] = useState<(typeof TABS)[number]>('items');
  const [items, setItems] = useState<StudentItem[]>([]);
  const [sheetOpen, setSheetOpen] = useState(false);

  const [itemType, setItemType] = useState<StudentItem['item_type']>('assignment');
  const [subject, setSubject] = useState('');
  const [title, setTitle] = useState('');
  const [dueDate, setDueDate] = useState('');

  // AI Generators
  const [aiSubject, setAiSubject] = useState('');
  const [aiTopic, setAiTopic] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [cards, setCards] = useState<Flashcard[]>([]);
  const [cardIdx, setCardIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [quiz, setQuiz] = useState<
    Array<{ question: string; options: string[]; correctIndex: number; explanation: string }>
  >([]);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<number, number>>({});
  const [timetable, setTimetable] = useState<
    Array<{ day: string; timeBlock: string; focus: string; durationMinutes: number }>
  >([]);

  const loadItems = useCallback(async () => {
    if (!userId || isOffline) return;
    const { data } = await supabase
      .from('student_items')
      .select('*')
      .eq('user_id', userId)
      .is('deleted_at', null)
      .order('due_at', { ascending: true, nullsFirst: false });
    if (data) setItems(data as StudentItem[]);
  }, [isOffline, userId]);

  useEffect(() => {
    loadItems();
  }, [loadItems]);

  const addItem = async () => {
    if (!userId || !title.trim() || !subject.trim()) return;
    const row = {
      id: uuid(),
      user_id: userId,
      item_type: itemType,
      subject: subject.trim(),
      title: title.trim(),
      description: '',
      due_at: dueDate.trim() ? new Date(dueDate.trim()).toISOString() : null,
      progress: 0,
      status: 'pending' as const,
      updated_at: new Date().toISOString(),
    };
    setItems((p) => [...p, row]);
    if (!isOffline) await supabase.from('student_items').insert(row);
    setSheetOpen(false);
    setTitle('');
    setSubject('');
    setDueDate('');
    haptics.success();
  };

  const generate = async (mode: 'flashcards' | 'quiz' | 'timetable') => {
    if (!aiSubject.trim() || !aiTopic.trim()) {
      Alert.alert('Missing input', 'Enter a subject and topic.');
      return;
    }
    if (isOffline) {
      Alert.alert('Offline', 'AI study generation requires internet.');
      return;
    }
    setAiLoading(true);
    try {
      const res = await apiRequest<Record<string, unknown>>('/api/ai/student/generate', {
        method: 'POST',
        body: JSON.stringify({ mode, subject: aiSubject.trim(), topic: aiTopic.trim() }),
      });
      if (mode === 'flashcards' && Array.isArray(res.cards)) {
        setCards(res.cards as Flashcard[]);
        setCardIdx(0);
        setFlipped(false);
        if (userId) {
          await supabase.from('study_decks').insert({
            user_id: userId,
            subject: aiSubject.trim(),
            title: String(res.title || aiTopic.trim()),
            cards: res.cards,
          });
        }
      } else if (mode === 'quiz' && Array.isArray(res.questions)) {
        setQuiz(res.questions as typeof quiz);
        setSelectedAnswers({});
      } else if (mode === 'timetable' && Array.isArray(res.sessions)) {
        setTimetable(res.sessions as typeof timetable);
      }
      haptics.success();
    } catch (err) {
      Alert.alert('Generation failed', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setAiLoading(false);
    }
  };

  return (
    <Screen>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={10}>
          <ArrowLeft size={22} color={colors.text} />
        </Pressable>
        <Text style={[styles.title, { color: colors.text }]}>Student Space</Text>
        <Pressable onPress={() => setSheetOpen(true)} style={[styles.addBtn, { backgroundColor: colors.accent }]}>
          <Plus size={19} color="#FFFFFF" />
        </Pressable>
      </View>

      <View style={styles.tabs}>
        {TABS.map((t) => {
          const active = tab === t;
          return (
            <Pressable
              key={t}
              onPress={() => setTab(t)}
              style={[
                styles.tabBtn,
                {
                  backgroundColor: active ? colors.elevated : 'transparent',
                  borderColor: active ? colors.border : 'transparent',
                },
              ]}
            >
              <Text
                style={{
                  color: active ? colors.text : colors.textMuted,
                  fontSize: 12,
                  fontWeight: '600',
                  textTransform: 'capitalize',
                }}
              >
                {t}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {tab === 'items' ? (
          items.length === 0 ? (
            <Text style={{ color: colors.textMuted, textAlign: 'center', marginTop: 40 }}>
              Track assignments, exams, revisions, and projects. Tap + to add.
            </Text>
          ) : (
            items.map((item) => {
              const daysLeft = item.due_at
                ? differenceInDays(new Date(item.due_at), new Date())
                : null;
              return (
                <GlassCard key={item.id} subtle style={{ gap: 4 }}>
                  <View style={styles.rowBetween}>
                    <Text style={{ color: colors.accent, fontSize: 11, fontWeight: '700', textTransform: 'uppercase' }}>
                      {item.item_type} · {item.subject}
                    </Text>
                    {daysLeft !== null ? (
                      <Text
                        style={{
                          color: daysLeft <= 3 ? colors.danger : colors.textSecondary,
                          fontSize: 12,
                          fontWeight: '600',
                        }}
                      >
                        {daysLeft < 0 ? 'Past due' : daysLeft === 0 ? 'Today' : `${daysLeft}d left`}
                      </Text>
                    ) : null}
                  </View>
                  <Text style={{ color: colors.text, fontSize: 15.5, fontWeight: '600' }}>{item.title}</Text>
                </GlassCard>
              );
            })
          )
        ) : (
          <View style={{ gap: 14 }}>
            <Input label="Subject" value={aiSubject} onChangeText={setAiSubject} placeholder="Organic Chemistry, CS101..." />
            <Input
              label="Topic / Syllabus"
              value={aiTopic}
              onChangeText={setAiTopic}
              placeholder="Chapters or concepts to cover"
              multiline
            />
            <Button
              title={`Generate ${tab}`}
              loading={aiLoading}
              onPress={() => generate(tab)}
              icon={<Sparkles size={16} color="#FFFFFF" />}
            />

            {tab === 'flashcards' && cards.length > 0 ? (
              <Pressable onPress={() => setFlipped((f) => !f)}>
                <GlassCard style={styles.flashcard}>
                  <Text style={{ color: colors.accent, fontSize: 11, fontWeight: '700' }}>
                    {flipped ? 'ANSWER' : 'QUESTION'} · {cardIdx + 1}/{cards.length}
                  </Text>
                  <Text style={{ color: colors.text, fontSize: 18, fontWeight: '600', textAlign: 'center' }}>
                    {flipped ? cards[cardIdx].back : cards[cardIdx].front}
                  </Text>
                  <Text style={{ color: colors.textMuted, fontSize: 12 }}>Tap card to flip</Text>
                </GlassCard>
                <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
                  <Button
                    title="Prev"
                    variant="secondary"
                    style={{ flex: 1 }}
                    onPress={() => {
                      setFlipped(false);
                      setCardIdx((i) => Math.max(0, i - 1));
                    }}
                  />
                  <Button
                    title="Next"
                    variant="secondary"
                    style={{ flex: 1 }}
                    onPress={() => {
                      setFlipped(false);
                      setCardIdx((i) => Math.min(cards.length - 1, i + 1));
                    }}
                  />
                </View>
              </Pressable>
            ) : null}

            {tab === 'quiz' &&
              quiz.map((q, qi) => (
                <GlassCard key={`${q.question}_${qi}`} subtle style={{ gap: 8 }}>
                  <Text style={{ color: colors.text, fontSize: 14.5, fontWeight: '600' }}>
                    {qi + 1}. {q.question}
                  </Text>
                  {q.options.map((opt, oi) => {
                    const picked = selectedAnswers[qi] === oi;
                    const reveal = selectedAnswers[qi] !== undefined;
                    const isRight = oi === q.correctIndex;
                    return (
                      <Pressable
                        key={opt}
                        onPress={() => setSelectedAnswers((p) => ({ ...p, [qi]: oi }))}
                        style={[
                          styles.optRow,
                          {
                            borderColor:
                              reveal && isRight
                                ? colors.success
                                : picked && !isRight
                                  ? colors.danger
                                  : colors.border,
                            backgroundColor: colors.elevated,
                          },
                        ]}
                      >
                        <Text style={{ color: colors.text, fontSize: 13.5 }}>{opt}</Text>
                      </Pressable>
                    );
                  })}
                  {selectedAnswers[qi] !== undefined ? (
                    <Text style={{ color: colors.textSecondary, fontSize: 12.5 }}>{q.explanation}</Text>
                  ) : null}
                </GlassCard>
              ))}

            {tab === 'timetable' &&
              timetable.map((s, idx) => (
                <GlassCard key={`${s.day}_${idx}`} subtle style={{ gap: 2 }}>
                  <Text style={{ color: colors.accent, fontSize: 12, fontWeight: '700' }}>
                    {s.day} · {s.timeBlock} ({s.durationMinutes}m)
                  </Text>
                  <Text style={{ color: colors.text, fontSize: 14.5, fontWeight: '600' }}>{s.focus}</Text>
                </GlassCard>
              ))}
          </View>
        )}
      </ScrollView>

      <BottomSheet visible={sheetOpen} onClose={() => setSheetOpen(false)} title="Add academic item">
        <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
          {(['assignment', 'exam', 'project', 'revision'] as const).map((t) => (
            <Pressable
              key={t}
              onPress={() => setItemType(t)}
              style={[
                styles.typeChip,
                {
                  backgroundColor: itemType === t ? colors.accentSoft : colors.elevated,
                  borderColor: itemType === t ? colors.accent : colors.border,
                },
              ]}
            >
              <Text style={{ color: colors.text, fontSize: 12, textTransform: 'capitalize' }}>{t}</Text>
            </Pressable>
          ))}
        </View>
        <Input label="Subject" value={subject} onChangeText={setSubject} placeholder="Physics" />
        <Input label="Title" value={title} onChangeText={setTitle} placeholder="Midterm exam" />
        <Input label="Due date (YYYY-MM-DD)" value={dueDate} onChangeText={setDueDate} placeholder="2027-01-12" />
        <Button title="Save" onPress={addItem} />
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
  tabs: { flexDirection: 'row', paddingHorizontal: 16, gap: 6, marginBottom: 8 },
  tabBtn: { flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: 10, borderWidth: 1 },
  scroll: { padding: 20, gap: 12, paddingBottom: 36 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  flashcard: { minHeight: 190, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 24 },
  optRow: { padding: 11, borderRadius: 10, borderWidth: 1 },
  typeChip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 99, borderWidth: 1 },
});
