import {
  generateId,
  generateOpaqueToken,
  hashPassword,
  hashSessionToken,
  verifyDummyPassword,
  verifyPassword,
} from '../crypto.js';
import { withTransaction } from '../db/index.js';
import type { Db } from '../db/index.js';
import { AppError } from '../errors.js';

export interface PublicUser {
  id: string;
  email: string;
  createdAt: string;
}

export interface SessionInfo {
  sessionId: string;
  tokenHash: string;
  user: PublicUser;
}

interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  created_at: string;
}

interface SessionRow {
  session_id: string;
  expires_at: string;
  user_id: string;
  email: string;
  created_at: string;
}

interface ResetTokenRow {
  id: string;
  user_id: string;
  expires_at: string;
  used_at: string | null;
}

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const RESET_TTL_MS = 30 * 60 * 1000;

export class AuthService {
  constructor(private readonly db: Db) {}

  private toPublicUser(row: Pick<UserRow, 'id' | 'email' | 'created_at'>): PublicUser {
    return { id: row.id, email: row.email, createdAt: row.created_at };
  }

  async register(email: string, password: string): Promise<PublicUser> {
    const existing = this.db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) {
      throw new AppError(409, 'EMAIL_TAKEN', 'Аккаунт с таким email уже существует');
    }
    const id = generateId();
    const now = new Date().toISOString();
    const passwordHash = await hashPassword(password);
    try {
      this.db
        .prepare('INSERT INTO users (id, email, password_hash, created_at) VALUES (?, ?, ?, ?)')
        .run(id, email, passwordHash, now);
    } catch (error) {
      if (error instanceof Error && error.message.includes('UNIQUE constraint failed')) {
        throw new AppError(409, 'EMAIL_TAKEN', 'Аккаунт с таким email уже существует');
      }
      throw error;
    }
    return { id, email, createdAt: now };
  }

  async verifyCredentials(email: string, password: string): Promise<PublicUser | null> {
    const row = this.db
      .prepare('SELECT id, email, password_hash, created_at FROM users WHERE email = ?')
      .get(email) as unknown as UserRow | undefined;
    if (!row) {
      // Не раскрываем существование аккаунта по времени ответа.
      await verifyDummyPassword(password);
      return null;
    }
    const valid = await verifyPassword(password, row.password_hash);
    return valid ? this.toPublicUser(row) : null;
  }

  createSession(userId: string): { token: string; expiresAt: string } {
    const token = generateOpaqueToken();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + SESSION_TTL_MS).toISOString();
    this.db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now.toISOString());
    this.db
      .prepare(
        'INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)',
      )
      .run(generateId(), userId, hashSessionToken(token), expiresAt, now.toISOString());
    return { token, expiresAt };
  }

  getSession(token: string): SessionInfo | null {
    if (!token || token.length > 500) return null;
    const tokenHash = hashSessionToken(token);
    const row = this.db
      .prepare(
        `SELECT s.id AS session_id, s.expires_at, u.id AS user_id, u.email, u.created_at
         FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ?`,
      )
      .get(tokenHash) as unknown as SessionRow | undefined;
    if (!row) return null;
    if (row.expires_at <= new Date().toISOString()) {
      this.db.prepare('DELETE FROM sessions WHERE id = ?').run(row.session_id);
      return null;
    }
    return {
      sessionId: row.session_id,
      tokenHash,
      user: { id: row.user_id, email: row.email, createdAt: row.created_at },
    };
  }

  deleteSessionByToken(token: string): void {
    if (!token) return;
    this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashSessionToken(token));
  }

  deleteAllSessions(userId: string): void {
    this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  }

  async issuePasswordReset(email: string): Promise<{ user: PublicUser; token: string } | null> {
    const row = this.db
      .prepare('SELECT id, email, password_hash, created_at FROM users WHERE email = ?')
      .get(email) as unknown as UserRow | undefined;
    if (!row) return null;
    const token = generateOpaqueToken();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + RESET_TTL_MS).toISOString();
    withTransaction(this.db, () => {
      // Новая заявка делает предыдущие ссылки недействительными.
      this.db.prepare('DELETE FROM password_reset_tokens WHERE user_id = ?').run(row.id);
      this.db
        .prepare(
          `INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, used_at, created_at)
           VALUES (?, ?, ?, ?, NULL, ?)`,
        )
        .run(generateId(), row.id, hashSessionToken(token), expiresAt, now.toISOString());
    });
    return { user: this.toPublicUser(row), token };
  }

  async resetPassword(token: string, newPassword: string): Promise<void> {
    const tokenHash = hashSessionToken(token);
    const checkToken = (): ResetTokenRow => {
      const row = this.db
        .prepare(
          'SELECT id, user_id, expires_at, used_at FROM password_reset_tokens WHERE token_hash = ?',
        )
        .get(tokenHash) as unknown as ResetTokenRow | undefined;
      if (!row || row.used_at || row.expires_at <= new Date().toISOString()) {
        throw new AppError(
          400,
          'INVALID_RESET_TOKEN',
          'Ссылка для сброса пароля недействительна или истекла. Запросите новую.',
        );
      }
      return row;
    };
    checkToken();
    const passwordHash = await hashPassword(newPassword);
    withTransaction(this.db, () => {
      // Повторная проверка внутри транзакции защищает от одновременного использования токена.
      const row = checkToken();
      const now = new Date().toISOString();
      this.db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(passwordHash, row.user_id);
      this.db.prepare('UPDATE password_reset_tokens SET used_at = ? WHERE id = ?').run(now, row.id);
      this.db.prepare('DELETE FROM password_reset_tokens WHERE user_id = ?').run(row.user_id);
      // Смена пароля завершает все активные сессии аккаунта.
      this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(row.user_id);
    });
  }
}
