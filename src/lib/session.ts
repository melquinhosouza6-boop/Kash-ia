import crypto from 'node:crypto';

const SESSION_TOKEN_PREFIX = 'kash_v1.';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 dias

function resolveSessionSecret(): string {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16) {
    return process.env.SESSION_SECRET.trim();
  }
  const runtimeSeed = [
    process.env.SQL_PASSWORD,
    process.env.SQL_ADMIN_PASSWORD,
    process.env.SQL_HOST,
    process.env.SQL_DB_NAME,
    process.env.GEMINI_API_KEY,
  ]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .join('|');

  if (runtimeSeed.length >= 16) {
    return crypto
      .createHmac('sha256', 'kash-ia-session-signing-v1')
      .update(runtimeSeed)
      .digest('hex');
  }

  return crypto.randomBytes(32).toString('hex');
}

const SESSION_SECRET = resolveSessionSecret();

export interface SessionTokenPayload {
  uid: string;
  email: string;
  displayName: string;
  exp: number;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;

  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function signSessionToken(payload: {
  uid: string;
  email: string;
  displayName: string;
}): string {
  const body: SessionTokenPayload = {
    uid: payload.uid,
    email: payload.email,
    displayName: payload.displayName,
    exp: Date.now() + SESSION_TTL_MS,
  };
  const encodedBody = Buffer.from(JSON.stringify(body), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encodedBody)
    .digest('base64url');
  return `${SESSION_TOKEN_PREFIX}${encodedBody}.${signature}`;
}

export function verifySessionToken(token: string): SessionTokenPayload | null {
  if (!token.startsWith(SESSION_TOKEN_PREFIX)) return null;
  const rest = token.slice(SESSION_TOKEN_PREFIX.length);
  const dotIdx = rest.indexOf('.');
  if (dotIdx <= 0) return null;

  const encodedBody = rest.slice(0, dotIdx);
  const providedSig = rest.slice(dotIdx + 1);
  if (!encodedBody || !providedSig) return null;

  try {
    const expectedSig = crypto
      .createHmac('sha256', SESSION_SECRET)
      .update(encodedBody)
      .digest('base64url');
    const a = Buffer.from(providedSig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return null;
    }

    const parsed = JSON.parse(
      Buffer.from(encodedBody, 'base64url').toString('utf8')
    ) as Partial<SessionTokenPayload>;

    if (
      !parsed ||
      typeof parsed.uid !== 'string' ||
      typeof parsed.email !== 'string' ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= Date.now()
    ) {
      return null;
    }

    return {
      uid: parsed.uid,
      email: parsed.email,
      displayName: typeof parsed.displayName === 'string' ? parsed.displayName : 'Usuário',
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

const ENCRYPTION_KEY = crypto
  .createHash('sha256')
  .update(`kash-secrets:${SESSION_SECRET}`)
  .digest();

export function encryptSecretJson(obj: Record<string, string>): string {
  const entries = Object.entries(obj).filter(([k, v]) => k.trim() && v !== undefined);
  if (!entries.length) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', ENCRYPTION_KEY, iv);
  const payload = JSON.stringify(Object.fromEntries(entries));
  const encrypted = Buffer.concat([cipher.update(payload, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decryptSecretJson(stored: string): Record<string, string> {
  if (!stored || !stored.includes('.')) return {};
  const parts = stored.split('.');
  if (parts.length !== 3) return {};
  try {
    const iv = Buffer.from(parts[0], 'base64url');
    const tag = Buffer.from(parts[1], 'base64url');
    const data = Buffer.from(parts[2], 'base64url');
    const decipher = crypto.createDecipheriv('aes-256-gcm', ENCRYPTION_KEY, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(decrypted) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'string') out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}
