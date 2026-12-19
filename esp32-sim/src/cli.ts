import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SEED_SCALES, type ClockStatus } from '@sheep/shared';
import { Esp32ApiClient } from './client';
import { generatePassPayload } from './generator';
import { SCENARIO_NAMES, runScenario } from './scenarios';
import { SdQueue } from './sd-queue';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');

interface ParsedArgs {
  positionals: string[];
  flags: Record<string, string | boolean>;
}

function parseArgs(argv: string[]): ParsedArgs {
  const positionals: string[] = [];
  const flags: Record<string, string | boolean> = {};

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith('--')) {
      positionals.push(token);
      continue;
    }
    const stripped = token.slice(2);
    const eqIdx = stripped.indexOf('=');
    if (eqIdx !== -1) {
      flags[stripped.slice(0, eqIdx)] = stripped.slice(eqIdx + 1);
      continue;
    }
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('--')) {
      flags[stripped] = next;
      i += 1;
    } else {
      flags[stripped] = true;
    }
  }

  return { positionals, flags };
}

function getStringFlag(flags: ParsedArgs['flags'], key: string, fallback?: string): string | undefined {
  const val = flags[key];
  return typeof val === 'string' ? val : fallback;
}

function getNumberFlag(flags: ParsedArgs['flags'], key: string, fallback: number): number {
  const val = getStringFlag(flags, key);
  if (val === undefined) return fallback;
  const num = Number(val);
  if (!Number.isFinite(num)) {
    throw new Error(`Flag --${key} must be a valid number, got "${val}"`);
  }
  return num;
}

