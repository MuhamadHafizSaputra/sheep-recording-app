import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  SEED_SCALES,
  SEED_USERS,
  type DevLoginResponseDto,
  type ScanRequestDto,
  type SheepDetailDto,
  type SheepWeightsResponseDto,
} from '@sheep/shared';
import { Esp32ApiClient } from './client';
import { createMalformedPassPayload, generatePassPayload } from './generator';
import { SdQueue } from './sd-queue';

export interface ScenarioContext {
  apiUrl: string;
  deviceCode: string;
  deviceSecret: string;
  sdDir?: string;
}

export interface ScenarioResult {
  name: string;
  passed: boolean;
  steps: string[];
  details: Record<string, unknown>;
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

async function apiJson<T>(
  apiUrl: string,
  route: string,
  init: { method?: string; token?: string; body?: unknown } = {}
): Promise<{ status: number; data: T }> {
  const res = await fetch(`${apiUrl.replace(/\/+$/, '')}${route}`, {
    method: init.method ?? 'GET',
    headers: {
      ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}),
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const text = await res.text();
  const data = (text ? JSON.parse(text) : null) as T;
  return { status: res.status, data };
}

async function devLogin(apiUrl: string, email: string): Promise<string> {
  const { status, data } = await apiJson<DevLoginResponseDto>(apiUrl, '/api/v1/auth/dev-login', {
    method: 'POST',
    body: { email },
  });
  assert(
    status === 200 && typeof data?.access_token === 'string',
    `dev-login for ${email} failed (HTTP ${status})`
  );
  return data.access_token;
}

function uniqueTag(prefix: string): string {
  const suffix = crypto.randomInt(100_000_000, 999_999_999).toString();
  return `${prefix}${suffix}`;
}

async function assignTagViaScanFlow(params: {
  apiUrl: string;
  token: string;
  client: Esp32ApiClient;
  sheepId: string;
  scaleId: string;
  expectedAssignmentId: string | null;
  tagCode: string;
}): Promise<{ assignmentId: string; effectiveAt: string }> {
  const start = await apiJson<ScanRequestDto>(params.apiUrl, '/api/v1/scan-requests', {
    method: 'POST',
    token: params.token,
    body: {
      sheep_id: params.sheepId,
      scale_id: params.scaleId,
      expected_assignment_id: params.expectedAssignmentId,
    },
  });
  assert(start.status === 201 || start.status === 200, `POST /scan-requests failed (${start.status})`);
  const requestId = start.data.request_id;

  const poll = await params.client.poll({ scaleState: 'idle', queuedPassCount: 0 });
  assert(
    poll.status === 200 && poll.body?.active_scan_request?.request_id === requestId,
    `device poll did not return active scan request ${requestId}`
  );

  const ack = await params.client.ackScanRequest(requestId, 'ready');
  assert(ack.status === 200 && ack.body?.state === 'ready', `device ack ready failed (${ack.status})`);

  const result = await params.client.submitScanResult(requestId, params.tagCode);
  assert(
    result.status === 200 && result.body?.state === 'scanned',
    `device scan result failed (${result.status})`
  );

  const commit = await apiJson<{ saved_assignment_id: string; assignment: { starts_at: string } }>(
    params.apiUrl,
    `/api/v1/scan-requests/${requestId}/commit`,
    {
      method: 'POST',
      token: params.token,
      body: { expected_assignment_id: params.expectedAssignmentId },
    }
  );
  assert(
    commit.status === 200 || commit.status === 201,
    `POST /scan-requests/${requestId}/commit failed (${commit.status})`
  );

  return {
    assignmentId: commit.data.saved_assignment_id,
    effectiveAt: commit.data.assignment.starts_at,
  };
}

function makeScenarioSdDir(provided?: string, label = 'scenario'): { dir: string; cleanup: () => void } {
  if (provided) {
    const dir = path.resolve(provided);
    return { dir, cleanup: () => {} };
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `esp32-sim-${label}-`));
  return {
    dir,
    cleanup: () => {
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

async function sleep(ms: number): Promise<void> {
  await new Promise((r) => setTimeout(r, ms));
}

export const SCENARIO_NAMES = [
  'delayed-u14',
  'drop-receipt',
  'conflict',
  'malformed',
  'untrusted-clock',
  'bad-key',
] as const;

export type ScenarioName = (typeof SCENARIO_NAMES)[number];

export async function runScenario(name: string, ctx: ScenarioContext): Promise<ScenarioResult> {
  const client = new Esp32ApiClient({
    apiUrl: ctx.apiUrl,
    deviceCode: ctx.deviceCode,
    deviceSecret: ctx.deviceSecret,
  });

  if (name === 'delayed-u14') {
    const sd = makeScenarioSdDir(ctx.sdDir, 'u14');
    const queue = new SdQueue(sd.dir);
    queue.clear();
    const steps: string[] = [];

    try {
      const token = await devLogin(ctx.apiUrl, SEED_USERS.FARMER_1.email);
      const scaleId = SEED_SCALES.SCALE_TEST_01.scale_id;
      const tagA = uniqueTag('90014A');
      const tagB = uniqueTag('90014B');

      const createdSheep = await apiJson<SheepDetailDto>(ctx.apiUrl, '/api/v1/sheep', {
        method: 'POST',
        token,
        body: {
          display_name: `SIM-U14-${Date.now().toString(36)}`,
          breed: 'Garut',
          sex: 'female',
          birth_precision: 'unknown',
        },
      });
      assert(createdSheep.status === 201, `Create sheep failed (${createdSheep.status})`);
      const sheepId = createdSheep.data.sheep_id;
      steps.push(`Created sheep ${sheepId}`);

      const assignA = await assignTagViaScanFlow({
        apiUrl: ctx.apiUrl,
        token,
        client,
        sheepId,
        scaleId,
        expectedAssignmentId: null,
        tagCode: tagA,
      });
      steps.push(`Assigned tag A (${tagA}) -> assignment ${assignA.assignmentId}`);

      await sleep(150);
      const p0 = generatePassPayload({
        tagCode: tagA,
        weightKg: 30.0,
        measuredAt: new Date(Date.now() - 50),
        clockStatus: 'trusted',
        jitterSeed: 10,
      });
      queue.enqueue(p0);
      const p0Flush = await client.flushQueue(queue);
      assert(
        p0Flush.results[0]?.action === 'deleted' && p0Flush.results[0]?.outcome === 'official',
        `P0 failed: ${JSON.stringify(p0Flush.results[0])}`
      );
      steps.push(`Uploaded P0 online (30.0 kg, outcome=official, receipt=${p0Flush.results[0].receiptId})`);

      await sleep(150);
      const p1 = generatePassPayload({
        tagCode: tagA,
        weightKg: 31.0,
        measuredAt: new Date(Date.now() - 20),
        clockStatus: 'trusted',
        jitterSeed: 11,
      });
      queue.enqueue(p1);
      steps.push(`Queued P1 offline under tag A (${p1.pass_id}, 31.0 kg)`);

      await sleep(250);
      const assignB = await assignTagViaScanFlow({
        apiUrl: ctx.apiUrl,
        token,
        client,
        sheepId,
        scaleId,
        expectedAssignmentId: assignA.assignmentId,
        tagCode: tagB,
      });
      steps.push(`Replaced tag A -> B (${tagB}) -> assignment ${assignB.assignmentId}`);

      await sleep(150);
      const p2 = generatePassPayload({
        tagCode: tagB,
        weightKg: 31.8,
        measuredAt: new Date(Date.now() - 20),
        clockStatus: 'trusted',
        jitterSeed: 12,
      });
      queue.enqueue(p2);
      steps.push(`Queued P2 offline behind P1 under tag B (${p2.pass_id}, 31.8 kg)`);

      // Simulate dropped receipt for P1 after server commit.
      const dropFlush = await client.flushQueue(queue, { dropFirstReceipt: true });
      assert(
        dropFlush.results[0]?.action === 'retained_dropped_receipt',
        `Expected dropped receipt retention for P1, got ${JSON.stringify(dropFlush.results[0])}`
      );
      assert(queue.getQueueCount() === 2, 'Both P1 and P2 must remain in queue after dropped receipt');
      const firstReceiptId = dropFlush.results[0].receiptId;
      steps.push(`Simulated dropped receipt on P1 (server committed receipt=${firstReceiptId}, kept in queue)`);

      // Retry flush -> P1 idempotently returns same receipt, P2 uploads cleanly.
      const finalFlush = await client.flushQueue(queue);
      assert(finalFlush.finalQueueCount === 0, `Expected empty queue, got ${finalFlush.finalQueueCount}`);
      const p1Res = finalFlush.results[0];
      const p2Res = finalFlush.results[1];
      assert(p1Res?.receiptId === firstReceiptId, 'P1 retry must return identical receipt_id');
      assert(p1Res?.outcome === 'official', `Expected P1 outcome=official, got ${p1Res?.outcome}`);
      assert(
        p1Res?.assignmentActiveAtDecision === false,
        `Expected P1 assignment_active_at_decision=false, got ${p1Res?.assignmentActiveAtDecision}`
      );
      assert(p2Res?.outcome === 'official', `Expected P2 outcome=official, got ${p2Res?.outcome}`);
      steps.push('Flushed P1 retry (same receipt, assignment_active_at_decision=false) and P2 (official)');

      const weights = await apiJson<SheepWeightsResponseDto>(
        ctx.apiUrl,
        `/api/v1/sheep/${sheepId}/weights`,
        { token }
      );
      assert(weights.status === 200, `GET /weights failed (${weights.status})`);
      assert(weights.data.weights.length === 3, `Expected 3 official weights, got ${weights.data.weights.length}`);
      steps.push(`Verified 3 official weights on sheep ${sheepId}: [${weights.data.weights.map((w) => w.weight_kg).join(', ')}]`);

      return {
        name,
        passed: true,
        steps,
        details: {
          sheep_id: sheepId,
          tag_a: tagA,
          tag_b: tagB,
          p0_pass_id: p0.pass_id,
          p1_pass_id: p1.pass_id,
          p1_receipt_id: firstReceiptId,
          p2_pass_id: p2.pass_id,
          weights: weights.data.weights,
        },
      };
    } finally {
      sd.cleanup();
    }
  }

  if (name === 'drop-receipt') {
    const sd = makeScenarioSdDir(ctx.sdDir, 'drop-receipt');
    const queue = new SdQueue(sd.dir);
    queue.clear();
    const steps: string[] = [];

    try {
      const pass = generatePassPayload({
        tagCode: uniqueTag('900DRP'),
        weightKg: 29.5,
        measuredAt: new Date(Date.now() - 1000),
      });
      queue.enqueue(pass);

      const first = await client.flushQueue(queue, { dropFirstReceipt: true });
      assert(first.results[0]?.action === 'retained_dropped_receipt', 'Expected retained_dropped_receipt');
      assert(queue.getQueueCount() === 1, 'Pass must remain queued after dropped receipt');
      steps.push(`First upload committed (receipt=${first.results[0].receiptId}), simulated drop kept file in queue`);

      const retry = await client.flushQueue(queue);
      assert(retry.results[0]?.action === 'deleted', 'Retry must delete from queue after receipt');
      assert(retry.results[0]?.receiptId === first.results[0].receiptId, 'Retry must return identical receipt_id');
      assert(queue.getQueueCount() === 0, 'Queue must be empty after verified retry');
      steps.push(`Retry verified identical receipt=${retry.results[0].receiptId} and cleared queue`);

      return {
        name,
        passed: true,
        steps,
        details: { pass_id: pass.pass_id, receipt_id: retry.results[0].receiptId },
      };
    } finally {
      sd.cleanup();
    }
  }

  if (name === 'conflict') {
    const sd = makeScenarioSdDir(ctx.sdDir, 'conflict');
    const queue = new SdQueue(sd.dir);
    queue.clear();
    const steps: string[] = [];

    try {
      const tag = uniqueTag('900CNF');
      const original = generatePassPayload({
        tagCode: tag,
        weightKg: 30.0,
        measuredAt: new Date(Date.now() - 2000),
        jitterSeed: 20,
      });
      const initialUpload = await client.uploadPass(original);
      assert(
        (initialUpload.status === 200 || initialUpload.status === 201) &&
          initialUpload.body?.storage_state === 'stored',
        `Initial pass upload failed (${initialUpload.status})`
      );
      steps.push(`Uploaded original pass ${original.pass_id} (30.0 kg)`);

      // Conflicting payload reuses pass_id with modified local_weight_kg.
      const conflicting = {
        ...original,
        local_weight_kg: 35.5,
      };
      const subsequent = generatePassPayload({
        tagCode: tag,
        weightKg: 31.2,
        measuredAt: new Date(Date.now() - 1000),
        jitterSeed: 21,
      });

      queue.enqueue(conflicting);
      queue.enqueue(subsequent);
      steps.push(`Queued conflicting pass (${conflicting.pass_id}, 35.5 kg) ahead of valid pass (${subsequent.pass_id}, 31.2 kg)`);

      const flush = await client.flushQueue(queue);
      assert(flush.results.length === 2, 'Flush must quarantine conflict and continue to next pass');
      assert(
        flush.results[0].httpStatus === 409 && flush.results[0].action === 'quarantined',
        `Expected 409 quarantined, got ${JSON.stringify(flush.results[0])}`
      );
      assert(
        (flush.results[1].httpStatus === 200 || flush.results[1].httpStatus === 201) &&
          flush.results[1].action === 'deleted',
        `Expected subsequent pass stored+deleted, got ${JSON.stringify(flush.results[1])}`
      );
      assert(queue.getQueueCount() === 0, 'Active FIFO queue must be empty');
      assert(queue.listQuarantine().length === 1, 'Quarantine must contain 1 conflict entry');
      steps.push('Conflict moved to /quarantine/ (409); subsequent valid pass flushed and deleted');

      return {
        name,
        passed: true,
        steps,
        details: {
          original_pass_id: original.pass_id,
          subsequent_pass_id: subsequent.pass_id,
          quarantined: queue.listQuarantine().map((q) => ({
            filename: q.filename,
            httpStatus: q.httpStatus,
            errorCode: q.errorCode,
          })),
        },
      };
    } finally {
      sd.cleanup();
    }
  }

  if (name === 'malformed') {
    const sd = makeScenarioSdDir(ctx.sdDir, 'malformed');
    const queue = new SdQueue(sd.dir);
    queue.clear();
    const steps: string[] = [];

    try {
      const tag = uniqueTag('900MLF');
      const base = generatePassPayload({
        tagCode: tag,
        weightKg: 28.0,
        measuredAt: new Date(Date.now() - 2000),
      });
      const malformed = createMalformedPassPayload('missing-sample', base);
      const validNext = generatePassPayload({
        tagCode: tag,
        weightKg: 28.4,
        measuredAt: new Date(Date.now() - 1000),
      });

      queue.enqueue(malformed);
      queue.enqueue(validNext);

      const flush = await client.flushQueue(queue);
      assert(flush.results.length === 2, 'Flush must quarantine malformed pass and continue');
      assert(
        (flush.results[0].httpStatus === 400 || flush.results[0].httpStatus === 422) &&
          flush.results[0].action === 'quarantined',
        `Expected 400/422 quarantined, got ${JSON.stringify(flush.results[0])}`
      );
      assert(flush.results[1].action === 'deleted', 'Subsequent valid pass must succeed');
      steps.push(`Malformed pass quarantined (${flush.results[0].httpStatus}); valid pass flushed`);

      return {
        name,
        passed: true,
        steps,
        details: {
          malformed_pass_id: base.pass_id,
          valid_pass_id: validNext.pass_id,
          malformed_status: flush.results[0].httpStatus,
        },
      };
    } finally {
      sd.cleanup();
    }
  }

  if (name === 'untrusted-clock') {
    const sd = makeScenarioSdDir(ctx.sdDir, 'untrusted');
    const queue = new SdQueue(sd.dir);
    queue.clear();
    const steps: string[] = [];

    try {
      const pass = generatePassPayload({
        tagCode: uniqueTag('900CLK'),
        weightKg: 27.5,
        measuredAt: new Date(Date.now() - 1000),
        clockStatus: 'uncertain',
      });
      queue.enqueue(pass);

      const flush = await client.flushQueue(queue);
      assert(flush.results[0]?.action === 'deleted', 'Untrusted pass with valid receipt should clear queue');
      assert(
        flush.results[0]?.outcome === 'untrusted_clock',
        `Expected outcome=untrusted_clock, got ${flush.results[0]?.outcome}`
      );
      steps.push(`Stored pass ${pass.pass_id} with outcome=untrusted_clock and cleared queue`);

      return {
        name,
        passed: true,
        steps,
        details: {
          pass_id: pass.pass_id,
          receipt_id: flush.results[0].receiptId,
          outcome: flush.results[0].outcome,
        },
      };
    } finally {
      sd.cleanup();
    }
  }

  if (name === 'bad-key') {
    const sd = makeScenarioSdDir(ctx.sdDir, 'bad-key');
    const queue = new SdQueue(sd.dir);
    queue.clear();
    const steps: string[] = [];

    try {
      const badClient = new Esp32ApiClient({
        apiUrl: ctx.apiUrl,
        deviceCode: ctx.deviceCode,
        deviceSecret: 'invalid-wrong-secret-000',
      });
      const pass = generatePassPayload({
        tagCode: uniqueTag('900KEY'),
        weightKg: 29.0,
        measuredAt: new Date(Date.now() - 1000),
      });
      queue.enqueue(pass);

      const flush = await badClient.flushQueue(queue, { skipPoll: true });
      assert(flush.results[0]?.httpStatus === 401, `Expected 401, got ${flush.results[0]?.httpStatus}`);
      assert(flush.results[0]?.action === 'retained_auth_error', 'Pass must remain queued on 401');
      assert(queue.getQueueCount() === 1, 'Queue count must remain 1');
      steps.push('Rejected with 401; pass preserved in /queue/ without data loss');

      return {
        name,
        passed: true,
        steps,
        details: { pass_id: pass.pass_id, http_status: flush.results[0].httpStatus },
      };
    } finally {
      sd.cleanup();
    }
  }

  throw new Error(`Unknown scenario: "${name}". Valid scenarios: ${SCENARIO_NAMES.join(', ')}`);
}
