import 'dotenv/config';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export const isDatabaseConfigured = Boolean(
  (process.env.DATABASE_URL || '').trim() || (process.env.SQL_HOST || '').trim()
);

function createMockPool(): Pool {
  const emptyResult = { rows: [], rowCount: 0, command: '', oid: 0, fields: [] };
  const query = (...args: any[]) => {
    const maybeCb = args[args.length - 1];
    if (typeof maybeCb === 'function') {
      maybeCb(null, emptyResult);
      return;
    }
    return Promise.resolve(emptyResult);
  };
  const mockClient = {
    query,
    release: () => {},
    on: () => {},
    off: () => {},
  };
  return {
    query,
    connect: async () => mockClient,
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
      console.warn('[AI Studio] Database not configured — using offline mock fallback');
      global._postgresPool = createMockPool();
      return global._postgresPool;
    }

    const connectionString = (process.env.DATABASE_URL || '').trim();
    const isRemote =
      connectionString.includes('supabase.co') ||
      connectionString.includes('supabase.com') ||
      connectionString.includes('sslmode=require');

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
      // Cloud SQL scale-to-zero & network proxies close idle TCP sockets; pg.Pool automatically
      // discards the dead client and creates a fresh connection on the next query.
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
