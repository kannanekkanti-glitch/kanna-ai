import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

export async function requestNotificationPermissions(): Promise<boolean> {
  const { status: existing } = await Notifications.getPermissionsAsync();
  let finalStatus = existing;
  if (existing !== 'granted') {
    const { status } = await Notifications.requestPermissionsAsync();
    finalStatus = status;
  }
  if (Platform.OS === 'android' && finalStatus === 'granted') {
    await Notifications.setNotificationChannelAsync('kanna-default', {
      name: 'KANNA Reminders',
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 200, 100, 200],
      lightColor: '#7C3AED',
    });
  }
  return finalStatus === 'granted';
}

export async function scheduleLocalReminder(params: {
  title: string;
  body: string;
  date: Date;
}): Promise<string | null> {
  if (params.date.getTime() <= Date.now()) return null;
  const granted = await requestNotificationPermissions();
  if (!granted) return null;

  return Notifications.scheduleNotificationAsync({
    content: {
      title: params.title,
      body: params.body,
      sound: true,
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: params.date,
    },
  });
}

export async function scheduleDailyBriefing(hour: number, minute: number): Promise<string | null> {
  const granted = await requestNotificationPermissions();
  if (!granted) return null;

  return Notifications.scheduleNotificationAsync({
    content: {
      title: 'Good morning from KANNA',
      body: 'Your daily briefing and top priorities are ready.',
      sound: true,
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DAILY,
      hour,
      minute,
    },
  });
}

export async function notifyFocusComplete(label: string): Promise<void> {
  const granted = await requestNotificationPermissions();
  if (!granted) return;
  await Notifications.scheduleNotificationAsync({
    content: {
      title: 'Focus session complete',
      body: `Great work finishing "${label}". Take a mindful break.`,
      sound: true,
    },
    trigger: null,
  });
}
