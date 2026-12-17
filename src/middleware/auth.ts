import type { Request, Response, NextFunction } from 'express';
import { eq } from 'drizzle-orm';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';
import { verifySessionToken } from '../lib/session.ts';
import { db } from '../db/index.ts';
import { DEFAULT_USER_PREFERENCES, users } from '../db/schema.ts';

export type DbUser = typeof users.$inferSelect;

export interface AuthRequest extends Request {
  firebaseUser?: DecodedIdToken;
  dbUser?: DbUser;
}

const USER_CACHE_TTL_MS = 20_000;
const userCache = new Map<string, { user: DbUser; expiresAt: number }>();

export function invalidateUserCache(uid: string) {
  userCache.delete(uid);
}

export async function getUserByUid(uid: string): Promise<DbUser | null> {
  const cached = userCache.get(uid);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.user;
  }

  const [user] = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
  if (!user) return null;

  userCache.set(uid, {
    user,
    expiresAt: Date.now() + USER_CACHE_TTL_MS,
  });
  return user;
}

export async function getOrCreateUser(decoded: DecodedIdToken): Promise<DbUser> {
  const cached = userCache.get(decoded.uid);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.user;
  }

  const email = decoded.email || `${decoded.uid}@user.local`;
  const fallbackName = decoded.name || email.split('@')[0] || 'Usuário KASH';
  const fallbackAvatar = decoded.picture || '';

  const [user] = await db
    .insert(users)
    .values({
      uid: decoded.uid,
      email,
      displayName: fallbackName,
      avatarUrl: fallbackAvatar,
      preferences: DEFAULT_USER_PREFERENCES,
    })
    .onConflictDoUpdate({
      target: users.uid,
      set: {
        email,
        updatedAt: new Date(),
      },
    })
    .returning();

  userCache.set(decoded.uid, {
    user,
    expiresAt: Date.now() + USER_CACHE_TTL_MS,
  });

  return user;
}

export async function authenticateBearerToken(token: string): Promise<DbUser | null> {
  const trimmed = token.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('kash_v1.')) {
    const payload = verifySessionToken(trimmed);
    if (!payload) return null;
    return await getUserByUid(payload.uid);
  }

  const decodedToken = await adminAuth.verifyIdToken(trimmed);
  return await getOrCreateUser(decodedToken);
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      error: 'Não autorizado. Faça login para acessar o KASH IA.',
    });
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return res.status(401).json({
      error: 'Token de autenticação ausente.',
    });
  }

  // First check APK/Email-Password custom session token
  if (token.startsWith('kash_v1.')) {
    const payload = verifySessionToken(token);
    if (!payload) {
      return res.status(401).json({
        error: 'Sessão expirada ou inválida. Entre novamente.',
      });
    }
    try {
      const dbUser = await getUserByUid(payload.uid);
      if (!dbUser) {
        return res.status(401).json({
          error: 'Conta não encontrada. Entre novamente.',
        });
      }
      req.dbUser = dbUser;
      return next();
    } catch (error) {
      console.error('Erro ao validar sessão:', error);
      return res.status(500).json({ error: 'Erro interno de autenticação.' });
    }
  }

  try {
    const decodedToken = await adminAuth.verifyIdToken(token);
    req.firebaseUser = decodedToken;
    req.dbUser = await getOrCreateUser(decodedToken);
    next();
  } catch (error) {
    console.error('Erro ao verificar token Firebase:', error);
    return res.status(401).json({
      error: 'Sessão expirada ou inválida. Entre novamente.',
    });
  }
};

const DEFAULT_OWNER_EMAIL = 'melquinhofiuza@gmail.com';

export function getAdminEmailAllowlist(): Set<string> {
  const raw = process.env.ADMIN_EMAILS?.trim();
  const emails = raw
    ? raw
        .split(',')
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean)
    : [DEFAULT_OWNER_EMAIL];
  return new Set(emails);
}

export function isAdminUser(user?: DbUser | null): boolean {
  if (!user) return false;
  if (user.role === 'admin' || user.role === 'owner') return true;
  const allowlist = getAdminEmailAllowlist();
  return allowlist.has((user.email || '').trim().toLowerCase());
}

export const requireAdmin = (req: AuthRequest, res: Response, next: NextFunction) => {
  if (!req.dbUser) {
    return res.status(401).json({ error: 'Não autorizado.' });
  }
  if (!isAdminUser(req.dbUser)) {
    return res.status(403).json({
      error: 'Acesso restrito ao proprietário e administradores autorizados.',
    });
  }
  next();
};

