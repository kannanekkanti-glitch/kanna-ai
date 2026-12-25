import { Alert, Platform, Share } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';

const noop = () => {};

export const haptics = {
  light: () =>
    Platform.OS === 'web'
      ? noop()
      : Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(noop),
  medium: () =>
    Platform.OS === 'web'
      ? noop()
      : Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(noop),
  success: () =>
    Platform.OS === 'web'
      ? noop()
      : Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(noop),
  warning: () =>
    Platform.OS === 'web'
      ? noop()
      : Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(noop),
  error: () =>
    Platform.OS === 'web'
      ? noop()
      : Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(noop),
  select: () =>
    Platform.OS === 'web' ? noop() : Haptics.selectionAsync().catch(noop),
};

export function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export function uuid(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export async function shareText(message: string, title?: string): Promise<void> {
  if (Platform.OS === 'web' && typeof navigator !== 'undefined') {
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title, text: message });
        return;
      } catch {
        // User cancelled or share unsupported — fall through to clipboard
      }
    }
    await Clipboard.setStringAsync(message);
    return;
  }
  await Share.share({ message, title });
}

export async function exportJsonFile(data: unknown, filename = 'kanna-data-export.json'): Promise<void> {
  const json = JSON.stringify(data, null, 2);
  if (Platform.OS === 'web' && typeof document !== 'undefined') {
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    return;
  }
  await Share.share({ message: json, title: filename });
}

export function confirmAction(
  title: string,
  message: string,
  confirmLabel: string,
  onConfirm: () => void | Promise<void>
): void {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    if (window.confirm(`${title}\n\n${message}`)) {
      void onConfirm();
    }
    return;
  }
  Alert.alert(title, message, [
    { text: 'Cancel', style: 'cancel' },
    { text: confirmLabel, style: 'destructive', onPress: () => void onConfirm() },
  ]);
}
