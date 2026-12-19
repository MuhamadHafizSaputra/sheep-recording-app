import fs from 'node:fs';
import path from 'node:path';
import { Client } from 'pg';
import { DATABASE_DIR, getDatabaseUrl } from './env';

const MIGRATIONS_DIR = path.join(DATABASE_DIR, 'migrations');
const TRACKING_TABLE = 'public._sheep_migrations';

async function run(): Promise<void> {
  const reset = process.argv.includes('--reset');
  const databaseUrl = getDatabaseUrl();
  const client = new Client({ connectionString: databaseUrl });

  await client.connect();
  try {
    if (reset) {
      console.log('[migrate] Resetting schema sheep_recording and migration history...');
      await client.query('DROP SCHEMA IF EXISTS sheep_recording CASCADE;');
      await client.query(`DROP TABLE IF EXISTS ${TRACKING_TABLE};`);
    }

    await client.query(`
      CREATE TABLE IF NOT EXISTS ${TRACKING_TABLE} (
        filename text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT clock_timestamp()
      );
    `);

    const appliedRes = await client.query<{ filename: string }>(
      `SELECT filename FROM ${TRACKING_TABLE}`
    );
    const applied = new Set(appliedRes.rows.map((r) => r.filename));

    const files = fs
      .readdirSync(MIGRATIONS_DIR)
      .filter((f) => f.endsWith('.sql'))
      .sort();

    let count = 0;
    for (const filename of files) {
      if (applied.has(filename)) {
        console.log(`[migrate] Skipping already applied: ${filename}`);
        continue;
      }

      const fullPath = path.join(MIGRATIONS_DIR, filename);
      const sql = fs.readFileSync(fullPath, 'utf8');
      console.log(`[migrate] Applying ${filename}...`);
      // Migration files manage their own BEGIN/COMMIT transaction boundaries.
      await client.query(sql);
      await client.query(
        `INSERT INTO ${TRACKING_TABLE} (filename) VALUES ($1)`,
        [filename]
      );
      count += 1;
      console.log(`[migrate] Applied ${filename}`);
    }

    if (count === 0) {
      console.log('[migrate] Database is already up to date.');
    } else {
      console.log(`[migrate] Done (${count} migration(s) applied).`);
    }
  } finally {
    await client.end();
  }
}

run().catch((err) => {
  console.error('[migrate] Failed:', err);
  process.exit(1);
});
