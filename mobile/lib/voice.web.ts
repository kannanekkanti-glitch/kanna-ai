import { Alert } from 'react-native';

interface WebSpeechRecognitionEvent {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}

interface WebSpeechRecognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: WebSpeechRecognitionEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  start: () => void;
}

/**
 * Web voice recognition adapter using the standard browser Web Speech API.
 */
export function startVoiceRecognition(onTranscript: (text: string) => void): void {
  if (typeof window === 'undefined') return;
  const w = window as unknown as {
    SpeechRecognition?: new () => WebSpeechRecognition;
    webkitSpeechRecognition?: new () => WebSpeechRecognition;
  };
  const Recognition = w.SpeechRecognition || w.webkitSpeechRecognition;
  if (!Recognition) {
    Alert.alert(
      'Voice input unavailable',
      'This browser does not support Web Speech Recognition. Try Chrome, Edge, or Safari, or type your message.'
    );
    return;
  }

  try {
    const recognition = new Recognition();
    recognition.lang = 'en-US';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript;
      if (transcript) onTranscript(transcript);
    };
    recognition.onerror = (event) => {
      if (event.error !== 'no-speech' && event.error !== 'aborted') {
        Alert.alert('Voice input error', `Speech recognition error: ${event.error}`);
      }
    };
    recognition.start();
  } catch (err) {
    Alert.alert('Voice input error', err instanceof Error ? err.message : 'Unable to start mic.');
  }
}
