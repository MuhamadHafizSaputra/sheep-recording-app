import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  SEED_FARMS,
  SEED_SCALES,
  SEED_SHEEP,
  SEED_USERS,
  type AuditPassDetailDto,
} from '@sheep/shared';
import { REPO_ROOT } from '../../database/src/env';
import {
  createMalformedPassPayload,
  generatePassPayload,
  toCompactVariant,
} from '../../esp32-sim/src/generator';
import { SdQueue } from '../../esp32-sim/src/sd-queue';
import {
  apiRequest,
  createDeviceClient,
  createTestSheep,
  devLogin,
  getApiUrl,
  makeTempSdDir,
  uniqueName,
  uniqueTag,
  withDb,
} from './helpers';

function resolveTsxCli(): string {
  const candidates = [
    path.join(REPO_ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs'),
    path.join(REPO_ROOT, 'esp32-sim', 'node_modules', 'tsx', 'dist', 'cli.mjs'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error('Could not locate tsx CLI');
}

describe('U-08 to U-13: Reliability, Idempotency, Conflicts, Security & Disk Persistence', () => {
  let farmer1Token = '';
  let farmer2Token = '';
  let tester1Token = '';

  beforeAll(async () => {
    const [f1, f2, t1] = await Promise.all([
      devLogin(SEED_USERS.FARMER_1.email),
      devLogin(SEED_USERS.FARMER_2.email),
      devLogin(SEED_USERS.TESTER_1.email),
    ]);
    farmer1Token = f1.access_token;
    farmer2Token = f2.access_token;
    tester1Token = t1.access_token;
  });

  it('U-08: rejects incomplete samples, bad window bounds, non-monotonic timestamps, and mismatched measured_at without polluting DB or upload_conflicts', async () => {
    const device = createDeviceClient();
    const base = generatePassPayload({
      tagCode: uniqueTag('90008'),
      weightKg: 30.0,
      measuredAt: new Date(Date.now() - 2000),
    });

    const variants = [
      'missing-sample',
      'bad-window-bounds',
      'non-monotonic-ts',
      'mismatched-measured-at',
    ] as const;

    for (const variant of variants) {
      const malformed = createMalformedPassPayload(variant, base);
      const res = await device.uploadPass(malformed);
      expect([400, 422], `variant ${variant} returned ${res.status}: ${res.rawText}`).toContain(
        res.status
      );
    }

    // Zero partial rows and zero conflict rows
    const counts = await withDb(async (client) => {
      const p = await client.query<{ c: string }>(
        'SELECT count(*)::text AS c FROM sheep_recording.weighing_passes WHERE pass_id = $1',
        [base.pass_id]
      );
      const s = await client.query<{ c: string }>(
        'SELECT count(*)::text AS c FROM sheep_recording.weighing_samples WHERE pass_id = $1',
        [base.pass_id]
      );
      const c = await client.query<{ c: string }>(
        'SELECT count(*)::text AS c FROM sheep_recording.upload_conflicts WHERE pass_id = $1',
        [base.pass_id]
      );
      return { passes: Number(p.rows[0].c), samples: Number(s.rows[0].c), conflicts: Number(c.rows[0].c) };
    });
    expect(counts).toEqual({ passes: 0, samples: 0, conflicts: 0 });

    // Valid upload reusing same pass_id succeeds cleanly afterwards
    const validRes = await device.uploadPass(base);
    expect([200, 201]).toContain(validRes.status);
    expect(validRes.body?.receipt_id).toBeTruthy();
  });

  it('U-09: deduplicates concurrent identical uploads and samples vs samples_compact format variants to a single stored pass and receipt_id', async () => {
    const device = createDeviceClient();
    const passStandard = generatePassPayload({
      tagCode: uniqueTag('90009'),
      weightKg: 32.5,
      measuredAt: new Date(Date.now() - 2000),
      compact: false,
      jitterSeed: 99,
    });
    const passCompact = toCompactVariant(passStandard);

    // Concurrent identical uploads
    const [r1, r2] = await Promise.all([
      device.uploadPass(passStandard),
      device.uploadPass(passStandard),
    ]);
    expect([200, 201]).toContain(r1.status);
    expect([200, 201]).toContain(r2.status);
    expect(r1.body?.receipt_id).toBeTruthy();
    expect(r2.body?.receipt_id).toBe(r1.body?.receipt_id);

    // Format-variant retry (samples_compact) produces identical canonical digest & receipt_id
    const rCompact = await device.uploadPass(passCompact);
    expect([200, 201]).toContain(rCompact.status);
    expect(rCompact.body?.receipt_id).toBe(r1.body?.receipt_id);

    // Exactly 1 pass and exact sample count
    const sampleCount = await withDb(async (client) => {
      const res = await client.query<{ c: string }>(
        'SELECT count(*)::text AS c FROM sheep_recording.weighing_samples WHERE pass_id = $1',
        [passStandard.pass_id]
      );
      return Number(res.rows[0].c);
    });
    expect(sampleCount).toBe(passStandard.last_sample_no - passStandard.first_sample_no + 1);
  });

  it('U-10: preserves original pass on 409 conflict, records upload_conflicts, quarantines conflicting pass in esp32-sim, and continues FIFO flush', async () => {
    const device = createDeviceClient();
    const sd = makeTempSdDir('u10-test-');
    const queue = new SdQueue(sd.dir);

    try {
      const tag = uniqueTag('90010');
      const original = generatePassPayload({
        tagCode: tag,
        weightKg: 30.0,
        measuredAt: new Date(Date.now() - 3000),
      });
      const initRes = await device.uploadPass(original);
      expect([200, 201]).toContain(initRes.status);

      // Two conflicting variants: modified weight & modified tag
      const badWeight = { ...original, local_weight_kg: 38.0 };
      const badTag = { ...original, original_tag: uniqueTag('90010X') };
      const validNext = generatePassPayload({
        tagCode: tag,
        weightKg: 30.6,
        measuredAt: new Date(Date.now() - 1000),
      });

      queue.enqueue(badWeight);
      queue.enqueue(badTag);
      queue.enqueue(validNext);

      const report = await device.flushQueue(queue);
      expect(report.results).toHaveLength(3);
      expect(report.results[0].httpStatus).toBe(409);
      expect(report.results[0].action).toBe('quarantined');
      expect(report.results[1].httpStatus).toBe(409);
      expect(report.results[1].action).toBe('quarantined');
      expect([200, 201]).toContain(report.results[2].httpStatus);
      expect(report.results[2].action).toBe('deleted');
      expect(queue.getQueueCount()).toBe(0);
      expect(queue.listQuarantine()).toHaveLength(2);

      // Verify DB preserved original weight and logged both conflicts in upload_conflicts
      const audit = await apiRequest<AuditPassDetailDto>(
        `/api/v1/audit/passes/${original.pass_id}`,
        { token: tester1Token }
      );
      expect(audit.status).toBe(200);
      expect(audit.data.local_weight_kg).toBe(30.0);
      expect(audit.data.conflicts.length).toBeGreaterThanOrEqual(2);
    } finally {
      sd.cleanup();
    }
  });

  it('U-11: enforces GiST overlap exclusion in DB and holds uncertain-clock passes outside official_weights', async () => {
    const device = createDeviceClient();
    const uncertainPass = generatePassPayload({
      tagCode: uniqueTag('90011C'),
      weightKg: 28.0,
      measuredAt: new Date(Date.now() - 1500),
      clockStatus: 'uncertain',
    });
    const res = await device.uploadPass(uncertainPass);
    expect([200, 201]).toContain(res.status);
    expect(res.body?.storage_state).toBe('stored');
    expect(res.body?.receipt_id).toBeTruthy();
    expect(res.body?.decision.outcome).toBe('untrusted_clock');

    const officialCount = await withDb(async (client) => {
      const r = await client.query<{ c: string }>(
        'SELECT count(*)::text AS c FROM sheep_recording.official_weights WHERE pass_id = $1',
        [uncertainPass.pass_id]
      );
      return Number(r.rows[0].c);
    });
    expect(officialCount).toBe(0);

    // Direct DB GiST exclusion test: overlapping tag intervals for same (farm_id, tag_code) MUST fail with 23P01
    const s1 = await createTestSheep(farmer1Token, { display_name: uniqueName('U11-S1') });
    const s2 = await createTestSheep(farmer1Token, { display_name: uniqueName('U11-S2') });
    const overlapTag = uniqueTag('90011G');

    let caughtCode: string | undefined;
    await withDb(async (client) => {
      await client.query(
        `
        INSERT INTO sheep_recording.tag_assignments
          (farm_id, sheep_id, tag_code, starts_at, ends_at, assigned_by, removed_by)
        VALUES ($1, $2, $3, '2026-10-01T00:00:00Z', '2026-10-10T00:00:00Z', $4, $4)
        `,
        [SEED_FARMS.FARM_1.farm_id, s1.sheep_id, overlapTag, SEED_USERS.FARMER_1.member_id]
      );
      try {
        await client.query(
          `
          INSERT INTO sheep_recording.tag_assignments
            (farm_id, sheep_id, tag_code, starts_at, ends_at, assigned_by, removed_by)
          VALUES ($1, $2, $3, '2026-10-05T00:00:00Z', '2026-10-15T00:00:00Z', $4, $4)
          `,
          [SEED_FARMS.FARM_1.farm_id, s2.sheep_id, overlapTag, SEED_USERS.FARMER_1.member_id]
        );
      } catch (err) {
        caughtCode = (err as { code?: string }).code;
      }
    });
    expect(caughtCode).toBe('23P01');
  });

  it('U-12: rejects invalid device keys (401 retaining queue), blocks cross-farm user access (403/404), and gates audit routes to tester/admin (403)', async () => {
    const sd = makeTempSdDir('u12-test-');
    const queue = new SdQueue(sd.dir);

    try {
      const badDevice = createDeviceClient({ deviceSecret: 'definitely-wrong-secret' });
      const pass = generatePassPayload({
        tagCode: uniqueTag('90012'),
        weightKg: 29.0,
        measuredAt: new Date(Date.now() - 1000),
      });
      queue.enqueue(pass);

      const report = await badDevice.flushQueue(queue, { skipPoll: true });
      expect(report.results[0].httpStatus).toBe(401);
      expect(report.results[0].action).toBe('retained_auth_error');
      expect(queue.getQueueCount()).toBe(1);

      // Cross-farm access denied
      const crossSheep = await apiRequest(`/api/v1/sheep/${SEED_SHEEP.D1.sheep_id}`, {
        token: farmer2Token,
      });
      expect([403, 404]).toContain(crossSheep.status);

      const crossScan = await apiRequest('/api/v1/scan-requests', {
        method: 'POST',
        token: farmer2Token,
        body: {
          sheep_id: SEED_SHEEP.D1.sheep_id,
          scale_id: SEED_SCALES.SCALE_TEST_01.scale_id,
          expected_assignment_id: null,
        },
      });
      expect([403, 404]).toContain(crossScan.status);

      // Farmer cannot access tester audit endpoints
      const farmerAudit = await apiRequest('/api/v1/audit/passes', { token: farmer1Token });
      expect(farmerAudit.status).toBe(403);
    } finally {
      sd.cleanup();
    }
  });

  it('U-13: persists offline queue on disk across separate esp32-sim CLI process restarts until verified receipt', async () => {
    const sd = makeTempSdDir('u13-cli-');
    const tsxCli = resolveTsxCli();
    const simCli = path.join(REPO_ROOT, 'esp32-sim', 'src', 'cli.ts');
    const apiUrl = getApiUrl();
    const tag = uniqueTag('90013');

    try {
      // Process 1: weigh offline -> saved on disk
      const weighOut = execFileSync(
        process.execPath,
        [
          tsxCli,
          simCli,
          'weigh',
          '--tag',
          tag,
          '--weight',
          '31.25',
          '--offline',
          '--compact',
          '--sd-dir',
          sd.dir,
          '--api-url',
          apiUrl,
        ],
        { encoding: 'utf8' }
      );
      const weighJson = JSON.parse(weighOut) as { event: string; queue_count: number; pass_id: string };
      expect(weighJson.event).toBe('queued_offline');
      expect(weighJson.queue_count).toBe(1);

      // Process 2: restart CLI and verify queue persisted on disk
      const statusOut = execFileSync(
        process.execPath,
        [tsxCli, simCli, 'status', '--sd-dir', sd.dir],
        { encoding: 'utf8' }
      );
      const statusJson = JSON.parse(statusOut) as {
        queue_count: number;
        queue: Array<{ pass_id: string }>;
      };
      expect(statusJson.queue_count).toBe(1);
      expect(statusJson.queue[0].pass_id).toBe(weighJson.pass_id);

      // Process 3: flush queue -> verified receipt deletes file
      const flushOut = execFileSync(
        process.execPath,
        [tsxCli, simCli, 'flush', '--sd-dir', sd.dir, '--api-url', apiUrl],
        { encoding: 'utf8' }
      );
      const flushJson = JSON.parse(flushOut) as {
        finalQueueCount: number;
        results: Array<{ action: string; receiptId: string }>;
      };
      expect(flushJson.finalQueueCount).toBe(0);
      expect(flushJson.results[0].action).toBe('deleted');
      expect(flushJson.results[0].receiptId).toBeTruthy();
    } finally {
      sd.cleanup();
    }
  });
});
