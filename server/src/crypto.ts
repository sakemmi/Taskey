import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  hkdfSync,
  randomBytes,
  randomUUID,
  scrypt as scryptCallback,
  scryptSync,
  timingSafeEqual,
} from 'node:crypto';
import type { ScryptOptions } from 'node:crypto';

const SCRYPT_N = 32768;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;
const SCRYPT_MAXMEM = 64 * 1024 * 1024;

function scryptAsync(
  password: string,
  salt: Buffer,
  keylen: number,
  options: ScryptOptions,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, keylen, options, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

function formatPasswordHash(salt: Buffer, derived: Buffer): string {
  return [
    'scrypt',
    SCRYPT_N,
    SCRYPT_R,
    SCRYPT_P,
    salt.toString('base64'),
    derived.toString('base64'),
  ].join('$');
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = await scryptAsync(password, salt, SCRYPT_KEYLEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: SCRYPT_MAXMEM,
  });
  return formatPasswordHash(salt, derived);
}

/**
 * Проверяет пароль по сохранённому scrypt-хешу.
 * Любая ошибка формата трактуется как неверный пароль.
 */
export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  try {
    const parts = storedHash.split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
    const N = Number(parts[1]);
    const r = Number(parts[2]);
    const p = Number(parts[3]);
    if (
      !Number.isInteger(N) ||
      !Number.isInteger(r) ||
      !Number.isInteger(p) ||
      N < 2 ||
      N > 131072 ||
      (N & (N - 1)) !== 0 ||
      r < 1 ||
      r > 16 ||
      p < 1 ||
      p > 4
    ) {
      return false;
    }
    const salt = Buffer.from(parts[4], 'base64');
    const expected = Buffer.from(parts[5], 'base64');
    if (salt.length < 8 || expected.length < 16) return false;
    const actual = await scryptAsync(password, salt, expected.length, {
      N,
      r,
      p,
      maxmem: 128 * N * r + 16 * 1024 * 1024,
    });
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

// Хеш-пустышка для выравнивания времени ответа при входе с несуществующим email.
const DUMMY_SALT = randomBytes(16);
const DUMMY_PASSWORD_HASH = formatPasswordHash(
  DUMMY_SALT,
  scryptSync('taskey-dummy-password-9f3a', DUMMY_SALT, SCRYPT_KEYLEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: SCRYPT_MAXMEM,
  }),
);

export async function verifyDummyPassword(password: string): Promise<void> {
  await verifyPassword(password, DUMMY_PASSWORD_HASH);
}

export function generateId(): string {
  return randomUUID();
}

export function generateOpaqueToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export type AccessKeyKind = 'parent' | 'share';

/**
 * Генерирует 256-битный ключ: pk_… (Parent Key) или sk_… (Share Key).
 * Префикс нужен только для выбора колонки поиска и не уменьшает энтропию.
 */
export function generateAccessKey(kind: AccessKeyKind): string {
  const prefix = kind === 'parent' ? 'pk' : 'sk';
  return `${prefix}_${randomBytes(32).toString('base64url')}`;
}

function deriveKey(secret: Buffer, info: string): Buffer {
  return Buffer.from(
    hkdfSync('sha256', secret, Buffer.from('taskey:v1:app-secret'), Buffer.from(info), 32),
  );
}

/**
 * Криптография приложения:
 *  - HMAC-SHA-256 (pepper) для поиска ключей доступа по отпечатку;
 *  - AES-256-GCM для шифрованной копии ключа, которую видит только владелец;
 *  - отдельный производный ключ для каждого назначения (domain separation).
 */
export class CryptoService {
  private readonly keyPepper: Buffer;
  private readonly keyEncryptionKey: Buffer;

  constructor(appSecret: string) {
    if (Buffer.byteLength(appSecret, 'utf8') < 32) {
      throw new Error('APP_SECRET must contain at least 32 bytes');
    }
    const root = Buffer.from(appSecret, 'utf8');
    this.keyPepper = deriveKey(root, 'access-key-lookup-pepper');
    this.keyEncryptionKey = deriveKey(root, 'access-key-encryption');
  }

  hashAccessKey(key: string): string {
    return createHmac('sha256', this.keyPepper).update(key, 'utf8').digest('hex');
  }

  encryptAccessKey(plainKey: string, aad: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.keyEncryptionKey, iv);
    cipher.setAAD(Buffer.from(aad, 'utf8'));
    const ciphertext = Buffer.concat([cipher.update(plainKey, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return [
      'v1',
      iv.toString('base64url'),
      tag.toString('base64url'),
      ciphertext.toString('base64url'),
    ].join('.');
  }

  decryptAccessKey(payload: string, aad: string): string {
    const parts = payload.split('.');
    if (parts.length !== 4 || parts[0] !== 'v1') {
      throw new Error('Unsupported encrypted key format');
    }
    const iv = Buffer.from(parts[1], 'base64url');
    const tag = Buffer.from(parts[2], 'base64url');
    const ciphertext = Buffer.from(parts[3], 'base64url');
    if (iv.length !== 12 || tag.length !== 16 || ciphertext.length === 0) {
      throw new Error('Malformed encrypted key');
    }
    const decipher = createDecipheriv('aes-256-gcm', this.keyEncryptionKey, iv);
    decipher.setAAD(Buffer.from(aad, 'utf8'));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  }
}
