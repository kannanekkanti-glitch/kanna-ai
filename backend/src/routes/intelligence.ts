import { Router, Response } from 'express';
import { z } from 'zod';
import { env } from '../config/env';
import { getOpenAIClient } from '../lib/clients';
import { AuthenticatedRequest, requireAuth } from '../middleware/auth';

export const intelligenceRouter = Router();

const briefingSchema = z.object({
  type: z.enum(['morning_briefing', 'action_plan', 'evening_summary', 'weekly_review']),
  timezone: z.string().default('UTC'),
});

// POST /api/intelligence/briefing — Analyzes real user data via OpenAI
intelligenceRouter.post('/briefing', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const parsed = briefingSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid briefing request.' });
    return;
  }

  try {
    const supabase = req.supabase!;
    const userId = req.user!.id;
    const now = new Date();
    const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const weekAhead = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();

    const [tasksRes, eventsRes, habitsRes, focusRes, memoriesRes] = await Promise.all([
      supabase
        .from('tasks')
        .select('id, title, priority, status, due_at, estimated_minutes, category')
        .eq('user_id', userId)
        .is('deleted_at', null)
        .order('due_at', { ascending: true, nullsFirst: false })
        .limit(30),
      supabase
        .from('calendar_events')
        .select('title, category, start_at, end_at')
        .eq('user_id', userId)
        .is('deleted_at', null)
        .gte('start_at', weekAgo)
        .lte('start_at', weekAhead)
        .order('start_at', { ascending: true })
        .limit(30),
      supabase
        .from('habits')
        .select('title, current_streak, best_streak, frequency')
        .eq('user_id', userId)
        .is('deleted_at', null)
        .limit(20),
      supabase
        .from('focus_sessions')
        .select('duration_minutes, completed, started_at')
        .eq('user_id', userId)
        .gte('started_at', weekAgo)
        .limit(50),
      supabase
        .from('ai_memories')
        .select('category, content')
        .eq('user_id', userId)
        .limit(10),
    ]);

    const context = {
      now: now.toISOString(),
      timezone: parsed.data.timezone,
      reportType: parsed.data.type,
      tasks: tasksRes.data ?? [],
      events: eventsRes.data ?? [],
      habits: habitsRes.data ?? [],
      focusSessions: focusRes.data ?? [],
      memories: memoriesRes.data ?? [],
    };

    const openai = getOpenAIClient();
    const completion = await openai.chat.completions.create({
      model: env.OPENAI_MODEL,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content: `You are KANNA Intelligence, a calm personal productivity strategist. Analyze the user's real data and produce a ${parsed.data.type}.
Return JSON with keys:
- "headline": string (max 10 words)
- "summary": string (2-3 crisp sentences)
- "motivationalMessage": string (1 grounded sentence, no clichés)
- "topPriorities": string[] (up to 4)
- "recommendations": string[] (up to 4)
- "rescheduleSuggestions": [{"taskTitle": string, "reason": string, "suggestedWindow": string}]
- "productivityScore": number (0-100 based strictly on data)`,
        },
        { role: 'user', content: JSON.stringify(context) },
      ],
    });

    const payload = JSON.parse(completion.choices[0]?.message?.content || '{}');

    const { data: saved } = await supabase
      .from('intelligence_reports')
      .insert({
        user_id: userId,
        report_type: parsed.data.type,
        report_date: now.toISOString().slice(0, 10),
        payload,
      })
      .select('id, created_at')
      .single();

    res.json({ id: saved?.id, createdAt: saved?.created_at, type: parsed.data.type, payload });
  } catch (err: unknown) {
    const statusCode = (err as { statusCode?: number })?.statusCode ?? 500;
    res.status(statusCode).json({ error: err instanceof Error ? err.message : 'Intelligence generation failed.' });
  }
});

// GET /api/intelligence/latest — Fetch most recent saved reports
intelligenceRouter.get('/latest', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { data, error } = await req.supabase!
      .from('intelligence_reports')
      .select('id, report_type, report_date, payload, created_at')
      .eq('user_id', req.user!.id)
      .order('created_at', { ascending: false })
      .limit(10);
    if (error) throw error;
    res.json({ reports: data ?? [] });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load reports.' });
  }
});
