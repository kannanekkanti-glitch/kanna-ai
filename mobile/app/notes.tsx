import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import * as DocumentPicker from 'expo-document-picker';
import { format } from 'date-fns';
import {
  ArrowLeft,
  CheckSquare,
  Paperclip,
  Pin,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react-native';
import { Screen } from '@/components/ui/Screen';
import { GlassCard } from '@/components/ui/GlassCard';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { useTheme } from '@/hooks/useTheme';
import { useAppStore } from '@/stores/useAppStore';
import { supabase } from '@/lib/supabase';
import { apiRequest } from '@/lib/api';
import { cacheNotes, enqueueSync, getCachedNotes } from '@/lib/sqlite';
import { haptics, uuid } from '@/lib/utils';
import { Note, NoteAttachment } from '@/types/models';

export default function NotesScreen() {
  const colors = useTheme();
  const router = useRouter();
  const { session, isOffline } = useAppStore();
  const userId = session?.user?.id;

  const [notes, setNotes] = useState<Note[]>([]);
  const [search, setSearch] = useState('');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [subject, setSubject] = useState('');
  const [summary, setSummary] = useState<string | null>(null);
  const [attachments, setAttachments] = useState<NoteAttachment[]>([]);
  const [extractedTasks, setExtractedTasks] = useState<string[]>([]);
  const [enhancing, setEnhancing] = useState(false);

  const loadNotes = useCallback(async () => {
    if (!userId) return;
    if (isOffline) {
      setNotes(await getCachedNotes(userId));
      return;
    }
    const { data, error } = await supabase
      .from('notes')
      .select('*')
      .eq('user_id', userId)
      .is('deleted_at', null)
      .order('is_pinned', { ascending: false })
      .order('updated_at', { ascending: false });
    if (!error && data) {
      setNotes(data as Note[]);
      await cacheNotes(data as Note[]).catch(() => {});
    } else {
      setNotes(await getCachedNotes(userId));
    }
  }, [isOffline, userId]);

  useEffect(() => {
    loadNotes();
  }, [loadNotes]);

  const openNew = () => {
    setEditingId(null);
    setTitle('');
    setContent('');
    setSubject('');
    setSummary(null);
    setAttachments([]);
    setExtractedTasks([]);
    setEditorOpen(true);
  };

  const openEdit = (note: Note) => {
    setEditingId(note.id);
    setTitle(note.title);
    setContent(note.content);
    setSubject(note.subject ?? '');
    setSummary(note.summary);
    setAttachments(note.attachments ?? []);
    setExtractedTasks([]);
    setEditorOpen(true);
  };

  const saveNote = async () => {
    if (!userId || (!title.trim() && !content.trim())) return;
    const now = new Date().toISOString();
    const existing = notes.find((n) => n.id === editingId);
    const note: Note = {
      id: editingId ?? uuid(),
      user_id: userId,
      title: title.trim() || 'Untitled note',
      content,
      summary,
      subject: subject.trim() || null,
      tags: existing?.tags ?? [],
      is_pinned: existing?.is_pinned ?? false,
      attachments,
      created_at: existing?.created_at ?? now,
      updated_at: now,
      deleted_at: null,
    };

    setNotes((prev) => [note, ...prev.filter((n) => n.id !== note.id)]);
    await cacheNotes([note]).catch(() => {});
    if (isOffline) {
      await enqueueSync('notes', note.id, 'upsert', note as unknown as Record<string, unknown>);
    } else {
      await supabase.from('notes').upsert(note);
    }
    haptics.success();
    setEditorOpen(false);
  };

  const togglePin = async (note: Note) => {
    haptics.select();
    const updated = { ...note, is_pinned: !note.is_pinned, updated_at: new Date().toISOString() };
    setNotes((prev) =>
      prev
        .map((n) => (n.id === note.id ? updated : n))
        .sort((a, b) => Number(b.is_pinned) - Number(a.is_pinned))
    );
    await cacheNotes([updated]).catch(() => {});
    if (!isOffline) {
      await supabase.from('notes').update({ is_pinned: updated.is_pinned }).eq('id', note.id);
    } else {
      await enqueueSync('notes', note.id, 'upsert', updated as unknown as Record<string, unknown>);
    }
  };

  const deleteNote = async (id: string) => {
    haptics.warning();
    setNotes((p) => p.filter((n) => n.id !== id));
    if (isOffline) {
      await enqueueSync('notes', id, 'delete', { id });
    } else {
      await supabase.from('notes').update({ deleted_at: new Date().toISOString() }).eq('id', id);
    }
  };

  const handleEnhance = async () => {
    if (content.trim().length < 5) {
      Alert.alert('Add content', 'Write a few words first so KANNA can summarize and title it.');
      return;
    }
    if (isOffline) {
      Alert.alert('Offline', 'AI note enhancement requires internet.');
      return;
    }
    setEnhancing(true);
    try {
      const res = await apiRequest<{
        title?: string;
        summary?: string;
        tasks?: string[];
      }>('/api/ai/notes/enhance', {
        method: 'POST',
        body: JSON.stringify({ content }),
      });
      if (res.title) setTitle(res.title);
      if (res.summary) setSummary(res.summary);
      if (Array.isArray(res.tasks)) setExtractedTasks(res.tasks);
      haptics.success();
    } catch (err) {
      Alert.alert('AI Enhance failed', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setEnhancing(false);
    }
  };

  const convertToTask = async (taskTitle: string) => {
    if (!userId) return;
    const task = {
      id: uuid(),
      user_id: userId,
      title: taskTitle,
      description: `From note: ${title || 'Untitled note'}`,
      category: 'personal',
      priority: 'medium',
      status: 'pending',
    };
    if (!isOffline) await supabase.from('tasks').insert(task);
    setExtractedTasks((prev) => prev.filter((t) => t !== taskTitle));
    haptics.success();
    Alert.alert('Task created', `"${taskTitle}" added to your tasks.`);
  };

  const handleAttach = async () => {
    const res = await DocumentPicker.getDocumentAsync({});
    if (res.canceled || !res.assets?.[0]) return;
    setAttachments((p) => [
      ...p,
      { name: res.assets[0].name, uri: res.assets[0].uri, mimeType: res.assets[0].mimeType },
    ]);
  };

  const filtered = notes.filter((n) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      n.title.toLowerCase().includes(q) ||
      n.content.toLowerCase().includes(q) ||
      (n.subject ?? '').toLowerCase().includes(q)
    );
  });

  return (
    <Screen>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={10}>
          <ArrowLeft size={22} color={colors.text} />
        </Pressable>
        <Text style={[styles.title, { color: colors.text }]}>AI Notes</Text>
        <Pressable onPress={openNew} style={[styles.addBtn, { backgroundColor: colors.accent }]}>
          <Plus size={19} color="#FFFFFF" />
        </Pressable>
      </View>

      <View style={styles.searchWrap}>
        <View style={[styles.searchBar, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Search size={15} color={colors.textMuted} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search notes & subjects"
            placeholderTextColor={colors.textMuted}
            style={{ flex: 1, color: colors.text, fontSize: 14 }}
          />
        </View>
      </View>

      <FlatList
        data={filtered}
        keyExtractor={(n) => n.id}
        contentContainerStyle={{ padding: 20, gap: 10, paddingBottom: 36 }}
        ListEmptyComponent={
          <Text style={{ color: colors.textMuted, textAlign: 'center', marginTop: 40 }}>
            No notes yet. Tap + to create one (works offline).
          </Text>
        }
        renderItem={({ item }) => (
          <Pressable onPress={() => openEdit(item)}>
            <GlassCard subtle style={{ gap: 6 }}>
              <View style={styles.cardTop}>
                <Text style={[styles.noteTitle, { color: colors.text }]} numberOfLines={1}>
                  {item.title}
                </Text>
                <View style={{ flexDirection: 'row', gap: 12 }}>
                  <Pressable onPress={() => togglePin(item)} hitSlop={8}>
                    <Pin
                      size={15}
                      color={item.is_pinned ? colors.accent : colors.textMuted}
                    />
                  </Pressable>
                  <Pressable onPress={() => deleteNote(item.id)} hitSlop={8}>
                    <Trash2 size={15} color={colors.textMuted} />
                  </Pressable>
                </View>
              </View>
              <Text style={{ color: colors.textSecondary, fontSize: 13.5, lineHeight: 19 }} numberOfLines={2}>
                {item.summary || item.content || 'Empty note'}
              </Text>
              <Text style={{ color: colors.textMuted, fontSize: 11.5 }}>
                {item.subject ? `${item.subject} · ` : ''}
                {format(new Date(item.updated_at), 'MMM d, p')}
              </Text>
            </GlassCard>
          </Pressable>
        )}
      />

      <BottomSheet
        visible={editorOpen}
        onClose={() => setEditorOpen(false)}
        title={editingId ? 'Edit note' : 'New note'}
      >
        <Input label="Title" value={title} onChangeText={setTitle} placeholder="Note title" />
        <Input label="Subject (optional)" value={subject} onChangeText={setSubject} placeholder="Biology, Work..." />
        <Input
          label="Content"
          value={content}
          onChangeText={setContent}
          placeholder="Write or dictate your thoughts..."
          multiline
          style={{ minHeight: 140, textAlignVertical: 'top' }}
        />

        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Button
            title="AI Title & Summarize"
            variant="secondary"
            loading={enhancing}
            onPress={handleEnhance}
            icon={<Sparkles size={15} color={colors.accent} />}
            style={{ flex: 1 }}
          />
          <Pressable
            onPress={handleAttach}
            style={[styles.attachIcon, { backgroundColor: colors.elevated, borderColor: colors.border }]}
          >
            <Paperclip size={18} color={colors.text} />
          </Pressable>
        </View>

        {attachments.length > 0 ? (
          <Text style={{ color: colors.textMuted, fontSize: 12 }}>
            Attachments: {attachments.map((a) => a.name).join(', ')}
          </Text>
        ) : null}

        {summary ? (
          <GlassCard subtle style={{ gap: 4 }}>
            <Text style={{ color: colors.accent, fontSize: 11.5, fontWeight: '700' }}>AI SUMMARY</Text>
            <Text style={{ color: colors.textSecondary, fontSize: 13.5, lineHeight: 19 }}>{summary}</Text>
          </GlassCard>
        ) : null}

        {extractedTasks.length > 0 ? (
          <View style={{ gap: 6 }}>
            <Text style={{ color: colors.textSecondary, fontSize: 12.5, fontWeight: '600' }}>
              Tap to convert into a task
            </Text>
            {extractedTasks.map((t) => (
              <Pressable
                key={t}
                onPress={() => convertToTask(t)}
                style={[styles.extractRow, { backgroundColor: colors.elevated, borderColor: colors.border }]}
              >
                <CheckSquare size={15} color={colors.accent} />
                <Text style={{ color: colors.text, fontSize: 13.5, flex: 1 }}>{t}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        <Button title="Save note" onPress={saveNote} />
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
  searchWrap: { paddingHorizontal: 20 },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
  },
  cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  noteTitle: { fontSize: 15.5, fontWeight: '600', flex: 1 },
  attachIcon: {
    width: 50,
    height: 50,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  extractRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 11,
    borderRadius: 12,
    borderWidth: 1,
  },
});
