import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import type { SmtpOptions } from './mailer.js';

export interface AppConfig {
  nodeEnv: string;
  port: number;
  host: string;
  dbPath: string;
  appSecret: string;
  appUrl: string;
  cookieSecure: boolean;
  trustProxy: boolean;
  smtp: SmtpOptions | null;
}

function parseBoolean(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value.trim() === '') return fallback;
  return value.trim().toLowerCase() === 'true';
}

function resolveAppSecret(env: NodeJS.ProcessEnv, dataDir: string): string {
  const fromEnv = env.APP_SECRET?.trim();
  if (fromEnv) {
    if (Buffer.byteLength(fromEnv, 'utf8') < 32) {
      throw new Error('APP_SECRET должен содержать минимум 32 символа (лучше 48+ случайных байт)');
    }
    return fromEnv;
  }
  mkdirSync(dataDir, { recursive: true });
  const secretPath = join(dataDir, '.app-secret');
  if (existsSync(secretPath)) {
    const existing = readFileSync(secretPath, 'utf8').trim();
    if (Buffer.byteLength(existing, 'utf8') >= 32) return existing;
    throw new Error(`Файл ${secretPath} повреждён: секрет слишком короткий`);
  }
  const generated = randomBytes(48).toString('base64url');
  try {
    writeFileSync(secretPath, `${generated}\n`, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
  } catch (error) {
    // Другой процесс мог успеть создать файл параллельно.
    if (existsSync(secretPath)) return readFileSync(secretPath, 'utf8').trim();
    throw error;
  }
  console.warn(
    'APP_SECRET не задан: сгенерирован постоянный секрет в data/.app-secret. ' +
      'Для production задайте APP_SECRET через переменные окружения.',
  );
  return generated;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const nodeEnv = env.NODE_ENV?.trim() || 'development';
  const port = Number(env.PORT?.trim() || 4000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT должен быть целым числом от 1 до 65535');
  }
  const host = env.HOST?.trim() || '127.0.0.1';
  const rawDbPath = env.DB_PATH?.trim() || './data/todo.db';
  const dbPath = rawDbPath === ':memory:' ? ':memory:' : resolve(process.cwd(), rawDbPath);
  const dataDir = isAbsolute(dbPath) ? dirname(dbPath) : resolve(process.cwd(), 'data');
  const appUrl = (env.APP_URL?.trim() || 'http://localhost:5173').replace(/\/+$/, '');
  const appSecret = resolveAppSecret(env, dataDir);
  const cookieSecure = parseBoolean(env.COOKIE_SECURE, appUrl.startsWith('https://'));
  const trustProxy = parseBoolean(env.TRUST_PROXY, false);

  let smtp: SmtpOptions | null = null;
  const smtpHost = env.SMTP_HOST?.trim();
  if (smtpHost) {
    const smtpPort = Number(env.SMTP_PORT?.trim() || 587);
    if (!Number.isInteger(smtpPort) || smtpPort < 1 || smtpPort > 65535) {
      throw new Error('SMTP_PORT должен быть целым числом от 1 до 65535');
    }
    smtp = {
      host: smtpHost,
      port: smtpPort,
      secure: parseBoolean(env.SMTP_SECURE, smtpPort === 465),
      user: env.SMTP_USER?.trim() || undefined,
      pass: env.SMTP_PASS || undefined,
      from: env.SMTP_FROM?.trim() || 'Taskey <no-reply@taskey.local>',
    };
  }

  return {
    nodeEnv,
    port,
    host,
    dbPath,
    appSecret,
    appUrl,
    cookieSecure,
    trustProxy,
    smtp,
  };
}
