import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  FlatList,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import * as ExpoCalendar from 'expo-calendar';
import * as WebBrowser from 'expo-web-browser';
import {
  addDays,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  startOfMonth,
  startOfWeek,
} from 'date-fns';
import { AlertTriangle, Plus, RefreshCw, Trash2 } from 'lucide-react-native';
import { Screen } from '@/components/ui/Screen';
import { GlassCard } from '@/components/ui/GlassCard';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { categoryColors } from '@/constants/theme';
import { useTheme } from '@/hooks/useTheme';
import { useAppStore } from '@/stores/useAppStore';
import { supabase } from '@/lib/supabase';
import { apiRequest } from '@/lib/api';
import { cacheEvents, enqueueSync, getCachedEvents } from '@/lib/sqlite';
import { scheduleLocalReminder } from '@/lib/notifications';
import { haptics, uuid } from '@/lib/utils';
import { CalendarEvent } from '@/types/models';

const MODES = ['day', 'week', 'month'] as const;
const EVENT_CATEGORIES: CalendarEvent['category'][] = [
  'personal',
  'work',
  'academic',
  'focus',
  'health',
  'deadline',
];

export default function CalendarScreen() {
  const colors = useTheme();
  const { session, isOffline } = useAppStore();
  const userId = session?.user?.id;

  const [mode, setMode] = useState<(typeof MODES)[number]>('day');
  const [selectedDate, setSelectedDate] = useState(new Date());
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [sheetOpen, setSheetOpen] = useState(false);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<CalendarEvent['category']>('personal');
  const [startStr, setStartStr] = useState(format(new Date(), 'yyyy-MM-dd 10:00'));
  const [endStr, setEndStr] = useState(format(new Date(), 'yyyy-MM-dd 11:00'));
  const [location, setLocation] = useState('');

  const loadEvents = useCallback(async () => {
    if (!userId) return;
    if (isOffline) {
      setEvents(await getCachedEvents(userId));
      return;
    }
    const { data, error } = await supabase
      .from('calendar_events')
      .select('*')
      .eq('user_id', userId)
      .is('deleted_at', null)
      .order('start_at', { ascending: true });
    if (!error && data) {
      setEvents(data as CalendarEvent[]);
      await cacheEvents(data as CalendarEvent[]).catch(() => {});
    }
  }, [isOffline, userId]);

  useEffect(() => {
    loadEvents();
  }, [loadEvents]);

  const weekDays = useMemo(() => {
    const start = startOfWeek(selectedDate, { weekStartsOn: 1 });
    return eachDayOfInterval({ start, end: addDays(start, 6) });
  }, [selectedDate]);

  const monthDays = useMemo(() => {
    const start = startOfWeek(startOfMonth(selectedDate), { weekStartsOn: 1 });
    const end = endOfWeek(endOfMonth(selectedDate), { weekStartsOn: 1 });
    return eachDayOfInterval({ start, end });
  }, [selectedDate]);

  const visibleEvents = useMemo(() => {
    if (mode === 'day') {
      return events.filter((e) => isSameDay(new Date(e.start_at), selectedDate));
    }
    if (mode === 'week') {
      const start = weekDays[0];
      const end = addDays(weekDays[6], 1);
      return events.filter((e) => {
        const d = new Date(e.start_at);
        return d >= start && d < end;
      });
    }
    return events.filter((e) => {
      const d = new Date(e.start_at);
      return d.getMonth() === selectedDate.getMonth() && d.getFullYear() === selectedDate.getFullYear();
    });
  }, [events, mode, selectedDate, weekDays]);

  // Real overlap conflict detection
  const conflicts = useMemo(() => {
    const sorted = [...visibleEvents].sort(
      (a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime()
    );
    const pairs: Array<[CalendarEvent, CalendarEvent]> = [];
    for (let i = 0; i < sorted.length - 1; i++) {
      if (new Date(sorted[i].end_at).getTime() > new Date(sorted[i + 1].start_at).getTime()) {
        pairs.push([sorted[i], sorted[i + 1]]);
      }
    }
    return pairs;
  }, [visibleEvents]);

  const handleSaveEvent = async () => {
    if (!userId || !title.trim()) return;
    const start = new Date(startStr.replace(' ', 'T'));
    const end = new Date(endStr.replace(' ', 'T'));
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
      Alert.alert('Invalid time range', 'Use YYYY-MM-DD HH:mm format and ensure end is after start.');
      return;
    }

    const ev: CalendarEvent = {
      id: uuid(),
      user_id: userId,
      title: title.trim(),
      description: '',
      location: location.trim() || null,
      category,
      color: categoryColors[category] || '#7C3AED',
      start_at: start.toISOString(),
      end_at: end.toISOString(),
      all_day: false,
      reminder_minutes: 15,
      source: 'kanna',
      external_event_id: null,
      updated_at: new Date().toISOString(),
      deleted_at: null,
    };

    setEvents((p) => [...p, ev]);
    await cacheEvents([ev]).catch(() => {});
    scheduleLocalReminder({
      title: `Upcoming: ${ev.title}`,
      body: ev.location || 'Starts in 15 minutes',
      date: new Date(start.getTime() - 15 * 60 * 1000),
    }).catch(() => {});

    if (isOffline) {
      await enqueueSync('calendar_events', ev.id, 'upsert', ev as unknown as Record<string, unknown>);
    } else {
      await supabase.from('calendar_events').upsert(ev);
    }

    setSheetOpen(false);
    setTitle('');
    setLocation('');
    haptics.success();
  };

  const handleDeleteEvent = async (id: string) => {
    haptics.warning();
    setEvents((p) => p.filter((e) => e.id !== id));
    if (isOffline) {
      await enqueueSync('calendar_events', id, 'delete', { id });
      return;
    }
    await supabase.from('calendar_events').update({ deleted_at: new Date().toISOString() }).eq('id', id);
  };

  const handleSyncDeviceCalendar = async () => {
    if (!userId) return;
    if (Platform.OS === 'web') {
      Alert.alert(
        'Mobile only',
        'Native device calendar sync is available on Android and iOS. Use Google Calendar sync on web.'
      );
      return;
    }
    try {
      const { status } = await ExpoCalendar.requestCalendarPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permission needed', 'Grant calendar access to import device events.');
        return;
      }
      const calendars = await ExpoCalendar.getCalendarsAsync(ExpoCalendar.EntityTypes.EVENT);
      if (calendars.length === 0) return;
      const now = new Date();
      const later = addDays(now, 14);
      const deviceEvents = await ExpoCalendar.getEventsAsync(
        calendars.map((c) => c.id),
        now,
        later
      );
      let imported = 0;
      for (const de of deviceEvents.slice(0, 25)) {
        const start = new Date(de.startDate);
        const end = new Date(de.endDate);
        const exists = events.some((e) => e.external_event_id === de.id && e.source === 'device');
        if (exists) continue;
        const row: CalendarEvent = {
          id: uuid(),
          user_id: userId,
          title: de.title || 'Device event',
          description: de.notes || '',
          location: de.location || null,
          category: 'personal',
          color: '#06B6D4',
          start_at: start.toISOString(),
          end_at: end.toISOString(),
          all_day: Boolean(de.allDay),
          reminder_minutes: 15,
          source: 'device',
          external_event_id: de.id,
          updated_at: new Date().toISOString(),
          deleted_at: null,
        };
        if (!isOffline) await supabase.from('calendar_events').insert(row);
        imported += 1;
      }
      Alert.alert('Device calendar synced', `Imported ${imported} upcoming event${imported === 1 ? '' : 's'}.`);
      loadEvents();
    } catch (err) {
      Alert.alert('Sync error', err instanceof Error ? err.message : 'Could not read device calendar.');
    }
  };

  const handleGoogleCalendar = async () => {
    try {
      const status = await apiRequest<{ configured: boolean; connected: boolean }>(
        '/api/calendar/google/status'
      );
      if (!status.configured) {
        Alert.alert(
          'Google Calendar not configured',
          'Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and GOOGLE_REDIRECT_URI in backend/.env to enable real Google Calendar sync.'
        );
        return;
      }
      if (!status.connected) {
        const { url } = await apiRequest<{ url: string }>('/api/calendar/google/auth-url', {
          method: 'POST',
        });
        await WebBrowser.openBrowserAsync(url);
      } else {
        const { synced } = await apiRequest<{ synced: number }>('/api/calendar/google/sync', {
          method: 'POST',
        });
        Alert.alert('Google Calendar synced', `Updated ${synced} events.`);
        loadEvents();
      }
    } catch (err) {
      Alert.alert('Google Calendar', err instanceof Error ? err.message : 'Connection failed.');
    }
  };

  return (
    <Screen>
      <View style={styles.header}>
        <View>
          <Text style={[styles.title, { color: colors.text }]}>
            {format(selectedDate, 'MMMM yyyy')}
          </Text>
        </View>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Pressable
            onPress={handleSyncDeviceCalendar}
            style={[styles.iconBtn, { backgroundColor: colors.elevated }]}
            accessibilityLabel="Sync device calendar"
          >
            <RefreshCw size={16} color={colors.text} />
          </Pressable>
          <Pressable
            onPress={() => setSheetOpen(true)}
            style={[styles.iconBtn, { backgroundColor: colors.accent }]}
            accessibilityLabel="Add event"
          >
            <Plus size={19} color="#FFFFFF" />
          </Pressable>
        </View>
      </View>

      {/* View Modes */}
      <View style={styles.modeRow}>
        {MODES.map((m) => {
          const active = mode === m;
          return (
            <Pressable
              key={m}
              onPress={() => setMode(m)}
              style={[
                styles.modeBtn,
                {
                  backgroundColor: active ? colors.elevated : 'transparent',
                  borderColor: active ? colors.border : 'transparent',
                },
              ]}
            >
              <Text
                style={{
                  color: active ? colors.text : colors.textMuted,
                  fontSize: 13,
                  fontWeight: '600',
                  textTransform: 'capitalize',
                }}
              >
                {m}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* Week Strip or Month Grid */}
      {mode === 'month' ? (
        <View style={styles.monthGrid}>
          {monthDays.map((d) => {
            const active = isSameDay(d, selectedDate);
            const hasEvent = events.some((e) => isSameDay(new Date(e.start_at), d));
            const inMonth = d.getMonth() === selectedDate.getMonth();
            return (
              <Pressable
                key={d.toISOString()}
                onPress={() => setSelectedDate(d)}
                style={[
                  styles.monthCell,
                  active && { backgroundColor: colors.accent, borderRadius: 10 },
                ]}
              >
                <Text
                  style={{
                    color: active ? '#FFFFFF' : inMonth ? colors.text : colors.textMuted,
                    fontSize: 13,
                    fontWeight: active ? '700' : '500',
                  }}
                >
                  {format(d, 'd')}
                </Text>
                {hasEvent && !active ? (
                  <View style={[styles.dot, { backgroundColor: colors.accent }]} />
                ) : null}
              </Pressable>
            );
          })}
        </View>
      ) : (
        <View style={styles.weekRow}>
          {weekDays.map((d) => {
            const active = isSameDay(d, selectedDate);
            const hasEvent = events.some((e) => isSameDay(new Date(e.start_at), d));
            return (
              <Pressable
                key={d.toISOString()}
                onPress={() => setSelectedDate(d)}
                style={[
                  styles.dayPill,
                  {
                    backgroundColor: active ? colors.accent : colors.surface,
                    borderColor: active ? colors.accent : colors.borderSubtle,
                  },
                ]}
              >
                <Text style={{ color: active ? '#FFFFFF' : colors.textMuted, fontSize: 11 }}>
                  {format(d, 'EEE')}
                </Text>
                <Text
                  style={{
                    color: active ? '#FFFFFF' : colors.text,
                    fontSize: 15,
                    fontWeight: '700',
                  }}
                >
                  {format(d, 'd')}
                </Text>
                {hasEvent ? (
                  <View
                    style={[
                      styles.dot,
                      { backgroundColor: active ? '#FFFFFF' : colors.accent },
                    ]}
                  />
                ) : null}
              </Pressable>
            );
          })}
        </View>
      )}

      {/* Conflict Alert */}
      {conflicts.length > 0 ? (
        <View style={[styles.conflictBanner, { backgroundColor: 'rgba(245,158,11,0.12)' }]}>
          <AlertTriangle size={15} color={colors.warning} />
          <Text style={{ color: colors.warning, fontSize: 12.5, fontWeight: '500', flex: 1 }}>
            Schedule conflict: "{conflicts[0][0].title}" overlaps "{conflicts[0][1].title}"
          </Text>
        </View>
      ) : null}

      {/* Events List */}
      <FlatList
        data={visibleEvents}
        keyExtractor={(e) => e.id}
        contentContainerStyle={{ padding: 20, gap: 10, paddingBottom: 36 }}
        ListHeaderComponent={
          <Pressable
            onPress={handleGoogleCalendar}
            style={[styles.gcalBtn, { borderColor: colors.border, backgroundColor: colors.surface }]}
          >
            <Text style={{ color: colors.textSecondary, fontSize: 13, fontWeight: '600' }}>
              Connect / Sync Google Calendar
            </Text>
          </Pressable>
        }
        ListEmptyComponent={
          <Text style={{ color: colors.textMuted, textAlign: 'center', marginTop: 32 }}>
            No events for this {mode}.
          </Text>
        }
        renderItem={({ item }) => (
          <GlassCard subtle style={styles.eventCard}>
            <View style={[styles.colorBar, { backgroundColor: item.color || colors.accent }]} />
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={[styles.eventTitle, { color: colors.text }]}>{item.title}</Text>
              <Text style={{ color: colors.textMuted, fontSize: 12.5 }}>
                {format(new Date(item.start_at), 'EEE, MMM d · p')} –{' '}
                {format(new Date(item.end_at), 'p')}
              </Text>
              <Text style={{ color: colors.textSecondary, fontSize: 11.5, textTransform: 'capitalize' }}>
                {item.category} · {item.source}
                {item.location ? ` · ${item.location}` : ''}
              </Text>
            </View>
            <Pressable onPress={() => handleDeleteEvent(item.id)} hitSlop={8}>
              <Trash2 size={16} color={colors.textMuted} />
            </Pressable>
          </GlassCard>
        )}
      />

      <BottomSheet visible={sheetOpen} onClose={() => setSheetOpen(false)} title="New event">
        <Input label="Title" value={title} onChangeText={setTitle} placeholder="Study block, meeting..." />
        <Input label="Start (YYYY-MM-DD HH:mm)" value={startStr} onChangeText={setStartStr} />
        <Input label="End (YYYY-MM-DD HH:mm)" value={endStr} onChangeText={setEndStr} />
        <Input label="Location" value={location} onChangeText={setLocation} placeholder="Optional" />
        <View style={styles.chipRow}>
          {EVENT_CATEGORIES.map((c) => (
            <Pressable
              key={c}
              onPress={() => setCategory(c)}
              style={[
                styles.catChip,
                {
                  borderColor: category === c ? categoryColors[c] : colors.border,
                  backgroundColor: category === c ? colors.accentSoft : colors.elevated,
                },
              ]}
            >
              <Text style={{ color: colors.text, fontSize: 12, textTransform: 'capitalize' }}>{c}</Text>
            </Pressable>
          ))}
        </View>
        <Button title="Add event" onPress={handleSaveEvent} />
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
    paddingTop: 12,
    paddingBottom: 10,
  },
  title: { fontSize: 24, fontWeight: '700', letterSpacing: -0.5 },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeRow: { flexDirection: 'row', marginHorizontal: 20, gap: 6, marginBottom: 12 },
  modeBtn: { flex: 1, alignItems: 'center', paddingVertical: 7, borderRadius: 10, borderWidth: 1 },
  weekRow: { flexDirection: 'row', paddingHorizontal: 16, gap: 6, marginBottom: 8 },
  dayPill: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
    gap: 3,
  },
  monthGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 16,
    marginBottom: 8,
  },
  monthCell: {
    width: '14.28%',
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  dot: { width: 4, height: 4, borderRadius: 2 },
  conflictBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 20,
    marginTop: 6,
    padding: 10,
    borderRadius: 12,
  },
  gcalBtn: {
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    marginBottom: 4,
  },
  eventCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  colorBar: { width: 4, height: 42, borderRadius: 2 },
  eventTitle: { fontSize: 15, fontWeight: '600' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  catChip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 99, borderWidth: 1 },
});
