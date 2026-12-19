import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Client } from 'pg';
import { REPO_ROOT, getDatabaseUrl } from './env';

const PG_HOST = '127.0.0.1';
const PG_PORT = 54322;
const PG_DB_NAME = 'sheep_recording';
const PG_DATA_DIR = path.join(REPO_ROOT, '.pgdata');
const PG_LOG_FILE = path.join(REPO_ROOT, '.pgdata.log');
const WIN_PG18_BIN = 'C:\\Program Files\\PostgreSQL\\18\\bin';

function resolvePgBinary(name: string): string {
  if (process.platform === 'win32') {
    const exeName = name.endsWith('.exe') ? name : `${name}.exe`;
    const candidate = path.join(WIN_PG18_BIN, exeName);
    if (fs.existsSync(candidate)) {
      return candidate;
    }
    return exeName;
  }
  return name;
}

function isPortOpen(host: string, port: number, timeoutMs = 800): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;
    const finish = (result: boolean) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(result);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
    socket.connect(port, host);
  });
}

async function waitForPort(host: string, port: number, maxWaitMs = 20000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < maxWaitMs) {
    if (await isPortOpen(host, port, 500)) {
      return;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for PostgreSQL on ${host}:${port}`);
}

function initClusterIfNeeded(): void {
  const pgVersionFile = path.join(PG_DATA_DIR, 'PG_VERSION');
  if (fs.existsSync(pgVersionFile)) {
    return;
  }

  fs.mkdirSync(PG_DATA_DIR, { recursive: true });
  const initdb = resolvePgBinary('initdb');
  console.log(`[local-pg] Initializing PostgreSQL 18 cluster at ${PG_DATA_DIR}...`);
  execFileSync(
    initdb,
    [
      '-D',
      PG_DATA_DIR,
      '-U',
      'postgres',
      '-A',
      'trust',
      '--encoding=UTF8',
      '--no-locale',
    ],
    { stdio: 'inherit' }
  );

  const confPath = path.join(PG_DATA_DIR, 'postgresql.conf');
  const confAddition = [
    '',
    '# Managed by @sheep/database local-pg.ts',
    `listen_addresses = '${PG_HOST}'`,
    `port = ${PG_PORT}`,
    '',
  ].join('\n');
  fs.appendFileSync(confPath, confAddition, 'utf8');
}

async function ensureDatabaseExists(): Promise<void> {
  const adminClient = new Client({
    host: PG_HOST,
    port: PG_PORT,
    user: 'postgres',
    database: 'postgres',
  });
  await adminClient.connect();
  try {
    const res = await adminClient.query(
      'SELECT 1 FROM pg_database WHERE datname = $1',
      [PG_DB_NAME]
    );
    if (res.rowCount === 0) {
      console.log(`[local-pg] Creating database "${PG_DB_NAME}"...`);
      await adminClient.query(`CREATE DATABASE ${PG_DB_NAME}`);
    }
  } finally {
    await adminClient.end();
  }
}

export function isLocalTargetUrl(databaseUrl: string): boolean {
  try {
    const parsed = new URL(databaseUrl);
    return (
      (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost') &&
      Number(parsed.port || '5432') === PG_PORT
    );
  } catch {
    return false;
  }
}

export async function ensureLocalPgRunning(): Promise<void> {
  const alreadyListening = await isPortOpen(PG_HOST, PG_PORT);
  if (alreadyListening) {
    console.log(`[local-pg] PostgreSQL already listening on ${PG_HOST}:${PG_PORT}.`);
    await ensureDatabaseExists();
    return;
  }

  initClusterIfNeeded();

  // Remove any legacy log file placed inside .pgdata (causes Windows fsync sharing violation on recovery)
  const legacyLog = path.join(PG_DATA_DIR, 'postgres.log');
  if (fs.existsSync(legacyLog)) {
    fs.unlinkSync(legacyLog);
  }

  // If port is closed and postmaster.pid points to a dead process, remove stale pid file.
  const pidFile = path.join(PG_DATA_DIR, 'postmaster.pid');
  if (fs.existsSync(pidFile)) {
    const firstLine = fs.readFileSync(pidFile, 'utf8').split(/\r?\n/)[0]?.trim();
    const pid = firstLine ? Number(firstLine) : NaN;
    if (Number.isInteger(pid) && pid > 0) {
      let alive = true;
      try {
        process.kill(pid, 0);
      } catch (err: unknown) {
        if ((err as NodeJS.ErrnoException).code === 'ESRCH') {
          alive = false;
        }
      }
      if (!alive) {
        console.log(`[local-pg] Removing stale postmaster.pid (dead PID ${pid}).`);
        fs.unlinkSync(pidFile);
      }
    }
  }

  const pgCtl = resolvePgBinary('pg_ctl');
  console.log(`[local-pg] Starting PostgreSQL cluster on ${PG_HOST}:${PG_PORT}...`);
  // Use stdio: 'ignore' so inherited pipe handles on Windows do not keep pg_ctl blocked.
  execFileSync(
    pgCtl,
    ['-D', PG_DATA_DIR, '-l', PG_LOG_FILE, '-w', '-t', '30', 'start'],
    { stdio: 'ignore' }
  );

  await waitForPort(PG_HOST, PG_PORT);
  await ensureDatabaseExists();
  console.log(`[local-pg] PostgreSQL ready at postgresql://postgres@${PG_HOST}:${PG_PORT}/${PG_DB_NAME}`);
}

export async function stopLocalPg(): Promise<void> {
  const pgVersionFile = path.join(PG_DATA_DIR, 'PG_VERSION');
  if (!fs.existsSync(pgVersionFile)) {
    console.log('[local-pg] No local .pgdata cluster found; nothing to stop.');
    return;
  }

  const listening = await isPortOpen(PG_HOST, PG_PORT);
  if (!listening) {
    console.log('[local-pg] Local PostgreSQL is not running.');
    return;
  }

  const pgCtl = resolvePgBinary('pg_ctl');
  console.log('[local-pg] Stopping local PostgreSQL cluster...');
  execFileSync(pgCtl, ['-D', PG_DATA_DIR, '-m', 'fast', '-w', 'stop'], {
    stdio: 'ignore',
  });
  console.log('[local-pg] Stopped.');
}

async function main(): Promise<void> {
  const action = process.argv[2] ?? 'start';
  const dbUrl = getDatabaseUrl();

  if (action === 'stop') {
    await stopLocalPg();
    return;
  }
  if (action === 'status') {
    const listening = await isPortOpen(PG_HOST, PG_PORT);
    console.log(`[local-pg] ${PG_HOST}:${PG_PORT} listening=${listening}`);
    return;
  }
  if (action === 'start') {
    if (!isLocalTargetUrl(dbUrl)) {
      console.log(
        `[local-pg] DATABASE_URL does not target ${PG_HOST}:${PG_PORT}; skipping local cluster start.`
      );
      return;
    }
    await ensureLocalPgRunning();
    return;
  }

  console.error(`Unknown action: ${action}. Use: start | stop | status`);
  process.exitCode = 1;
}

const isDirectRun =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectRun) {
  main().catch((err) => {
    console.error('[local-pg] Error:', err);
    process.exit(1);
  });
}
