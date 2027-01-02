import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { AppError } from '../errors.js';
import type { AuthService, SessionInfo } from '../services/authService.js';

export const SESSION_COOKIE = 'taski_session';
// Старое имя cookie принимается, чтобы пользователи не потеряли активные сессии после переименования.
export const LEGACY_SESSION_COOKIE = 'taskey_session';

export function readSessionToken(req: Request): string | null {
  const header = req.headers.cookie;
  if (!header) return null;
  let primary: string | null = null;
  let legacy: string | null = null;
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0) continue;
    const name = part.slice(0, separator).trim();
    if (name !== SESSION_COOKIE && name !== LEGACY_SESSION_COOKIE) continue;
    const value = part.slice(separator + 1).trim();
    let decoded: string | null = null;
    try {
      decoded = decodeURIComponent(value) || null;
    } catch {
      decoded = null;
    }
    if (!decoded) continue;
    if (name === SESSION_COOKIE && !primary) primary = decoded;
    if (name === LEGACY_SESSION_COOKIE && !legacy) legacy = decoded;
  }
  return primary ?? legacy;
}

export interface AuthContext extends SessionInfo {}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

export function createRequireAuth(authService: AuthService): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    const token = readSessionToken(req);
    if (!token) {
      next(new AppError(401, 'UNAUTHENTICATED', 'Требуется вход в аккаунт'));
      return;
    }
    const session = authService.getSession(token);
    if (!session) {
      next(new AppError(401, 'UNAUTHENTICATED', 'Сессия истекла. Войдите в аккаунт снова'));
      return;
    }
    req.auth = session;
    next();
  };
}
