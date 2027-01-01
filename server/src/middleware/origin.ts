import type { RequestHandler } from 'express';
import { AppError } from '../errors.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Дополнительная CSRF-защита поверх SameSite=Lax cookie:
 * изменяющие запросы с заголовком Origin должны приходить с того же хоста.
 */
export function createOriginGuard(appUrl: string): RequestHandler {
  let appHost: string | null = null;
  try {
    appHost = new URL(appUrl).host.toLowerCase();
  } catch {
    appHost = null;
  }
  return (req, _res, next) => {
    if (SAFE_METHODS.has(req.method)) {
      next();
      return;
    }
    const origin = req.headers.origin;
    if (!origin) {
      // Non-browser клиенты без Origin не используют ambient cookie-аутентификацию.
      next();
      return;
    }
    let originHost: string | null = null;
    try {
      originHost = origin === 'null' ? null : new URL(origin).host.toLowerCase();
    } catch {
      originHost = null;
    }
    const allowed = new Set<string>();
    const requestHost = req.get('host');
    if (requestHost) allowed.add(requestHost.toLowerCase());
    if (appHost) allowed.add(appHost);
    if (!originHost || !allowed.has(originHost)) {
      next(new AppError(403, 'ORIGIN_MISMATCH', 'Запрос отклонён: несовпадение Origin'));
      return;
    }
    next();
  };
}
