import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  FlatList,
  Pressable,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import * as Speech from 'expo-speech';
import {
  Brain,
  Check,
  Copy,
  FileText,
  History,
  Image as ImageIcon,
  Mic,
  Plus,
  RotateCcw,
  Send,
  Share2,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react-native';
import { Screen } from '@/components/ui/Screen';
import { GlassCard } from '@/components/ui/GlassCard';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { useTheme } from '@/hooks/useTheme';
import { useAppStore } from '@/stores/useAppStore';
import { supabase } from '@/lib/supabase';
import { apiRequest, streamKannaChat, summarizePdf } from '@/lib/api';
import { haptics, uuid } from '@/lib/utils';
import { ChatMessage, ChatSession, ProposedAction } from '@/types/models';

const SUGGESTIONS = [
  'Plan my day.',
  'Remind me to submit my assignment tomorrow.',
  'Create a study timetable for my exams.',
  'Help me complete my project.',
];

export default function AssistantScreen() {
  const colors = useTheme();
  const { session, profile, isOffline } = useAppStore();
  const userId = session?.user?.id;
  const listRef = useRef<FlatList>(null);
  const abortRef = useRef<(() => void) | null>(null);

  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [useMemory, setUseMemory] = useState(profile?.ai_memory_enabled ?? true);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [sessionsOpen, setSessionsOpen] = useState(false);
  const [attachmentLabel, setAttachmentLabel] = useState<string | null>(null);
  const [attachmentText, setAttachmentText] = useState<string | undefined>();
  const [imageBase64, setImageBase64] = useState<string | undefined>();

  const loadSessions = useCallback(async () => {
    if (!userId || isOffline) return;
    const { data } = await supabase
      .from('chat_sessions')
      .select('*')
      .eq('user_id', userId)
      .order('updated_at', { ascending: false })
      .limit(20);
    if (data && data.length > 0) {
      setSessions(data as ChatSession[]);
      if (!activeSessionId) {
        setActiveSessionId(data[0].id);
      }
    }
  }, [activeSessionId, isOffline, userId]);

  const loadMessages = useCallback(
    async (sid: string) => {
      if (!userId || isOffline) return;
      const { data } = await supabase
        .from('chat_messages')
        .select('*')
        .eq('session_id', sid)
        .eq('user_id', userId)
        .order('created_at', { ascending: true });
      if (data) setMessages(data as ChatMessage[]);
    },
    [isOffline, userId]
  );

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  useEffect(() => {
    if (activeSessionId) loadMessages(activeSessionId);
  }, [activeSessionId, loadMessages]);

  const ensureSession = async (firstPrompt: string): Promise<string | undefined> => {
    if (activeSessionId) return activeSessionId;
    if (!userId || isOffline) return undefined;
    const newSession = {
      id: uuid(),
      user_id: userId,
      title: firstPrompt.slice(0, 42),
    };
    const { data } = await supabase.from('chat_sessions').insert(newSession).select('*').single();
    if (data) {
      setSessions((p) => [data as ChatSession, ...p]);
      setActiveSessionId(data.id);
      return data.id;
    }
    return undefined;
  };

  const handleNewChat = () => {
    abortRef.current?.();
    setStreaming(false);
    setActiveSessionId(null);
    setMessages([]);
    setSessionsOpen(false);
  };

  const sendMessage = async (overrideText?: string) => {
    const text = (overrideText ?? input).trim();
    if (!text || streaming) return;
    if (isOffline) {
      Alert.alert('KANNA AI Offline', 'AI chat requires an internet connection.');
      return;
    }

    haptics.light();
    setInput('');
    const sid = await ensureSession(text);
    const userMsg: ChatMessage = {
      id: uuid(),
      session_id: sid ?? 'local',
      user_id: userId ?? '',
      role: 'user',
      content: text,
      attachments: attachmentLabel ? [{ name: attachmentLabel, type: imageBase64 ? 'image' : 'pdf' }] : [],
      proposed_actions: [],
      actions_status: 'none',
      created_at: new Date().toISOString(),
    };

    const assistantId = uuid();
    const assistantMsg: ChatMessage = {
      id: assistantId,
      session_id: sid ?? 'local',
      user_id: userId ?? '',
      role: 'assistant',
      content: '',
      attachments: [],
      proposed_actions: [],
      actions_status: 'none',
      created_at: new Date().toISOString(),
    };

    const history = messages
      .filter((m) => m.role === 'user' || m.role === 'assistant')
      .slice(-16)
      .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content }));

    setMessages((prev) => [...prev, userMsg, assistantMsg]);
    setStreaming(true);

    if (sid && userId) {
      await supabase.from('chat_messages').insert({
        id: userMsg.id,
        session_id: sid,
        user_id: userId,
        role: 'user',
        content: userMsg.content,
        attachments: userMsg.attachments,
      });
    }

    const currentAttachText = attachmentText;
    const currentImage = imageBase64;
    setAttachmentLabel(null);
    setAttachmentText(undefined);
    setImageBase64(undefined);

    try {
      const abort = await streamKannaChat(
        {
          sessionId: sid,
          message: text,
          history,
          attachmentContext: currentAttachText,
          imageBase64: currentImage,
          useMemory,
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
        },
        {
          onDelta: (delta) => {
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, content: m.content + delta } : m))
            );
          },
          onActions: (actions) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, proposed_actions: actions, actions_status: 'pending' }
                  : m
              )
            );
          },
          onDone: () => setStreaming(false),
          onError: (err) => {
            setStreaming(false);
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, content: m.content || `Error: ${err}` }
                  : m
              )
            );
          },
        }
      );
      abortRef.current = abort;
    } catch (err) {
      setStreaming(false);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                content: err instanceof Error ? err.message : 'Could not reach KANNA AI backend.',
              }
            : m
        )
      );
    }
  };

  const handleConfirmActions = async (msg: ChatMessage) => {
    try {
      await apiRequest('/api/ai/actions/confirm', {
        method: 'POST',
        body: JSON.stringify({ messageId: msg.id, actions: msg.proposed_actions }),
      });
      haptics.success();
      setMessages((prev) =>
        prev.map((m) => (m.id === msg.id ? { ...m, actions_status: 'confirmed' } : m))
      );
    } catch (err) {
      Alert.alert('Action failed', err instanceof Error ? err.message : 'Try again.');
    }
  };

  const handleDismissActions = (msg: ChatMessage) => {
    setMessages((prev) =>
      prev.map((m) => (m.id === msg.id ? { ...m, actions_status: 'dismissed' } : m))
    );
  };

  const handlePickPdf = async () => {
    const res = await DocumentPicker.getDocumentAsync({ type: 'application/pdf' });
    if (res.canceled || !res.assets?.[0]) return;
    const asset = res.assets[0];
    if (isOffline) {
      Alert.alert('Offline', 'PDF summarization requires internet.');
      return;
    }
    try {
      setAttachmentLabel(`Summarizing ${asset.name}...`);
      const summary = await summarizePdf(asset.uri, asset.name);
      setAttachmentLabel(`PDF ready: ${asset.name} (${summary.pages}p)`);
      setAttachmentText(summary.excerpt);
      setInput(`Summarize this PDF and list key action items: ${summary.title}`);
    } catch (err) {
      setAttachmentLabel(null);
      Alert.alert('PDF error', err instanceof Error ? err.message : 'Failed to parse PDF.');
    }
  };

  const handlePickImage = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      base64: true,
      quality: 0.6,
    });
    if (res.canceled || !res.assets?.[0]?.base64) return;
    setImageBase64(res.assets[0].base64);
    setAttachmentLabel('Image attached');
  };

  const handleVoiceInput = () => {
    try {
      // Dynamic require so Expo Go users don't crash if dev client module isn't linked
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const speechRec = require('expo-speech-recognition');
      if (!speechRec?.ExpoSpeechRecognitionModule) {
        throw new Error('Unavailable');
      }
      speechRec.ExpoSpeechRecognitionModule.requestPermissionsAsync().then((perm: { granted: boolean }) => {
        if (!perm.granted) {
          Alert.alert('Microphone permission', 'Enable microphone access in Settings.');
          return;
        }
        speechRec.ExpoSpeechRecognitionModule.start({ lang: 'en-US', interimResults: false });
      });
    } catch {
      Alert.alert(
        'Native Voice Input',
        'Voice recognition requires an EAS native development build (expo-speech-recognition). You can use your keyboard dictation mic in the meantime.'
      );
    }
  };

  const toggleSpeak = (msg: ChatMessage) => {
    if (speakingId === msg.id) {
      Speech.stop();
      setSpeakingId(null);
    } else {
      Speech.stop();
      setSpeakingId(msg.id);
      Speech.speak(msg.content, {
        onDone: () => setSpeakingId(null),
        onStopped: () => setSpeakingId(null),
      });
    }
  };

  const handleRegenerate = () => {
    const lastUser = [...messages].reverse().find((m) => m.role === 'user');
    if (lastUser) sendMessage(lastUser.content);
  };

  return (
    <Screen keyboardAvoiding>
      {/* Top Bar */}
      <View style={[styles.topBar, { borderBottomColor: colors.borderSubtle }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Sparkles size={18} color={colors.accent} />
          <Text style={[styles.topTitle, { color: colors.text }]}>KANNA AI</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Pressable
            onPress={() => {
              haptics.select();
              setUseMemory((v) => !v);
            }}
            style={[
              styles.memoryPill,
              {
                backgroundColor: useMemory ? colors.accentSoft : colors.elevated,
                borderColor: useMemory ? colors.accent : colors.border,
              },
            ]}
          >
            <Brain size={13} color={useMemory ? colors.accent : colors.textMuted} />
            <Text style={{ fontSize: 11.5, fontWeight: '600', color: useMemory ? colors.accent : colors.textMuted }}>
              Memory {useMemory ? 'On' : 'Off'}
            </Text>
          </Pressable>
          <Pressable onPress={() => setSessionsOpen(true)} hitSlop={8}>
            <History size={20} color={colors.textSecondary} />
          </Pressable>
          <Pressable onPress={handleNewChat} hitSlop={8}>
            <Plus size={21} color={colors.textSecondary} />
          </Pressable>
        </View>
      </View>

      {/* Messages */}
      <FlatList
        ref={listRef}
        data={messages}
        keyExtractor={(m) => m.id}
        contentContainerStyle={{ padding: 18, gap: 14, flexGrow: 1 }}
        onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })}
        ListEmptyComponent={
          <View style={styles.empty}>
            <View style={[styles.emptyOrb, { backgroundColor: colors.accentSoft }]}>
              <Sparkles size={26} color={colors.accent} />
            </View>
            <Text style={[styles.emptyTitle, { color: colors.text }]}>
              How can I help today?
            </Text>
            <Text style={[styles.emptySub, { color: colors.textSecondary }]}>
              I'll always ask before creating tasks, reminders, or calendar events.
            </Text>
            <View style={styles.suggestions}>
              {SUGGESTIONS.map((s) => (
                <Pressable
                  key={s}
                  onPress={() => sendMessage(s)}
                  style={[
                    styles.suggestionChip,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <Text style={{ color: colors.text, fontSize: 13.5 }}>{s}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        }
        renderItem={({ item }) => {
          const isUser = item.role === 'user';
          return (
            <View style={{ alignItems: isUser ? 'flex-end' : 'flex-start', gap: 6 }}>
              <View
                style={[
                  styles.bubble,
                  isUser
                    ? { backgroundColor: colors.accent, borderBottomRightRadius: 6 }
                    : {
                        backgroundColor: colors.surface,
                        borderColor: colors.borderSubtle,
                        borderWidth: 1,
                        borderBottomLeftRadius: 6,
                      },
                ]}
              >
                <Text
                  selectable
                  style={{
                    color: isUser ? '#FFFFFF' : colors.text,
                    fontSize: 15,
                    lineHeight: 22,
                  }}
                >
                  {item.content || (streaming ? 'Thinking...' : '')}
                </Text>
              </View>

              {/* Proposed Action Confirmation Cards */}
              {!isUser && item.proposed_actions.length > 0 ? (
                <GlassCard style={{ width: '92%', gap: 10 }}>
                  <Text style={{ color: colors.text, fontSize: 13, fontWeight: '700' }}>
                    {item.actions_status === 'confirmed'
                      ? 'Saved to your workspace'
                      : item.actions_status === 'dismissed'
                        ? 'Dismissed'
                        : 'Confirm proposed actions'}
                  </Text>
                  {item.proposed_actions.map((act: ProposedAction) => (
                    <View
                      key={act.id}
                      style={[
                        styles.actionPreview,
                        { backgroundColor: colors.elevated, borderColor: colors.borderSubtle },
                      ]}
                    >
                      <Text style={{ color: colors.accent, fontSize: 11, fontWeight: '700', textTransform: 'uppercase' }}>
                        {act.type.replace('_', ' ')}
                      </Text>
                      <Text style={{ color: colors.text, fontSize: 14, fontWeight: '600' }}>
                        {String(act.payload.title || '')}
                      </Text>
                    </View>
                  ))}
                  {item.actions_status === 'pending' ? (
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <Button
                        title="Confirm"
                        onPress={() => handleConfirmActions(item)}
                        icon={<Check size={15} color="#FFFFFF" />}
                        style={{ flex: 1 }}
                      />
                      <Button
                        title="Dismiss"
                        variant="secondary"
                        onPress={() => handleDismissActions(item)}
                        style={{ flex: 1 }}
                      />
                    </View>
                  ) : null}
                </GlassCard>
              ) : null}

              {/* Assistant utility bar */}
              {!isUser && item.content ? (
                <View style={styles.msgActions}>
                  <Pressable onPress={() => Clipboard.setStringAsync(item.content)} hitSlop={8}>
                    <Copy size={14} color={colors.textMuted} />
                  </Pressable>
                  <Pressable onPress={() => Share.share({ message: item.content })} hitSlop={8}>
                    <Share2 size={14} color={colors.textMuted} />
                  </Pressable>
                  <Pressable onPress={() => toggleSpeak(item)} hitSlop={8}>
                    {speakingId === item.id ? (
                      <VolumeX size={14} color={colors.accent} />
                    ) : (
                      <Volume2 size={14} color={colors.textMuted} />
                    )}
                  </Pressable>
                  <Pressable onPress={handleRegenerate} hitSlop={8}>
                    <RotateCcw size={14} color={colors.textMuted} />
                  </Pressable>
                </View>
              ) : null}
            </View>
          );
        }}
      />

      {/* Composer */}
      <View
        style={[
          styles.composerWrap,
          { backgroundColor: colors.bg, borderTopColor: colors.borderSubtle },
        ]}
      >
        {attachmentLabel ? (
          <View style={[styles.attachChip, { backgroundColor: colors.accentSoft }]}>
            <Text style={{ color: colors.accent, fontSize: 12, fontWeight: '500' }}>
              {attachmentLabel}
            </Text>
          </View>
        ) : null}
        <View style={styles.composerRow}>
          <Pressable onPress={handlePickPdf} hitSlop={6} style={styles.attachBtn}>
            <FileText size={19} color={colors.textSecondary} />
          </Pressable>
          <Pressable onPress={handlePickImage} hitSlop={6} style={styles.attachBtn}>
            <ImageIcon size={19} color={colors.textSecondary} />
          </Pressable>
          <View
            style={[
              styles.inputBox,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <TextInput
              value={input}
              onChangeText={setInput}
              placeholder={isOffline ? 'Offline — AI unavailable' : 'Message KANNA...'}
              placeholderTextColor={colors.textMuted}
              style={[styles.textInput, { color: colors.text }]}
              multiline
              maxLength={4000}
              editable={!isOffline}
            />
            <Pressable onPress={handleVoiceInput} hitSlop={6}>
              <Mic size={18} color={colors.textSecondary} />
            </Pressable>
          </View>
          <Pressable
            onPress={() => sendMessage()}
            disabled={!input.trim() || streaming || isOffline}
            style={[
              styles.sendBtn,
              {
                backgroundColor: input.trim() && !isOffline ? colors.accent : colors.elevated,
              },
            ]}
          >
            <Send size={17} color={input.trim() && !isOffline ? '#FFFFFF' : colors.textMuted} />
          </Pressable>
        </View>
      </View>

      <BottomSheet
        visible={sessionsOpen}
        onClose={() => setSessionsOpen(false)}
        title="Conversations"
      >
        <Button title="New conversation" onPress={handleNewChat} variant="secondary" />
        {sessions.map((s) => (
          <Pressable
            key={s.id}
            onPress={() => {
              setActiveSessionId(s.id);
              setSessionsOpen(false);
            }}
            style={[
              styles.sessionRow,
              {
                backgroundColor: s.id === activeSessionId ? colors.accentSoft : colors.elevated,
              },
            ]}
          >
            <Text style={{ color: colors.text, fontSize: 14, fontWeight: '500' }} numberOfLines={1}>
              {s.title}
            </Text>
          </Pressable>
        ))}
      </BottomSheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  topTitle: { fontSize: 16, fontWeight: '700', letterSpacing: 0.4 },
  memoryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 99,
    borderWidth: 1,
  },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, paddingHorizontal: 16 },
  emptyOrb: { width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { fontSize: 22, fontWeight: '700', letterSpacing: -0.4 },
  emptySub: { fontSize: 13.5, textAlign: 'center', maxWidth: 270, lineHeight: 20 },
  suggestions: { width: '100%', gap: 8, marginTop: 12 },
  suggestionChip: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  bubble: {
    maxWidth: '86%',
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  actionPreview: { padding: 10, borderRadius: 12, borderWidth: 1, gap: 2 },
  msgActions: { flexDirection: 'row', gap: 14, paddingHorizontal: 4 },
  composerWrap: {
    borderTopWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
  },
  attachChip: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  composerRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  attachBtn: { paddingBottom: 10 },
  inputBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 22,
    borderWidth: 1,
    paddingHorizontal: 14,
    minHeight: 42,
    maxHeight: 110,
    gap: 8,
  },
  textInput: { flex: 1, fontSize: 14.5, paddingVertical: 8 },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sessionRow: { padding: 14, borderRadius: 12 },
});
