import { Router, Response } from 'express';
import { getSupabaseAdmin } from '../lib/clients';
import { AuthenticatedRequest, requireAuth } from '../middleware/auth';

export const accountRouter = Router();

// GET /api/account/export — Personal data export (JSON)
accountRouter.get('/export', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const supabase = req.supabase!;
    const userId = req.user!.id;

    const [profile, tasks, subtasks, events, notes, habits, habitLogs, goals, focus, student, decks, memories, reports] =
      await Promise.all([
        supabase.from('profiles').select('*').eq('id', userId).maybeSingle(),
        supabase.from('tasks').select('*').eq('user_id', userId),
        supabase.from('subtasks').select('*').eq('user_id', userId),
        supabase.from('calendar_events').select('*').eq('user_id', userId),
        supabase.from('notes').select('*').eq('user_id', userId),
        supabase.from('habits').select('*').eq('user_id', userId),
        supabase.from('habit_logs').select('*').eq('user_id', userId),
        supabase.from('goals').select('*').eq('user_id', userId),
        supabase.from('focus_sessions').select('*').eq('user_id', userId),
        supabase.from('student_items').select('*').eq('user_id', userId),
        supabase.from('study_decks').select('*').eq('user_id', userId),
        supabase.from('ai_memories').select('*').eq('user_id', userId),
        supabase.from('intelligence_reports').select('*').eq('user_id', userId),
      ]);

    const exportPayload = {
      exportedAt: new Date().toISOString(),
      app: 'KANNA',
      userId,
      profile: profile.data,
      tasks: tasks.data ?? [],
      subtasks: subtasks.data ?? [],
      calendarEvents: events.data ?? [],
      notes: notes.data ?? [],
      habits: habits.data ?? [],
      habitLogs: habitLogs.data ?? [],
      goals: goals.data ?? [],
      focusSessions: focus.data ?? [],
      studentItems: student.data ?? [],
      studyDecks: decks.data ?? [],
      aiMemories: memories.data ?? [],
      intelligenceReports: reports.data ?? [],
    };

    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', 'attachment; filename="kanna-data-export.json"');
    res.json(exportPayload);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Data export failed.' });
  }
});

// DELETE /api/account — Permanent account deletion (uses server-only service role)
accountRouter.delete('/', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const admin = getSupabaseAdmin();
    const userId = req.user!.id;

    // Remove user's uploaded attachments first
    const { data: files } = await admin.storage.from('kanna-attachments').list(userId);
    if (files && files.length > 0) {
      await admin.storage
        .from('kanna-attachments')
        .remove(files.map((f) => `${userId}/${f.name}`));
    }

    // Deleting auth.users cascades to all user-owned public tables
    const { error } = await admin.auth.admin.deleteUser(userId);
    if (error) throw error;

    res.json({ deleted: true });
  } catch (err: unknown) {
    const statusCode = (err as { statusCode?: number })?.statusCode ?? 500;
    res.status(statusCode).json({ error: err instanceof Error ? err.message : 'Account deletion failed.' });
  }
});
