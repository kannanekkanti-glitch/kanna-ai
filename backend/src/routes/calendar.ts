import { Router, Request, Response } from 'express';
import { capabilities, env } from '../config/env';
import { getSupabaseAdmin } from '../lib/clients';
import { AuthenticatedRequest, requireAuth } from '../middleware/auth';

export const calendarRouter = Router();

// GET /api/calendar/google/status
calendarRouter.get('/google/status', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (!capabilities.googleCalendarConfigured) {
    res.json({ configured: false, connected: false });
    return;
  }
  try {
    const admin = getSupabaseAdmin();
    const { data } = await admin
      .from('calendar_integrations')
      .select('calendar_email, updated_at')
      .eq('user_id', req.user!.id)
      .eq('provider', 'google')
      .maybeSingle();

    res.json({
      configured: true,
      connected: Boolean(data),
      email: data?.calendar_email ?? null,
      updatedAt: data?.updated_at ?? null,
    });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Status check failed.' });
  }
});

// POST /api/calendar/google/auth-url
calendarRouter.post('/google/auth-url', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  if (!capabilities.googleCalendarConfigured) {
    res.status(501).json({
      error:
        'Google Calendar OAuth is not configured on the backend. Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and GOOGLE_REDIRECT_URI in backend/.env.',
    });
    return;
  }

  const state = Buffer.from(JSON.stringify({ uid: req.user!.id, ts: Date.now() })).toString('base64url');
  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID!,
    redirect_uri: env.GOOGLE_REDIRECT_URI!,
    response_type: 'code',
    access_type: 'offline',
    prompt: 'consent',
    scope: 'https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/userinfo.email',
    state,
  });

  res.json({ url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}` });
});

// GET /api/calendar/google/callback
calendarRouter.get('/google/callback', async (req: Request, res: Response) => {
  if (!capabilities.googleCalendarConfigured) {
    res.status(501).send('Google Calendar OAuth is not configured.');
    return;
  }

  const code = String(req.query.code || '');
  const state = String(req.query.state || '');
  if (!code || !state) {
    res.status(400).send('Missing code or state parameter.');
    return;
  }

  try {
    const decoded = JSON.parse(Buffer.from(state, 'base64url').toString('utf8')) as { uid?: string };
    if (!decoded.uid) {
      res.status(400).send('Invalid OAuth state.');
      return;
    }

    const tokenResp = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: env.GOOGLE_CLIENT_ID!,
        client_secret: env.GOOGLE_CLIENT_SECRET!,
        redirect_uri: env.GOOGLE_REDIRECT_URI!,
        grant_type: 'authorization_code',
      }),
    });

    if (!tokenResp.ok) {
      res.status(502).send('Failed to exchange authorization code with Google.');
      return;
    }

    const tokens = (await tokenResp.json()) as {
      access_token: string;
      refresh_token?: string;
      expires_in?: number;
    };

    const userResp = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
      headers: { Authorization: `Bearer ${tokens.access_token}` },
    });
    const userInfo = userResp.ok ? ((await userResp.json()) as { email?: string }) : {};

    const admin = getSupabaseAdmin();
    await admin.from('calendar_integrations').upsert(
      {
        user_id: decoded.uid,
        provider: 'google',
        access_token: tokens.access_token,
        refresh_token: tokens.refresh_token ?? null,
        expires_at: tokens.expires_in
          ? new Date(Date.now() + tokens.expires_in * 1000).toISOString()
          : null,
        calendar_email: userInfo.email ?? null,
      },
      { onConflict: 'user_id,provider' }
    );

    res.send('<html><body style="font-family:sans-serif;background:#09090B;color:#fff;padding:40px;text-align:center;"><h2>Google Calendar connected to KANNA</h2><p>You can close this window and return to the app.</p></body></html>');
  } catch (err) {
    console.error('[Google OAuth callback]', err);
    res.status(500).send('Google Calendar connection failed.');
  }
});

// POST /api/calendar/google/sync
calendarRouter.post('/google/sync', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (!capabilities.googleCalendarConfigured) {
    res.status(501).json({ error: 'Google Calendar OAuth is not configured on the server.' });
    return;
  }

  try {
    const admin = getSupabaseAdmin();
    const { data: integration } = await admin
      .from('calendar_integrations')
      .select('access_token, refresh_token, expires_at')
      .eq('user_id', req.user!.id)
      .eq('provider', 'google')
      .maybeSingle();

    if (!integration) {
      res.status(404).json({ error: 'Google Calendar is not connected for this account.' });
      return;
    }

    const timeMin = new Date().toISOString();
    const timeMax = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    const gResp = await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/primary/events?singleEvents=true&orderBy=startTime&timeMin=${encodeURIComponent(timeMin)}&timeMax=${encodeURIComponent(timeMax)}&maxResults=50`,
      { headers: { Authorization: `Bearer ${integration.access_token}` } }
    );

    if (!gResp.ok) {
      res.status(502).json({ error: 'Google Calendar API rejected the request. Please reconnect.' });
      return;
    }

    const payload = (await gResp.json()) as {
      items?: Array<{
        id: string;
        summary?: string;
        description?: string;
        location?: string;
        start?: { dateTime?: string; date?: string };
        end?: { dateTime?: string; date?: string };
      }>;
    };

    const items = payload.items ?? [];
    let synced = 0;

    for (const ev of items) {
      const startAt = ev.start?.dateTime || (ev.start?.date ? `${ev.start.date}T00:00:00.000Z` : null);
      const endAt = ev.end?.dateTime || (ev.end?.date ? `${ev.end.date}T23:59:59.000Z` : startAt);
      if (!startAt || !endAt) continue;

      const { data: existing } = await req.supabase!
        .from('calendar_events')
        .select('id')
        .eq('user_id', req.user!.id)
        .eq('source', 'google')
        .eq('external_event_id', ev.id)
        .maybeSingle();

      if (existing) {
        await req.supabase!
          .from('calendar_events')
          .update({
            title: ev.summary || 'Google event',
            description: ev.description || '',
            location: ev.location || null,
            start_at: startAt,
            end_at: endAt,
            all_day: Boolean(ev.start?.date && !ev.start?.dateTime),
          })
          .eq('id', existing.id)
          .eq('user_id', req.user!.id);
      } else {
        await req.supabase!.from('calendar_events').insert({
          user_id: req.user!.id,
          title: ev.summary || 'Google event',
          description: ev.description || '',
          location: ev.location || null,
          category: 'work',
          color: '#3B82F6',
          start_at: startAt,
          end_at: endAt,
          all_day: Boolean(ev.start?.date && !ev.start?.dateTime),
          source: 'google',
          external_event_id: ev.id,
        });
      }
      synced += 1;
    }

    res.json({ synced });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Google Calendar sync failed.' });
  }
});
