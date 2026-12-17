import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

const TRANSIENT_PG_CODES = new Set([
  'ECONNRESET',
  'EPIPE',
  'ETIMEDOUT',
  'ECONNREFUSED',
  'ECONNABORTED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
  '57P01',
  '57P02',
  '57P03',
  '53300',
  '08000',
  '08001',
  '08003',
  '08004',
  '08006',
  '08P01',
]);

export function isTransientPgError(err: unknown, seen = new Set<unknown>()): boolean {
  if (!err || typeof err !== 'object' || seen.has(err)) return false;
  seen.add(err);

  const record = err as {
    code?: unknown;
    message?: unknown;
    cause?: unknown;
    errors?: unknown;
  };

  const code = typeof record.code === 'string' ? record.code.toUpperCase() : '';
  if (code && TRANSIENT_PG_CODES.has(code)) return true;

  const message =
    typeof record.message === 'string' ? record.message.toLowerCase() : '';
  if (
    message.includes('connection terminated') ||
    message.includes('connection ended') ||
    message.includes('client has encountered a connection error') ||
    message.includes('not queryable') ||
    message.includes('connection reset') ||
    message.includes('socket hang up') ||
    message.includes('timeout exceeded when trying to connect') ||
    message.includes('connection timeout') ||
    message.includes('terminating connection due to administrator command') ||
    message.includes('the database system is starting up') ||
    message.includes('the database system is shutting down') ||
    message.includes('recovery mode') ||
    message.includes('sorry, too many clients') ||
    message.includes('remaining connection slots') ||
    message.includes('econnrefused') ||
    message.includes('etimedout') ||
    message.includes('econnreset') ||
    message.includes('enotfound') ||
    message.includes('eai_again')
  ) {
    return true;
  }

  if (Array.isArray(record.errors)) {
    for (const inner of record.errors) {
      if (isTransientPgError(inner, seen)) return true;
    }
  }

  if (record.cause && record.cause !== err) {
    return isTransientPgError(record.cause, seen);
  }
  return false;
}

export const createPool = () => {
  if (!global._postgresPool) {
    const rawDatabaseUrl = process.env.DATABASE_URL?.trim();
    const databaseUrl =
      rawDatabaseUrl && /^postgres(?:ql)?:\/\//i.test(rawDatabaseUrl)
        ? rawDatabaseUrl
        : undefined;
    const useSsl =
      Boolean(databaseUrl) &&
      !/localhost|127\.0\.0\.1|sslmode=disable|host=\//i.test(databaseUrl || '');

    const poolInstance = new Pool(
      databaseUrl
        ? {
            connectionString: databaseUrl,
            ssl: useSsl ? { rejectUnauthorized: false } : undefined,
            max: 10,
            connectionTimeoutMillis: 15000,
            idleTimeoutMillis: 10000,
            allowExitOnIdle: true,
            keepAlive: true,
            keepAliveInitialDelayMillis: 5000,
          }
        : {
            host: process.env.SQL_HOST,
            user: process.env.SQL_USER,
            password: process.env.SQL_PASSWORD,
            database: process.env.SQL_DB_NAME,
            max: 10,
            connectionTimeoutMillis: 15000,
            idleTimeoutMillis: 10000,
            allowExitOnIdle: true,
            keepAlive: true,
            keepAliveInitialDelayMillis: 5000,
          }
    );

    poolInstance.on('error', (err) => {
      const msg = err instanceof Error ? err.message : String(err);
      if (isTransientPgError(err)) {
        // pg.Pool automatically discards terminated idle clients and opens a fresh one on next query
        console.warn(`[SQL pool] Idle client connection recycled: ${msg}`);
        return;
      }
      console.error(`[SQL pool] Idle client error: ${msg}`);
    });

    const rawQuery = poolInstance.query.bind(poolInstance) as (
      ...args: unknown[]
    ) => Promise<unknown>;

    poolInstance.query = (async (...args: unknown[]) => {
      const lastArg = args[args.length - 1];
      if (typeof lastArg === 'function') {
        return rawQuery(...args);
      }

      const firstArg = args[0];
      const sqlText =
        typeof firstArg === 'string'
          ? firstArg
          : firstArg && typeof firstArg === 'object' && 'text' in firstArg
            ? String((firstArg as { text?: unknown }).text || '')
            : '';
      const isReadOnlySql = /^\s*(select|with|show|explain)\b/i.test(sqlText);

      const retryDelays = isReadOnlySql ? [600, 1800] : [];
      let attempt = 0;
      while (true) {
        try {
          return await rawQuery(...args);
        } catch (err: unknown) {
          if (attempt < retryDelays.length && isTransientPgError(err)) {
            await new Promise((resolve) => setTimeout(resolve, retryDelays[attempt]));
            attempt += 1;
            continue;
          }
          throw err;
        }
      }
    }) as Pool['query'];

    global._postgresPool = poolInstance;
  }
  return global._postgresPool;
};

const pool = createPool();

export const db = drizzle(pool, { schema });
