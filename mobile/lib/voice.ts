import { Alert } from 'react-native';

/**
 * Native voice recognition adapter (iOS / Android dev builds).
 * Kept in a separate platform file so Metro web builds never try to bundle native modules.
 */
export function startVoiceRecognition(onTranscript: (text: string) => void): void {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const speechRec = require('expo-speech-recognition');
    if (!speechRec?.ExpoSpeechRecognitionModule) {
      throw new Error('Unavailable');
    }
    const mod = speechRec.ExpoSpeechRecognitionModule;
    mod.requestPermissionsAsync().then((perm: { granted: boolean }) => {
      if (!perm.granted) {
        Alert.alert('Microphone permission', 'Enable microphone access in Settings.');
        return;
      }
      mod.addListener?.('result', (event: { results?: Array<{ transcript?: string }> }) => {
        const transcript = event?.results?.[0]?.transcript;
        if (transcript) onTranscript(transcript);
      });
      mod.start({ lang: 'en-US', interimResults: false });
    });
  } catch {
    Alert.alert(
      'Native Voice Input',
      'Voice recognition requires an EAS native development build (expo-speech-recognition). You can use your keyboard dictation mic in the meantime.'
    );
  }
}
