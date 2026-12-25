import { Router, Response } from 'express';
import multer from 'multer';
import pdfParse from 'pdf-parse';
import { z } from 'zod';
import { env } from '../config/env';
import { getOpenAIClient } from '../lib/clients';
import { AuthenticatedRequest, requireAuth } from '../middleware/auth';

export const aiRouter = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype === 'application/pdf') {
      cb(null, true);
    } else {
      cb(new Error('Only PDF files are supported for summarization.'));
    }
  },
});

const KANNA_SYSTEM_PROMPT = `You are KANNA, an intelligent, calm, minimal, reliable personal AI productivity companion for Android and iOS.
Tagline: "Your AI. Your Day. Your Way."

Principles:
- Be concise, structured, warm, and immediately actionable.
- Never claim to have modified the user's tasks, reminders, or calendar directly. Instead, emit tool calls (propose_create_task, propose_create_event, propose_create_habit) so the user can review and confirm them in the app.
- Tailor advice to the user's current date/time, timezone, and provided context.
- If asked for study plans, routines, or ideas, use clean bullet points and short headings.`;

const KANNA_TOOLS = [
  {
    type: 'function' as const,
    function: {
      name: 'propose_create_task',
      description: 'Propose creating a task or reminder for the user to confirm before saving.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Concise action-oriented task title' },
          description: { type: 'string' },
          category: { type: 'string', enum: ['personal', 'work', 'study', 'health', 'errands'] },
          priority: { type: 'string', enum: ['low', 'medium', 'high', 'urgent'] },
          due_at: { type: 'string', description: 'ISO 8601 timestamp or null' },
          reminder_at: { type: 'string', description: 'ISO 8601 timestamp or null' },
          estimated_minutes: { type: 'number' },
        },
        required: ['title'],
      },
    },
  },
  {
    type: 'function' as const,
    function: {
      name: 'propose_create_event',
      description: 'Propose scheduling a calendar event for the user to confirm before saving.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          description: { type: 'string' },
          category: { type: 'string', enum: ['personal', 'work', 'academic', 'health', 'focus', 'deadline'] },
          start_at: { type: 'string', description: 'ISO 8601 timestamp' },
          end_at: { type: 'string', description: 'ISO 8601 timestamp' },
          location: { type: 'string' },
        },
        required: ['title', 'start_at', 'end_at'],
      },
    },
  },
  {
    type: 'function' as const,
    function: {
      name: 'propose_create_habit',
      description: 'Propose creating a daily or weekly habit for the user to confirm.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          frequency: { type: 'string', enum: ['daily', 'weekdays', 'weekly'] },
          target_per_day: { type: 'number' },
          unit: { type: 'string' },
          reminder_time: { type: 'string', description: 'HH:MM 24h format' },
        },
        required: ['title'],
      },
    },
  },
];

const chatStreamSchema = z.object({
  sessionId: z.string().uuid().optional(),
  message: z.string().min(1).max(16000),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string(),
      })
    )
    .max(30)
    .default([]),
  attachmentContext: z.string().max(24000).optional(),
  imageBase64: z.string().max(8_000_000).optional(),
  useMemory: z.boolean().default(true),
  timezone: z.string().default('UTC'),
});

