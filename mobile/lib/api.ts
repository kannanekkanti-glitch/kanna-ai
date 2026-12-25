import { supabase } from './supabase';
import { IntelligencePayload, ProposedAction } from '@/types/models';

export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:4000').replace(/\/$/, '');

async function getAuthHeaders(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) {
    throw new Error('You need to be signed in to use KANNA AI.');
  }
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}

export async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = await getAuthHeaders();
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      ...headers,
      ...(options.headers ?? {}),
    },
  });

  if (!response.ok) {
    const errBody = await response.json().catch(() => ({ error: `HTTP ${response.status}` }));
    throw new Error((errBody as { error?: string }).error || `Request failed (${response.status})`);
  }

  return (await response.json()) as T;
}

export interface StreamCallbacks {
  onDelta: (text: string) => void;
  onActions: (actions: ProposedAction[]) => void;
  onDone: () => void;
  onError: (error: string) => void;
}

/**
 * Streams real Server-Sent Events from the KANNA Express backend (/api/ai/chat/stream).
 * Uses XMLHttpRequest progressive responseText so streaming works reliably on both
 * iOS & Android React Native runtimes without relying on ReadableStream polyfills.
 */
export async function streamKannaChat(
  body: {
    sessionId?: string;
    message: string;
    history: Array<{ role: 'user' | 'assistant'; content: string }>;
    attachmentContext?: string;
    imageBase64?: string;
    useMemory: boolean;
    timezone: string;
  },
  callbacks: StreamCallbacks
): Promise<() => void> {
  const headers = await getAuthHeaders();
  const xhr = new XMLHttpRequest();
  let seenBytes = 0;
  let buffer = '';
  let currentEvent = 'message';

  const processChunk = (chunk: string) => {
    buffer += chunk;
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) {
        currentEvent = 'message';
        continue;
      }
      if (line.startsWith('event:')) {
        currentEvent = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        const rawData = line.slice(5).trim();
        try {
          const data = JSON.parse(rawData);
          if (currentEvent === 'delta' && typeof data.text === 'string') {
            callbacks.onDelta(data.text);
          } else if (currentEvent === 'actions' && Array.isArray(data.actions)) {
            callbacks.onActions(data.actions as ProposedAction[]);
          } else if (currentEvent === 'error') {
            callbacks.onError(String(data.error || 'AI streaming error'));
          } else if (currentEvent === 'done') {
            callbacks.onDone();
          }
        } catch {
          // Ignore partial or malformed SSE line
        }
      }
    }
  };

  xhr.open('POST', `${API_URL}/api/ai/chat/stream`);
  Object.entries(headers).forEach(([k, v]) => xhr.setRequestHeader(k, v));

  xhr.onreadystatechange = () => {
    if (xhr.readyState === XMLHttpRequest.LOADING || xhr.readyState === XMLHttpRequest.DONE) {
      if (xhr.status >= 400 && xhr.readyState === XMLHttpRequest.DONE) {
        try {
          const parsed = JSON.parse(xhr.responseText);
          callbacks.onError(parsed.error || `Server error (${xhr.status})`);
        } catch {
          callbacks.onError(`Server returned ${xhr.status}. Check backend URL and API key.`);
        }
        return;
      }
      const nextChunk = xhr.responseText.slice(seenBytes);
      seenBytes = xhr.responseText.length;
      if (nextChunk) processChunk(nextChunk);
      if (xhr.readyState === XMLHttpRequest.DONE && xhr.status === 200) {
        callbacks.onDone();
      }
    }
  };

  xhr.onerror = () => {
    callbacks.onError('Could not reach KANNA AI backend. Check your connection and server URL.');
  };

  xhr.send(JSON.stringify(body));
  return () => xhr.abort();
}

export async function summarizePdf(fileUri: string, fileName: string) {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Sign in required.');

  const formData = new FormData();
  formData.append('file', {
    uri: fileUri,
    name: fileName,
    type: 'application/pdf',
  } as unknown as Blob);

  const response = await fetch(`${API_URL}/api/ai/summarize-pdf`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: formData,
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({ error: 'PDF upload failed.' }));
    throw new Error((err as { error?: string }).error || 'PDF summarization failed.');
  }
  return (await response.json()) as {
    title: string;
    summary: string;
    keyPoints: string[];
    actionItems: string[];
    pages: number;
    excerpt: string;
  };
}

export async function generateIntelligenceBriefing(
  type: 'morning_briefing' | 'action_plan' | 'evening_summary' | 'weekly_review'
) {
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  return apiRequest<{
    id: string;
    createdAt: string;
    type: string;
    payload: IntelligencePayload;
  }>('/api/intelligence/briefing', {
    method: 'POST',
    body: JSON.stringify({ type, timezone }),
  });
}
