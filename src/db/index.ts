import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export function shouldUseSsl(
  host: string | undefined = process.env['SQL_HOST'],
  sqlSsl: string | undefined = process.env['SQL_SSL']
): boolean {
  const normalizedHost = (host || '').trim();
  // Cloud SQL Auth Proxy Unix domain sockets terminate TLS externally and do not accept in-socket SSL.
  if (normalizedHost.startsWith('/')) return false;
  return (sqlSsl || '').trim().toLowerCase() === 'true';
}

export const createPool = () => {
  if (!global._postgresPool) {
    const useSsl = shouldUseSsl();
    global._postgresPool = new Pool({
      host: process.env['SQL_HOST'],
      user: process.env['SQL_USER'],
      password: process.env['SQL_PASSWORD'],
      database: process.env['SQL_DB_NAME'],
      max: Number(process.env['SQL_POOL_MAX']) || 15,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 15_000,
      ...(useSsl ? { ssl: { rejectUnauthorized: true } } : { ssl: false }),
    });

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

const pool = createPool();
export const db = drizzle(pool, { schema });

export async function pingDatabase(): Promise<boolean> {
  if (!process.env['SQL_HOST']) return false;
  try {
    await pool.query('SELECT 1');
    return true;
  } catch {
    return false;
  }
}