function getBoolFlag(flags: ParsedArgs['flags'], key: string): boolean {
  const val = flags[key];
  return val === true || val === 'true' || val === '1';
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function printUsage(): void {
  console.log(`ESP32 Sheep Scale Simulator

Usage:
  npm run sim:esp32 -- <subcommand> [options]

Global options:
  --api-url <url>          Default: SIM_API_URL or http://127.0.0.1:3000
  --device-code <code>     Default: SIM_DEVICE_CODE or ${SEED_SCALES.SCALE_TEST_01.device_code}
  --device-secret <secret> Default: SIM_DEVICE_SECRET or seed secret
  --sd-dir <path>          Default: SIM_SD_DIR or <repo>/.sim-sd

Subcommands:
  poll [--mode ready|busy|no-ack] [--tag <code|auto>] [--late-result] [--once] [--interval-ms <ms>] [--delay-ms <ms>]
  weigh --tag <code> [--weight <kg>] [--measured-at <iso>] [--pass-id <uuid>] [--batch-id <uuid>]
        [--clock-status trusted|uncertain|unknown] [--compact] [--offline] [--drop-receipt]
        [--samples <n>] [--window <n>]
  flush [--drop-first-receipt] [--no-poll]
  status
  clear
  scenario <${SCENARIO_NAMES.join('|')}>
`);
}

async function main(): Promise<void> {
  const { positionals, flags } = parseArgs(process.argv.slice(2));
  const command = positionals[0];

  if (!command || command === 'help' || getBoolFlag(flags, 'help')) {
    printUsage();
    return;
  }

  const apiUrl =
    getStringFlag(flags, 'api-url', process.env.SIM_API_URL) ?? 'http://127.0.0.1:3000';
  const deviceCode =
    getStringFlag(flags, 'device-code', process.env.SIM_DEVICE_CODE) ??
    SEED_SCALES.SCALE_TEST_01.device_code;
  const deviceSecret =
    getStringFlag(flags, 'device-secret', process.env.SIM_DEVICE_SECRET) ??
    SEED_SCALES.SCALE_TEST_01.secret;
  const sdDir =
    getStringFlag(flags, 'sd-dir', process.env.SIM_SD_DIR) ??
    path.join(REPO_ROOT, '.sim-sd');

  const client = new Esp32ApiClient({ apiUrl, deviceCode, deviceSecret });
  const queue = new SdQueue(sdDir);

  if (command === 'status') {
    console.log(
      JSON.stringify(
        {
          sd_dir: queue.sdDir,
          queue_count: queue.getQueueCount(),
          queue: queue.listQueue().map((q) => ({
            filename: q.filename,
            pass_id: q.passId,
            original_tag: q.payload.original_tag,
            measured_at: q.payload.measured_at,
            local_weight_kg: q.payload.local_weight_kg,
          })),
          quarantine_count: queue.listQuarantine().length,
          quarantine: queue.listQuarantine().map((q) => ({
            filename: q.filename,
            pass_id: q.passId,
            http_status: q.httpStatus,
            error_code: q.errorCode,
            quarantined_at: q.quarantinedAt,
          })),
        },
        null,
        2
      )
    );
    return;
  }

  if (command === 'clear') {
    queue.clear();
    console.log(JSON.stringify({ cleared: true, sd_dir: queue.sdDir }));
    return;
  }

  if (command === 'poll') {
    const mode = getStringFlag(flags, 'mode', 'ready') as 'ready' | 'busy' | 'no-ack';
    const tagArg = getStringFlag(flags, 'tag', 'auto') ?? 'auto';
    const lateResult = getBoolFlag(flags, 'late-result');
    const once = getBoolFlag(flags, 'once');
    const intervalMs = getNumberFlag(flags, 'interval-ms', 2500);
    const delayMs = getNumberFlag(flags, 'delay-ms', lateResult ? 5000 : 250);

    do {
      const pollRes = await client.poll({
        scaleState: mode === 'busy' ? 'weighing' : 'idle',
        queuedPassCount: queue.getQueueCount(),
      });
      console.log(
        JSON.stringify({
          event: 'poll',
          status: pollRes.status,
          server_time: pollRes.body?.server_time ?? null,
          active_scan_request: pollRes.body?.active_scan_request ?? null,
          network_error: pollRes.networkError ?? null,
        })
      );

      const req = pollRes.body?.active_scan_request;
      if (req && req.state === 'waiting') {
        if (mode === 'no-ack') {
          console.log(JSON.stringify({ event: 'skip_ack', request_id: req.request_id, mode }));
        } else if (mode === 'busy') {
          const ack = await client.ackScanRequest(req.request_id, 'busy');
          console.log(
            JSON.stringify({
              event: 'ack',
              request_id: req.request_id,
              requested_status: 'busy',
              http_status: ack.status,
              body: ack.body,
            })
          );
        } else {
          const ack = await client.ackScanRequest(req.request_id, 'ready');
          console.log(
            JSON.stringify({
              event: 'ack',
              request_id: req.request_id,
              requested_status: 'ready',
              http_status: ack.status,
              body: ack.body,
            })
          );
          if (ack.status === 200) {
            if (delayMs > 0) await sleep(delayMs);
            const tagToSend =
              tagArg === 'auto'
                ? `900118${crypto.randomInt(100_000_000, 999_999_999)}`
                : tagArg;
            const res = await client.submitScanResult(req.request_id, tagToSend);
            console.log(
              JSON.stringify({
                event: 'result',
                request_id: req.request_id,
                scanned_tag: tagToSend,
                http_status: res.status,
                body: res.body,
              })
            );
          }
        }
      } else if (req && req.state === 'ready' && mode === 'ready') {
        if (delayMs > 0) await sleep(delayMs);
        const tagToSend =
          tagArg === 'auto'
            ? `900118${crypto.randomInt(100_000_000, 999_999_999)}`
            : tagArg;
        const res = await client.submitScanResult(req.request_id, tagToSend);
        console.log(
          JSON.stringify({
            event: 'result',
            request_id: req.request_id,
            scanned_tag: tagToSend,
            http_status: res.status,
            body: res.body,
          })
        );
      }

      if (!once) {
        await sleep(intervalMs);
      }
    } while (!once);
    return;
  }

  if (command === 'weigh') {
    const tagCode = getStringFlag(flags, 'tag');
    if (!tagCode) {
      throw new Error('weigh requires --tag <code>');
    }
    const weightKg = getNumberFlag(flags, 'weight', 30.0);
    const measuredAt = getStringFlag(flags, 'measured-at');
    const passId = getStringFlag(flags, 'pass-id');
    const batchId = getStringFlag(flags, 'batch-id');
    const clockStatus = getStringFlag(flags, 'clock-status', 'trusted') as ClockStatus;
    const compact = getBoolFlag(flags, 'compact');
    const offline = getBoolFlag(flags, 'offline');
    const dropReceipt = getBoolFlag(flags, 'drop-receipt');
    const sampleCount = getNumberFlag(flags, 'samples', 45);
    const windowSize = getNumberFlag(flags, 'window', 20);

    const payload = generatePassPayload({
      passId,
      batchId,
      tagCode,
      weightKg,
      measuredAt,
      clockStatus,
      compact,
      sampleCount,
      windowSize,
    });
    const queued = queue.enqueue(payload);

    if (offline) {
      console.log(
        JSON.stringify(
          {
            event: 'queued_offline',
            filename: queued.filename,
            pass_id: queued.passId,
            original_tag: payload.original_tag,
            measured_at: payload.measured_at,
            local_weight_kg: payload.local_weight_kg,
            compact,
            queue_count: queue.getQueueCount(),
            sd_dir: queue.sdDir,
          },
          null,
          2
        )
      );
      return;
    }

    const report = await client.flushQueue(queue, {
      dropFirstReceipt: dropReceipt,
    });
    console.log(JSON.stringify({ event: 'weigh_and_flush', queued_filename: queued.filename, ...report }, null, 2));
    if (report.stoppedReason === 'auth_error' || report.stoppedReason === 'transient_error') {
      process.exitCode = 1;
    }
    return;
  }

  if (command === 'flush') {
    const dropFirstReceipt = getBoolFlag(flags, 'drop-first-receipt');
    const skipPoll = getBoolFlag(flags, 'no-poll');
    const report = await client.flushQueue(queue, { dropFirstReceipt, skipPoll });
    console.log(JSON.stringify({ event: 'flush', sd_dir: queue.sdDir, ...report }, null, 2));
    if (report.stoppedReason === 'auth_error' || report.stoppedReason === 'transient_error') {
      process.exitCode = 1;
    }
    return;
  }

  if (command === 'scenario') {
    const scenarioName = positionals[1];
    if (!scenarioName) {
      throw new Error(`scenario requires a name: ${SCENARIO_NAMES.join(', ')}`);
    }
    const result = await runScenario(scenarioName, {
      apiUrl,
      deviceCode,
      deviceSecret,
      sdDir: getStringFlag(flags, 'sd-dir', process.env.SIM_SD_DIR),
    });
    console.log(JSON.stringify(result, null, 2));
    if (!result.passed) {
      process.exitCode = 1;
    }
    return;
  }

  throw new Error(`Unknown subcommand "${command}". Run with --help for usage.`);
}

main().catch((err) => {
  console.error('[esp32-sim] Error:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
