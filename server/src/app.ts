import { existsSync } from 'node:fs';
import { join, sep } from 'node:path';
import express from 'express';
import type { Express } from 'express';
import helmet from 'helmet';
import { CryptoService } from './crypto.js';
import { createDatabase } from './db/index.js';
import type { Db } from './db/index.js';
import type { Mailer } from './mailer.js';
import { errorHandler, apiNotFound } from './middleware/error.js';
import { createOriginGuard } from './middleware/origin.js';
import { createListsRouter } from './routes/listRoutes.js';
import { createAuthRouter } from './routes/authRoutes.js';
import { createInviteRouter } from './routes/inviteRoutes.js';
import { AuthService } from './services/authService.js';
import { ListService } from './services/listService.js';
import { TaskService } from './services/taskService.js';

export interface CreateAppOptions {
  dbPath: string;
  appSecret: string;
  nodeEnv?: string;
  appUrl?: string;
  cookieSecure?: boolean;
  trustProxy?: boolean;
  mailer?: Mailer | null;
  staticDir?: string | null;
}

export interface AppInstance {
  app: Express;
  db: Db;
  close: () => void;
}

export function createApp(options: CreateAppOptions): AppInstance {
  const nodeEnv = options.nodeEnv ?? 'development';
  const isProduction = nodeEnv === 'production';
  const appUrl = (options.appUrl ?? 'http://localhost:5173').replace(/\/+$/, '');
  const trustProxy = options.trustProxy ?? false;

  const db = createDatabase(options.dbPath);
  const crypto = new CryptoService(options.appSecret);
  const authService = new AuthService(db);
  const listService = new ListService(db, crypto);
  const taskService = new TaskService(db);

  const app = express();
  app.disable('x-powered-by');
  if (trustProxy) app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: isProduction
        ? {
            directives: {
              defaultSrc: ["'self'"],
              baseUri: ["'self'"],
              fontSrc: ["'self'", 'data:'],
              formAction: ["'self'"],
              frameAncestors: ["'none'"],
              imgSrc: ["'self'", 'data:'],
              objectSrc: ["'none'"],
              scriptSrc: ["'self'"],
              scriptSrcAttr: ["'none'"],
              styleSrc: ["'self'", "'unsafe-inline'"],
              connectSrc: ["'self'"],
              upgradeInsecureRequests: null,
            },
          }
        : false,
      crossOriginEmbedderPolicy: false,
    }),
  );

  // API-ответы содержат приватные данные и никогда не должны кешироваться.
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.use('/api', createOriginGuard(appUrl));
  app.use('/api', express.json({ limit: '64kb' }));

  app.get('/api/health', (_req, res) => {
    try {
      db.prepare('SELECT 1 AS ok').get();
      res.json({ status: 'ok' });
    } catch {
      res.status(503).json({ status: 'unavailable' });
    }
  });

  app.use(
    '/api/auth',
    createAuthRouter({
      authService,
      mailer: options.mailer ?? null,
      nodeEnv,
      appUrl,
      cookieSecure: options.cookieSecure ?? false,
    }),
  );
  app.use('/api/lists', createListsRouter({ authService, listService, taskService }));
  app.use('/api/invites', createInviteRouter({ authService, listService, taskService }));
  app.use('/api', apiNotFound);

  const staticDir = options.staticDir ?? null;
  const indexHtml = staticDir ? join(staticDir, 'index.html') : null;
  if (staticDir && indexHtml && existsSync(indexHtml)) {
    app.use(
      express.static(staticDir, {
        index: false,
        setHeaders(res, filePath) {
          if (filePath.endsWith('index.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          } else if (filePath.includes(`${sep}assets${sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      }),
    );
    app.get('/{*splat}', (req, res, next) => {
      if (
        req.path.startsWith('/api') ||
        req.path.startsWith('/assets/') ||
        req.path.includes('.')
      ) {
        next();
        return;
      }
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(indexHtml);
    });
  }

  app.use(errorHandler);

  return {
    app,
    db,
    close: () => db.close(),
  };
}