// POST /api/ai/chat/stream — Real OpenAI SSE streaming response
aiRouter.post('/chat/stream', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const parsed = chatStreamSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid chat payload', details: parsed.error.flatten() });
    return;
  }

  const { message, history, attachmentContext, imageBase64, useMemory, timezone, sessionId } =
    parsed.data;

  // Set SSE headers
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');

  const sendEvent = (event: string, data: unknown) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  try {
    const openai = getOpenAIClient();
    const supabase = req.supabase!;
    const userId = req.user!.id;

    // Gather lightweight user context (strictly RLS-scoped)
    let memoryBlock = '';
    if (useMemory) {
      const { data: memories } = await supabase
        .from('ai_memories')
        .select('category, content')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(12);
      if (memories && memories.length > 0) {
        memoryBlock = `\nUser-approved AI memory:\n${memories
          .map((m) => `- [${m.category}] ${m.content}`)
          .join('\n')}`;
      }
    }

    const { data: openTasks } = await supabase
      .from('tasks')
      .select('title, priority, due_at, status')
      .eq('user_id', userId)
      .is('deleted_at', null)
      .neq('status', 'completed')
      .order('due_at', { ascending: true, nullsFirst: false })
      .limit(10);

    const taskContext =
      openTasks && openTasks.length > 0
        ? `\nCurrent open tasks:\n${openTasks
            .map((t) => `- ${t.title} (${t.priority}${t.due_at ? `, due ${t.due_at}` : ''})`)
            .join('\n')}`
        : '';

    const systemContent = `${KANNA_SYSTEM_PROMPT}\nCurrent ISO time: ${new Date().toISOString()}\nUser timezone: ${timezone}${memoryBlock}${taskContext}`;

    const userContent = imageBase64
      ? [
          {
            type: 'text' as const,
            text: attachmentContext ? `${message}\n\n[Attached document text]\n${attachmentContext}` : message,
          },
          {
            type: 'image_url' as const,
            image_url: { url: imageBase64.startsWith('data:') ? imageBase64 : `data:image/jpeg;base64,${imageBase64}` },
          },
        ]
      : attachmentContext
        ? `${message}\n\n[Attached document text]\n${attachmentContext}`
        : message;

    const stream = await openai.chat.completions.create({
      model: env.OPENAI_MODEL,
      messages: [
        { role: 'system', content: systemContent },
        ...history.map((h) => ({ role: h.role, content: h.content })),
        { role: 'user', content: userContent },
      ],
      tools: KANNA_TOOLS,
      tool_choice: 'auto',
      stream: true,
    });

    let fullText = '';
    const toolCallAccum: Record<number, { name: string; args: string }> = {};

    for await (const chunk of stream) {
      const choice = chunk.choices[0];
      if (!choice) continue;

      const deltaText = choice.delta?.content;
      if (deltaText) {
        fullText += deltaText;
        sendEvent('delta', { text: deltaText });
      }

      if (choice.delta?.tool_calls) {
        for (const tc of choice.delta.tool_calls) {
          if (!toolCallAccum[tc.index]) {
            toolCallAccum[tc.index] = { name: tc.function?.name ?? '', args: '' };
          } else if (tc.function?.name) {
            toolCallAccum[tc.index].name += tc.function.name;
          }
          if (tc.function?.arguments) {
            toolCallAccum[tc.index].args += tc.function.arguments;
          }
        }
      }
    }

    const proposedActions = Object.values(toolCallAccum)
      .map((tc, idx) => {
        try {
          const payload = JSON.parse(tc.args || '{}');
          return {
            id: `act_${Date.now()}_${idx}`,
            type:
              tc.name === 'propose_create_task'
                ? 'create_task'
                : tc.name === 'propose_create_event'
                  ? 'create_event'
                  : 'create_habit',
            payload,
          };
        } catch {
          return null;
        }
      })
      .filter((a): a is NonNullable<typeof a> => a !== null);

    if (proposedActions.length > 0 && !fullText.trim()) {
      const summary = `I prepared ${proposedActions.length} action${proposedActions.length > 1 ? 's' : ''} for you. Review and confirm below before I save anything.`;
      fullText = summary;
      sendEvent('delta', { text: summary });
    }

    if (proposedActions.length > 0) {
      sendEvent('actions', { actions: proposedActions });
    }

    // Persist assistant response server-side if sessionId provided
    if (sessionId) {
      await supabase.from('chat_messages').insert({
        session_id: sessionId,
        user_id: userId,
        role: 'assistant',
        content: fullText,
        proposed_actions: proposedActions,
        actions_status: proposedActions.length > 0 ? 'pending' : 'none',
      });
      await supabase
        .from('chat_sessions')
        .update({ updated_at: new Date().toISOString() })
        .eq('id', sessionId)
        .eq('user_id', userId);
    }

    sendEvent('done', { ok: true, proposedActionsCount: proposedActions.length });
    res.end();
  } catch (err: unknown) {
    const messageText = err instanceof Error ? err.message : 'Streaming failed.';
    sendEvent('error', { error: messageText });
    res.end();
  }
});

// POST /api/ai/actions/confirm — Execute user-confirmed proposed actions
const confirmActionsSchema = z.object({
  messageId: z.string().uuid().optional(),
  actions: z
    .array(
      z.object({
        id: z.string(),
        type: z.enum(['create_task', 'create_event', 'create_habit']),
        payload: z.record(z.any()),
      })
    )
    .min(1)
    .max(20),
});

