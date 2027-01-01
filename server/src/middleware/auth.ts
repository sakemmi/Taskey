import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { AppError } from '../errors.js';
import type { AuthService, SessionInfo } from '../services/authService.js';

export const SESSION_COOKIE = 'taskey_session';

export function readSessionToken(req: Request): string | null {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0) continue;
    const name = part.slice(0, separator).trim();
    if (name !== SESSION_COOKIE) continue;
    const value = part.slice(separator + 1).trim();
    try {
      return decodeURIComponent(value) || null;
    } catch {
      return null;
    }
  }
  return null;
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
