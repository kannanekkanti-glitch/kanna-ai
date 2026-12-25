import { Request, Response, NextFunction } from 'express';
import { SupabaseClient, User } from '@supabase/supabase-js';
import { createUserSupabaseClient } from '../lib/clients';

export interface AuthenticatedRequest extends Request {
  user?: User;
  accessToken?: string;
  supabase?: SupabaseClient;
}

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Missing or invalid Authorization header.' });
      return;
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      res.status(401).json({ error: 'Empty bearer token.' });
      return;
    }

    const supabase = createUserSupabaseClient(token);
    const { data, error } = await supabase.auth.getUser(token);

    if (error || !data.user) {
      res.status(401).json({ error: 'Invalid or expired session token.' });
      return;
    }

    req.user = data.user;
    req.accessToken = token;
    req.supabase = supabase;
    next();
  } catch (err: unknown) {
    const statusCode = (err as { statusCode?: number })?.statusCode ?? 500;
    const message = err instanceof Error ? err.message : 'Authentication error.';
    res.status(statusCode).json({ error: message });
  }
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  const statusCode = (err as { statusCode?: number })?.statusCode ?? 500;
  const message = err instanceof Error ? err.message : 'Internal server error.';
  if (statusCode >= 500) {
    console.error('[KANNA API Error]', err);
  }
  if (!res.headersSent) {
    res.status(statusCode).json({ error: message });
  }
}