aiRouter.post('/actions/confirm', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const parsed = confirmActionsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid actions payload', details: parsed.error.flatten() });
    return;
  }

  const supabase = req.supabase!;
  const userId = req.user!.id;
  const results: Array<{ id: string; type: string; createdId: string }> = [];

  try {
    for (const action of parsed.data.actions) {
      if (action.type === 'create_task') {
        const { data, error } = await supabase
          .from('tasks')
          .insert({
            user_id: userId,
            title: String(action.payload.title || 'New task'),
            description: String(action.payload.description || ''),
            category: String(action.payload.category || 'personal'),
            priority: ['low', 'medium', 'high', 'urgent'].includes(action.payload.priority)
              ? action.payload.priority
              : 'medium',
            due_at: action.payload.due_at || null,
            reminder_at: action.payload.reminder_at || null,
            estimated_minutes: action.payload.estimated_minutes || null,
          })
          .select('id')
          .single();
        if (error) throw error;
        results.push({ id: action.id, type: action.type, createdId: data.id });
      } else if (action.type === 'create_event') {
        const start = action.payload.start_at || new Date().toISOString();
        const end =
          action.payload.end_at || new Date(new Date(start).getTime() + 60 * 60 * 1000).toISOString();
        const { data, error } = await supabase
          .from('calendar_events')
          .insert({
            user_id: userId,
            title: String(action.payload.title || 'New event'),
            description: String(action.payload.description || ''),
            category: ['personal', 'work', 'academic', 'health', 'focus', 'deadline'].includes(
              action.payload.category
            )
              ? action.payload.category
              : 'personal',
            location: action.payload.location || null,
            start_at: start,
            end_at: end,
          })
          .select('id')
          .single();
        if (error) throw error;
        results.push({ id: action.id, type: action.type, createdId: data.id });
      } else if (action.type === 'create_habit') {
        const { data, error } = await supabase
          .from('habits')
          .insert({
            user_id: userId,
            title: String(action.payload.title || 'New habit'),
            frequency: ['daily', 'weekdays', 'weekly'].includes(action.payload.frequency)
              ? action.payload.frequency
              : 'daily',
            target_per_day: Number(action.payload.target_per_day) || 1,
            unit: String(action.payload.unit || 'times'),
            reminder_time: action.payload.reminder_time || null,
          })
          .select('id')
          .single();
        if (error) throw error;
        results.push({ id: action.id, type: action.type, createdId: data.id });
      }
    }

    if (parsed.data.messageId) {
      await supabase
        .from('chat_messages')
        .update({ actions_status: 'confirmed' })
        .eq('id', parsed.data.messageId)
        .eq('user_id', userId);
    }

    res.json({ confirmed: results });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to execute actions.' });
  }
});

// POST /api/ai/summarize-pdf — Real PDF text extraction + OpenAI summary
aiRouter.post(
  '/summarize-pdf',
  requireAuth,
  upload.single('file'),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'PDF file is required under field name "file".' });
        return;
      }

      const parsedPdf = await pdfParse(req.file.buffer);
      const extractedText = parsedPdf.text.trim();
      if (!extractedText) {
        res.status(422).json({
          error: 'Could not extract readable text from this PDF (it may be scanned images).',
        });
        return;
      }

      const clipped = extractedText.slice(0, 24000);
      const openai = getOpenAIClient();
      const completion = await openai.chat.completions.create({
        model: env.OPENAI_MODEL,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content:
              'Summarize the provided PDF text accurately. Return JSON with keys: "title" (string), "summary" (string, concise paragraph), "keyPoints" (string[]), "actionItems" (string[]).',
          },
          { role: 'user', content: clipped },
        ],
      });

      const content = completion.choices[0]?.message?.content || '{}';
      const json = JSON.parse(content);
      res.json({
        ...json,
        pages: parsedPdf.numpages,
        excerpt: clipped.slice(0, 4000),
      });
    } catch (err: unknown) {
      const statusCode = (err as { statusCode?: number })?.statusCode ?? 500;
      res.status(statusCode).json({
        error: err instanceof Error ? err.message : 'PDF summarization failed.',
      });
    }
  }
);

// POST /api/ai/notes/enhance — Auto-title, summarize, and extract tasks from a note
const enhanceNoteSchema = z.object({
  content: z.string().min(5).max(30000),
});

aiRouter.post('/notes/enhance', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const parsed = enhanceNoteSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Note content is required.' });
    return;
  }
  try {
    const openai = getOpenAIClient();
    const completion = await openai.chat.completions.create({
      model: env.OPENAI_MODEL,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content:
            'Analyze this note and return JSON: {"title": string (max 6 words), "summary": string (2 sentences), "tags": string[] (up to 4), "tasks": string[] (actionable tasks extracted)}.',
        },
        { role: 'user', content: parsed.data.content },
      ],
    });
    res.json(JSON.parse(completion.choices[0]?.message?.content || '{}'));
  } catch (err: unknown) {
    const statusCode = (err as { statusCode?: number })?.statusCode ?? 500;
    res.status(statusCode).json({ error: err instanceof Error ? err.message : 'Note enhancement failed.' });
  }
});

// POST /api/ai/tasks/parse — Natural language task parser
const parseTaskSchema = z.object({
  input: z.string().min(2).max(500),
  timezone: z.string().default('UTC'),
});

