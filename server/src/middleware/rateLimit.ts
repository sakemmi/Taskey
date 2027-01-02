import type { Request, RequestHandler } from 'express';
import { AppError } from '../errors.js';

interface RateLimiterOptions {
  windowMs: number;
  max: number;
  keyFn?: (req: Request) => string;
}

interface Bucket {
  count: number;
  resetAt: number;
}

/**
 * Простой ограничитель частоты запросов в памяти процесса.
 * Защищает вход, регистрацию, восстановление пароля и подбор ссылок-приглашений.
 */
export function createRateLimiter(options: RateLimiterOptions): RequestHandler {
  const buckets = new Map<string, Bucket>();
  return (req, _res, next) => {
    const now = Date.now();
    const key = options.keyFn?.(req) ?? req.ip ?? 'unknown';
    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + options.windowMs };
      buckets.set(key, bucket);
    }
    bucket.count += 1;
    if (bucket.count > options.max) {
      const retryAfter = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      throw new AppError(
        429,
        'RATE_LIMITED',
        `Слишком много попыток. Повторите через ${retryAfter} сек.`,
      );
    }
    if (buckets.size > 10000) {
      for (const [bucketKey, value] of buckets) {
        if (value.resetAt <= now) buckets.delete(bucketKey);
      }
    }
    next();
  };
}
