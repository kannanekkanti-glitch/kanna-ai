export async function requestNotificationPermissions(): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  const result = await Notification.requestPermission();
  return result === 'granted';
}

export async function scheduleLocalReminder(params: {
  title: string;
  body: string;
  date: Date;
}): Promise<string | null> {
  const delay = params.date.getTime() - Date.now();
  if (delay <= 0) return null;
  const granted = await requestNotificationPermissions();
  if (!granted) return null;

  // Browser setTimeout only supports up to ~24.8 days
  if (delay > 2_147_483_647) return null;
  const id = String(
    window.setTimeout(() => {
      new Notification(params.title, { body: params.body });
    }, delay)
  );
  return id;
}

export async function scheduleDailyBriefing(_hour: number, _minute: number): Promise<string | null> {
  // Persistent background daily schedules require a native mobile build or Service Worker Push
  return null;
}

export async function notifyFocusComplete(label: string): Promise<void> {
  const granted = await requestNotificationPermissions();
  if (!granted) return;
  new Notification('Focus session complete', {
    body: `Great work finishing "${label}". Take a mindful break.`,
  });
}
