import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from 'pg';
import { expect } from 'vitest';
import {
  SEED_SCALES,
  type DevLoginResponseDto,
  type ScanRequestDto,
  type SheepDetailDto,
} from '@sheep/shared';
import { getDatabaseUrl } from '../../database/src/env';
import { Esp32ApiClient } from '../../esp32-sim/src/client';

export function getApiUrl(): string {
  const port = process.env.API_TEST_PORT ?? '3100';
  return (process.env.API_BASE_URL ?? `http://127.0.0.1:${port}`).replace(/\/+$/, '');
}

export interface ApiResult<T = unknown> {
  status: number;
  ok: boolean;
  data: T;
  rawText: string;
}

export async function apiRequest<T = unknown>(
  routePath: string,
  options: {
    method?: string;
    token?: string;
    body?: unknown;
    headers?: Record<string, string>;
  } = {}
): Promise<ApiResult<T>> {
  const res = await fetch(`${getApiUrl()}${routePath}`, {
    method: options.method ?? 'GET',
    headers: {
      ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
      ...(options.headers ?? {}),
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const rawText = await res.text();
  let data: unknown = null;
  if (rawText) {
    try {
      data = JSON.parse(rawText);
    } catch {
      data = rawText;
    }
  }
  return {
    status: res.status,
    ok: res.ok,
    data: data as T,
    rawText,
  };
}

export async function devLogin(email: string): Promise<DevLoginResponseDto> {
  const res = await apiRequest<DevLoginResponseDto>('/api/v1/auth/dev-login', {
    method: 'POST',
    body: { email },
  });
  expect(res.status, `dev-login failed for ${email}: ${res.rawText}`).toBe(200);
  expect(res.data.access_token).toBeTruthy();
  return res.data;
}

export function createDeviceClient(overrides?: {
  deviceCode?: string;
  deviceSecret?: string;
  apiUrl?: string;
}): Esp32ApiClient {
  return new Esp32ApiClient({
    apiUrl: overrides?.apiUrl ?? getApiUrl(),
    deviceCode: overrides?.deviceCode ?? SEED_SCALES.SCALE_TEST_01.device_code,
    deviceSecret: overrides?.deviceSecret ?? SEED_SCALES.SCALE_TEST_01.secret,
  });
}

export async function withDb<T>(fn: (client: Client) => Promise<T>): Promise<T> {
  const client = new Client({ connectionString: getDatabaseUrl() });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

export async function clearActiveScanRequests(
  scaleId: string = SEED_SCALES.SCALE_TEST_01.scale_id
): Promise<void> {
  await withDb(async (client) => {
    await client.query(
      `
      UPDATE sheep_recording.scan_requests
         SET state = 'cancelled'
       WHERE scale_id = $1
         AND state IN ('waiting', 'ready')
      `,
      [scaleId]
    );
  });
}

let tagCounter = 0;
export function uniqueTag(prefix = '90090'): string {
  tagCounter += 1;
  const rand = crypto.randomInt(10_000, 99_999);
  return `${prefix}${String(tagCounter).padStart(4, '0')}${rand}`;
}

export function uniqueName(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${crypto.randomInt(100, 999)}`;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function makeTempSdDir(prefix = 'sheep-test-sd-'): {
  dir: string;
  cleanup: () => void;
} {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  return {
    dir,
    cleanup: () => {
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

export async function createTestSheep(
  token: string,
  overrides: {
    display_name?: string;
    identifying_marks?: string | null;
    breed?: string | null;
    sex?: 'female' | 'male' | null;
    birth_date?: string | null;
    birth_precision?: 'unknown' | 'estimated' | 'exact';
  } = {}
): Promise<SheepDetailDto> {
  const res = await apiRequest<SheepDetailDto>('/api/v1/sheep', {
    method: 'POST',
    token,
    body: {
      display_name: overrides.display_name ?? uniqueName('DombaUji'),
      identifying_marks: overrides.identifying_marks ?? 'Tanda uji otomatis',
      breed: overrides.breed ?? 'Garut',
      sex: overrides.sex ?? 'female',
      birth_date: overrides.birth_date ?? null,
      birth_precision: overrides.birth_precision ?? 'unknown',
    },
  });
  expect(res.status, `createTestSheep failed: ${res.rawText}`).toBe(201);
  return res.data;
}

export async function assignTagViaScanFlow(params: {
  token: string;
  sheepId: string;
  tagCode: string;
  expectedAssignmentId: string | null;
  scaleId?: string;
  deviceClient?: Esp32ApiClient;
}): Promise<{
  requestId: string;
  assignmentId: string;
  startsAt: string;
  closedAssignmentId: string | null;
}> {
  const scaleId = params.scaleId ?? SEED_SCALES.SCALE_TEST_01.scale_id;
  const device = params.deviceClient ?? createDeviceClient();

  await clearActiveScanRequests(scaleId);

  const startRes = await apiRequest<ScanRequestDto>('/api/v1/scan-requests', {
    method: 'POST',
    token: params.token,
    body: {
      sheep_id: params.sheepId,
      scale_id: scaleId,
      expected_assignment_id: params.expectedAssignmentId,
    },
  });
  expect([200, 201]).toContain(startRes.status);
  const requestId = startRes.data.request_id;

  const pollRes = await device.poll({ scaleState: 'idle', queuedPassCount: 0 });
  expect(pollRes.status).toBe(200);
  expect(pollRes.body?.active_scan_request?.request_id).toBe(requestId);

  const ackRes = await device.ackScanRequest(requestId, 'ready');
  expect(ackRes.status).toBe(200);
  expect(ackRes.body?.state).toBe('ready');

  const resultRes = await device.submitScanResult(requestId, params.tagCode);
  expect(resultRes.status).toBe(200);
  expect(resultRes.body?.state).toBe('scanned');

  const commitRes = await apiRequest<{
    request_id: string;
    state: 'saved';
    saved_assignment_id: string;
    closed_assignment_id: string | null;
    assignment: { assignment_id: string; starts_at: string; tag_code: string };
  }>(`/api/v1/scan-requests/${requestId}/commit`, {
    method: 'POST',
    token: params.token,
    body: { expected_assignment_id: params.expectedAssignmentId },
  });
  expect([200, 201]).toContain(commitRes.status);
  return {
    requestId,
    assignmentId: commitRes.data.saved_assignment_id,
    startsAt: commitRes.data.assignment.starts_at,
    closedAssignmentId: commitRes.data.closed_assignment_id ?? null,
  };
}
