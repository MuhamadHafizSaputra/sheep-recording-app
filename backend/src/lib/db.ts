import pg, { type Pool, type PoolClient, type QueryResult, type QueryResultRow } from 'pg';
import { getDatabaseUrl } from './env';

// Keep PostgreSQL DATE columns (OID 1082) as raw YYYY-MM-DD strings to avoid timezone drift.
pg.types.setTypeParser(1082, (value: string) => value);

const globalForPg = globalThis as unknown as {
  __sheepPgPool?: Pool;
};

export function getPool(): Pool {
  if (!globalForPg.__sheepPgPool) {
    globalForPg.__sheepPgPool = new pg.Pool({
      connectionString: getDatabaseUrl(),
      max: Number(process.env.PG_POOL_MAX ?? 15),
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
    });
  }
  return globalForPg.__sheepPgPool;
}

export async function withClient<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query('SET search_path = sheep_recording, public');
    return await fn(client);
  } finally {
    client.release();
  }
}

export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
    await client.query('SET LOCAL search_path = sheep_recording, public');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Ignore rollback errors so the original error surfaces
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: unknown[]
): Promise<QueryResult<T>> {
  return withClient((client) => client.query<T>(text, params));
}
