import 'dotenv/config';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

function isPlaceholderEnvValue(val: string): boolean {
  const upper = val.toUpperCase();
  return (
    upper.includes('YOUR_URL_ENCODED_DB_PASSWORD') ||
    upper.includes('YOUR-PASSWORD') ||
    upper.includes('YOUR_PASSWORD') ||
    upper.includes('YOUR_SUPABASE_') ||
    upper.includes('YOUR_CLOUDFLARE_') ||
    upper.includes('YOUR_R2_')
  );
}

function resolveDatabaseConnectionString(): string {
  const candidates = [
    process.env.DATABASE_URL,
    process.env.SUPABASE_DB_URL,
    process.env.POSTGRES_URL,
    process.env.POSTGRES_PRISMA_URL,
    process.env.POSTGRES_URL_NON_POOLING,
    process.env.STORAGE_POSTGRES_URL,
  ];
  for (const [key, val] of Object.entries(process.env)) {
    if (
      (key.endsWith('_POSTGRES_URL') || key.endsWith('_DATABASE_URL')) &&
      !candidates.includes(val)
    ) {
      candidates.push(val);
    }
  }
  for (const raw of candidates) {
    const trimmed = (raw || '').trim();
    if (trimmed && !isPlaceholderEnvValue(trimmed)) {
      return trimmed;
    }
  }
  return '';
}

export const isDatabaseConfigured = Boolean(
  resolveDatabaseConnectionString() || (process.env.SQL_HOST || '').trim()
);

function shouldUseSslForConnectionString(connectionString: string): boolean {
  const lower = connectionString.toLowerCase();
  if (lower.includes('sslmode=disable')) return false;
  if (lower.includes('sslmode=require') || lower.includes('sslmode=verify')) return true;
  try {
    const parsed = new URL(connectionString);
    const host = (parsed.hostname || '').toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1') {
      return false;
    }
    return Boolean(host);
  } catch {
    return !lower.includes('localhost') && !lower.includes('127.0.0.1');
  }
}

function createUnconfiguredPool(): Pool {
  const errMsg =
    'Database is not configured. Set DATABASE_URL (Supabase PostgreSQL connection string) in your environment variables.';
  const query = (...args: any[]) => {
    const maybeCb = args[args.length - 1];
    const err = new Error(errMsg);
    if (typeof maybeCb === 'function') {
      maybeCb(err);
      return;
    }
    return Promise.reject(err);
  };
  return {
    query,
    connect: async () => Promise.reject(new Error(errMsg)),
    end: async () => {},
    on: () => {},
    off: () => {},
  } as unknown as Pool;
}

const TRANSIENT_PG_CODES = new Set([
  '57P01', // admin_shutdown
  '57P02', // crash_shutdown
  '57P03', // cannot_connect_now (scale-to-zero wake-up)
  '08000', // connection_exception
  '08003', // connection_does_not_exist
  '08006', // connection_failure
  'ECONNRESET',
  'EPIPE',
  'ETIMEDOUT',
  'ECONNREFUSED',
]);

export function isTransientConnectionError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; message?: string; cause?: unknown };
  if (e.code && TRANSIENT_PG_CODES.has(e.code)) return true;
  const msg = String(e.message || '');
  if (
    msg.includes('Connection terminated unexpectedly') ||
    msg.includes('Connection terminated') ||
    msg.includes('Client has encountered a connection error') ||
    msg.includes('timeout expired') ||
    msg.includes('ECONNRESET') ||
    msg.includes('socket hang up')
  ) {
    return true;
  }
  if (e.cause && e.cause !== err) {
    return isTransientConnectionError(e.cause);
  }
  return false;
}

function attachQueryRetry(pool: Pool) {
  const rawQuery = pool.query.bind(pool) as (...args: any[]) => any;
  (pool as any).query = (...args: any[]) => {
    const hasCallback = typeof args[args.length - 1] === 'function';
    if (hasCallback) {
      return rawQuery(...args);
    }
    return (async () => {
      let attempt = 0;
      const maxRetries = 2;
      while (true) {
        try {
          return await rawQuery(...args);
        } catch (err) {
          if (attempt < maxRetries && isTransientConnectionError(err)) {
            attempt += 1;
            await new Promise((r) => setTimeout(r, 350 * attempt));
            continue;
          }
          throw err;
        }
      }
    })();
  };
}

export const createPool = () => {
  if (!global._postgresPool) {
    if (!isDatabaseConfigured) {
      return createUnconfiguredPool();
    }

    const connectionString = resolveDatabaseConnectionString();
    const isRemote = connectionString ? shouldUseSslForConnectionString(connectionString) : false;

    const newPool = connectionString
      ? new Pool({
          connectionString,
          ssl: isRemote ? { rejectUnauthorized: false } : undefined,
          max: 10,
          idleTimeoutMillis: 20_000,
          connectionTimeoutMillis: 25_000,
          allowExitOnIdle: true,
          keepAlive: true,
          keepAliveInitialDelayMillis: 10_000,
        })
      : new Pool({
          host: process.env.SQL_HOST,
          user: process.env.SQL_USER,
          password: process.env.SQL_PASSWORD,
          database: process.env.SQL_DB_NAME,
          max: 10,
          idleTimeoutMillis: 20_000,
          connectionTimeoutMillis: 25_000,
          allowExitOnIdle: true,
          keepAlive: true,
          keepAliveInitialDelayMillis: 10_000,
        });

    newPool.on('error', (err) => {
      if (isTransientConnectionError(err)) {
        return;
      }
      console.error('Unexpected SQL pool error:', err.message);
    });

    attachQueryRetry(newPool);
    global._postgresPool = newPool;
  }
  return global._postgresPool;
};

const pool = createPool();
export const db = drizzle(pool, { schema });
export { pool };