aiRouter.post('/tasks/parse', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const parsed = parseTaskSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Input string is required.' });
    return;
  }
  try {
    const openai = getOpenAIClient();
    const completion = await openai.chat.completions.create({
      model: env.OPENAI_MODEL,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content: `Parse the natural language task into JSON with keys: "title" (string), "description" (string), "category" ("personal"|"work"|"study"|"health"|"errands"), "priority" ("low"|"medium"|"high"|"urgent"), "due_at" (ISO string or null), "reminder_at" (ISO string or null), "recurrence_rule" ("daily"|"weekdays"|"weekly"|"monthly"|null), "estimated_minutes" (number or null). Current UTC time: ${new Date().toISOString()}, user timezone: ${parsed.data.timezone}.`,
        },
        { role: 'user', content: parsed.data.input },
      ],
    });
    res.json(JSON.parse(completion.choices[0]?.message?.content || '{}'));
  } catch (err: unknown) {
    const statusCode = (err as { statusCode?: number })?.statusCode ?? 500;
    res.status(statusCode).json({ error: err instanceof Error ? err.message : 'Task parsing failed.' });
  }
});

// POST /api/ai/tasks/prioritize — Score and rank open tasks
aiRouter.post('/tasks/prioritize', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const supabase = req.supabase!;
    const userId = req.user!.id;
    const { data: tasks, error } = await supabase
      .from('tasks')
      .select('id, title, description, priority, due_at, estimated_minutes, category')
      .eq('user_id', userId)
      .is('deleted_at', null)
      .neq('status', 'completed')
      .limit(40);

    if (error) throw error;
    if (!tasks || tasks.length === 0) {
      res.json({ ranked: [] });
      return;
    }

    const openai = getOpenAIClient();
    const completion = await openai.chat.completions.create({
      model: env.OPENAI_MODEL,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content: `Score each task 0-100 for urgency/impact right now (${new Date().toISOString()}). Return JSON: {"ranked": [{"id": string, "ai_priority_score": number, "priority": "low"|"medium"|"high"|"urgent", "ai_priority_reason": string (max 12 words)}]}.`,
        },
        { role: 'user', content: JSON.stringify(tasks) },
      ],
    });

    const parsedResult = JSON.parse(completion.choices[0]?.message?.content || '{"ranked":[]}');
    const ranked = Array.isArray(parsedResult.ranked) ? parsedResult.ranked : [];

    for (const item of ranked) {
      if (item.id && typeof item.ai_priority_score === 'number') {
        await supabase
          .from('tasks')
          .update({
            ai_priority_score: Math.max(0, Math.min(100, Math.round(item.ai_priority_score))),
            ai_priority_reason: String(item.ai_priority_reason || '').slice(0, 140),
            priority: ['low', 'medium', 'high', 'urgent'].includes(item.priority)
              ? item.priority
              : undefined,
          })
          .eq('id', item.id)
          .eq('user_id', userId);
      }
    }

    res.json({ ranked });
  } catch (err: unknown) {
    const statusCode = (err as { statusCode?: number })?.statusCode ?? 500;
    res.status(statusCode).json({ error: err instanceof Error ? err.message : 'Prioritization failed.' });
  }
});

// POST /api/ai/student/generate — Study timetable, flashcards, or quiz
const studentGenerateSchema = z.object({
  mode: z.enum(['timetable', 'flashcards', 'quiz']),
  subject: z.string().min(1).max(120),
  topic: z.string().min(2).max(2000),
  examDate: z.string().optional(),
  dailyHours: z.number().min(0.5).max(14).default(3),
  count: z.number().min(3).max(15).default(6),
});

aiRouter.post('/student/generate', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const parsed = studentGenerateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid student generator payload', details: parsed.error.flatten() });
    return;
  }

  const { mode, subject, topic, examDate, dailyHours, count } = parsed.data;
  const prompts = {
    timetable: `Create a practical study timetable JSON for ${subject}. Topic/syllabus: ${topic}. Exam date: ${examDate || 'upcoming in 2 weeks'}. Available hours per day: ${dailyHours}. Return {"title": string, "strategy": string, "sessions": [{"day": string, "timeBlock": string, "focus": string, "durationMinutes": number}]}.`,
    flashcards: `Create ${count} high-yield flashcards for ${subject} on: ${topic}. Return JSON: {"title": string, "cards": [{"front": string, "back": string, "hint": string}]}.`,
    quiz: `Create ${count} multiple-choice quiz questions for ${subject} on: ${topic}. Return JSON: {"title": string, "questions": [{"question": string, "options": string[4], "correctIndex": number, "explanation": string}]}.`,
  };

  try {
    const openai = getOpenAIClient();
    const completion = await openai.chat.completions.create({
      model: env.OPENAI_MODEL,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: 'You are KANNA Student Space AI. Output clean valid JSON only.' },
        { role: 'user', content: prompts[mode] },
      ],
    });
    res.json(JSON.parse(completion.choices[0]?.message?.content || '{}'));
  } catch (err: unknown) {
    const statusCode = (err as { statusCode?: number })?.statusCode ?? 500;
    res.status(statusCode).json({ error: err instanceof Error ? err.message : 'Generation failed.' });
  }
});
