import { Router } from 'express';
import type { Response } from 'express';
import {
  LEGACY_SESSION_COOKIE,
  SESSION_COOKIE,
  createRequireAuth,
  readSessionToken,
} from '../middleware/auth.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import type { Mailer } from '../mailer.js';
import type { AuthService } from '../services/authService.js';
import {
  forgotPasswordSchema,
  loginSchema,
  parseInput,
  registerSchema,
  resetPasswordSchema,
} from '../validation.js';

export interface AuthRouterDeps {
  authService: AuthService;
  mailer: Mailer | null;
  nodeEnv: string;
  appUrl: string;
  cookieSecure: boolean;
}

function setSessionCookie(res: Response, token: string, expiresAt: string, secure: boolean): void {
  const maxAge = Math.max(0, new Date(expiresAt).getTime() - Date.now());
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure,
    path: '/',
    maxAge,
  });
}

function clearSessionCookie(res: Response, secure: boolean): void {
  for (const name of [SESSION_COOKIE, LEGACY_SESSION_COOKIE]) {
    res.clearCookie(name, {
      httpOnly: true,
      sameSite: 'lax',
      secure,
      path: '/',
    });
  }
}

export function createAuthRouter(deps: AuthRouterDeps): Router {
  const { authService, mailer, nodeEnv, appUrl, cookieSecure } = deps;
  const router = Router();
  const requireAuth = createRequireAuth(authService);

  const registerLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 30,
    keyFn: (req) => `register:${req.ip ?? 'unknown'}`,
  });
  const loginLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 40,
    keyFn: (req) => `login:${req.ip ?? 'unknown'}`,
  });
  const forgotLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 15,
    keyFn: (req) => `forgot:${req.ip ?? 'unknown'}`,
  });
  const resetLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 30,
    keyFn: (req) => `reset:${req.ip ?? 'unknown'}`,
  });

  router.post('/register', registerLimiter, async (req, res) => {
    const input = parseInput(registerSchema, req.body);
    const user = await authService.register(input.email, input.password);
    const session = authService.createSession(user.id);
    setSessionCookie(res, session.token, session.expiresAt, cookieSecure);
    res.status(201).json({ user });
  });

  router.post('/login', loginLimiter, async (req, res) => {
    const input = parseInput(loginSchema, req.body);
    const user = await authService.verifyCredentials(input.email, input.password);
    if (!user) {
      res.status(401).json({
        error: { code: 'INVALID_CREDENTIALS', message: 'Неверный email или пароль' },
      });
      return;
    }
    const session = authService.createSession(user.id);
    setSessionCookie(res, session.token, session.expiresAt, cookieSecure);
    res.json({ user });
  });

  router.get('/me', requireAuth, (req, res) => {
    res.json({ user: req.auth!.user });
  });

  router.post('/logout', (req, res) => {
    const token = readSessionToken(req);
    if (token) authService.deleteSessionByToken(token);
    clearSessionCookie(res, cookieSecure);
    res.status(204).end();
  });

  router.post('/forgot-password', forgotLimiter, async (req, res) => {
    const input = parseInput(forgotPasswordSchema, req.body);
    const issued = await authService.issuePasswordReset(input.email);
    const message =
      'Если аккаунт с таким email существует, мы отправили на него ссылку для сброса пароля.';
    let devResetPath: string | undefined;
    if (issued) {
      if (mailer) {
        const resetUrl = `${appUrl}/reset-password?token=${encodeURIComponent(issued.token)}`;
        try {
          await mailer.sendPasswordReset(issued.user.email, resetUrl);
        } catch (error) {
          console.error('Не удалось отправить письмо для сброса пароля:', error);
        }
      } else if (nodeEnv !== 'production') {
        devResetPath = `/reset-password?token=${encodeURIComponent(issued.token)}`;
      }
    }
    res.json({ message, ...(devResetPath ? { devResetPath } : {}) });
  });

  router.post('/reset-password', resetLimiter, async (req, res) => {
    const input = parseInput(resetPasswordSchema, req.body);
    await authService.resetPassword(input.token, input.password);
    // После сброса все сессии завершены; на всякий случай очищаем cookie текущего браузера.
    clearSessionCookie(res, cookieSecure);
    res.json({ message: 'Пароль изменён. Теперь войдите с новым паролем.' });
  });

  return router;
}
