import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { REPO_ROOT, getDatabaseUrl, loadRootEnv } from '../../database/src/env';
import { ensureLocalPgRunning, isLocalTargetUrl } from '../../database/src/local-pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BACKEND_DIR = path.join(REPO_ROOT, 'backend');

let spawnedBackend: ChildProcess | null = null;

function resolveTsxCli(): string {
  const candidates = [
    path.join(REPO_ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs'),
    path.join(REPO_ROOT, 'database', 'node_modules', 'tsx', 'dist', 'cli.mjs'),
    path.join(REPO_ROOT, 'tests', 'node_modules', 'tsx', 'dist', 'cli.mjs'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error('Could not locate tsx CLI in node_modules');
}

function resolveNextCli(): string {
  const candidates = [
    path.join(REPO_ROOT, 'node_modules', 'next', 'dist', 'bin', 'next'),
    path.join(BACKEND_DIR, 'node_modules', 'next', 'dist', 'bin', 'next'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error('Could not locate Next.js CLI in node_modules');
}

async function isBackendHealthy(baseUrl: string): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    const res = await fetch(`${baseUrl}/api/v1/health`, { signal: controller.signal });
    clearTimeout(timer);
    return res.ok;
  } catch {
    return false;
  }
}

async function waitForHealth(baseUrl: string, timeoutMs = 90_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (spawnedBackend && spawnedBackend.exitCode !== null) {
      throw new Error(`Next.js backend exited prematurely with code ${spawnedBackend.exitCode}`);
    }
    if (await isBackendHealthy(baseUrl)) {
      return;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Timed out waiting for backend health at ${baseUrl}/api/v1/health`);
}

function killProcessTree(proc: ChildProcess): void {
  if (!proc.pid) return;
  try {
    if (process.platform === 'win32') {
      execFileSync('taskkill', ['/pid', String(proc.pid), '/T', '/F'], {
        stdio: 'ignore',
      });
    } else {
      proc.kill('SIGTERM');
    }
  } catch {
    // Process may already have exited.
  }
}

export async function setup(): Promise<void> {
  loadRootEnv();
  const databaseUrl = getDatabaseUrl();

  if (isLocalTargetUrl(databaseUrl)) {
    await ensureLocalPgRunning();
  }

  if (process.env.RESET_DB !== '0') {
    const tsxCli = resolveTsxCli();
    const migrateScript = path.join(REPO_ROOT, 'database', 'src', 'migrate.ts');
    const seedScript = path.join(REPO_ROOT, 'database', 'src', 'seed.ts');

    console.log('[tests/global-setup] Running db reset (migrate --reset + seed)...');
    execFileSync(process.execPath, [tsxCli, migrateScript, '--reset'], {
      cwd: path.join(REPO_ROOT, 'database'),
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdio: 'inherit',
    });
    execFileSync(process.execPath, [tsxCli, seedScript], {
      cwd: path.join(REPO_ROOT, 'database'),
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdio: 'inherit',
    });
  }

  const testPort = process.env.API_TEST_PORT ?? '3100';
  const configuredBaseUrl = (process.env.API_BASE_URL ?? `http://127.0.0.1:${testPort}`).replace(
    /\/+$/,
    ''
  );
  process.env.API_BASE_URL = configuredBaseUrl;

  if (await isBackendHealthy(configuredBaseUrl)) {
    console.log(`[tests/global-setup] Reusing running backend at ${configuredBaseUrl}`);
    return;
  }

  const parsed = new URL(configuredBaseUrl);
  const host = parsed.hostname || '127.0.0.1';
  const port = parsed.port || testPort;
  const nextCli = resolveNextCli();

  console.log(`[tests/global-setup] Starting Next.js backend on ${host}:${port}...`);
  spawnedBackend = spawn(process.execPath, [nextCli, 'dev', '-p', port, '-H', host], {
    cwd: BACKEND_DIR,
    env: {
      ...process.env,
      DATABASE_URL: databaseUrl,
      AUTH_MODE: process.env.AUTH_MODE ?? 'local_jwt',
      LOCAL_JWT_SECRET: process.env.LOCAL_JWT_SECRET ?? 'dev-sheep-recording-secret-2026',
      CLOCK_MAX_FUTURE_SKEW_SEC: process.env.CLOCK_MAX_FUTURE_SKEW_SEC ?? '300',
      PORT: port,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  // Drain stdio pipes so the backend never blocks on full buffers.
  spawnedBackend.stdout?.on('data', () => {});
  spawnedBackend.stderr?.on('data', (chunk: Buffer) => {
    const text = chunk.toString('utf8');
    if (text.toLowerCase().includes('error') && !text.includes('Expected')) {
      process.stderr.write(`[backend] ${text}`);
    }
  });

  await waitForHealth(configuredBaseUrl);
  console.log(`[tests/global-setup] Backend healthy at ${configuredBaseUrl}`);

  // Warm up key routes only implicitly during tests; server stays up until teardown.
  void __dirname;
}

export async function teardown(): Promise<void> {
  if (spawnedBackend) {
    console.log('[tests/global-setup] Stopping spawned Next.js backend...');
    killProcessTree(spawnedBackend);
    spawnedBackend = null;
  }
}
