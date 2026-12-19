import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  SEED_SCALES,
  SEED_USERS,
  type AuditPassListResponseDto,
  type SheepWeightsResponseDto,
} from '@sheep/shared';
import { generatePassPayload } from '../../esp32-sim/src/generator';
import { SdQueue } from '../../esp32-sim/src/sd-queue';
import {
  apiRequest,
  assignTagViaScanFlow,
  clearActiveScanRequests,
  createDeviceClient,
  createTestSheep,
  devLogin,
  makeTempSdDir,
  sleep,
  uniqueName,
  uniqueTag,
} from './helpers';

describe('U-05, U-07, U-14 & U-16: Reconciliation, Tag Replacement & Audit Traceability', () => {
  let farmer1Token = '';
  let tester1Token = '';
  const scaleId = SEED_SCALES.SCALE_TEST_01.scale_id;

  beforeAll(async () => {
    const f1 = await devLogin(SEED_USERS.FARMER_1.email);
    const t1 = await devLogin(SEED_USERS.TESTER_1.email);
    farmer1Token = f1.access_token;
    tester1Token = t1.access_token;
  });

  beforeEach(async () => {
    await clearActiveScanRequests(scaleId);
  });

  it('U-05: stores online stable passes as official weights and creates distinct records on re-weigh', async () => {
    const sheep = await createTestSheep(farmer1Token, { display_name: uniqueName('U05') });
    const device = createDeviceClient();
    const tag = uniqueTag('90005');

    await assignTagViaScanFlow({
      token: farmer1Token,
      sheepId: sheep.sheep_id,
      tagCode: tag,
      expectedAssignmentId: null,
    });

    await sleep(120);
    const p1 = generatePassPayload({
      tagCode: tag,
      weightKg: 30.2,
      measuredAt: new Date(Date.now() - 30),
    });
    const r1 = await device.uploadPass(p1);
    expect([200, 201]).toContain(r1.status);
    expect(r1.body?.decision.outcome).toBe('official');
    expect(r1.body?.decision.assignment_active_at_decision).toBe(true);

    await sleep(120);
    const p2 = generatePassPayload({
      tagCode: tag,
      weightKg: 30.5,
      measuredAt: new Date(Date.now() - 20),
    });
    const r2 = await device.uploadPass(p2);
    expect([200, 201]).toContain(r2.status);
    expect(r2.body?.pass_id).not.toBe(r1.body?.pass_id);

    const weights = await apiRequest<SheepWeightsResponseDto>(
      `/api/v1/sheep/${sheep.sheep_id}/weights`,
      { token: farmer1Token }
    );
    expect(weights.status).toBe(200);
    expect(weights.data.weights).toHaveLength(2);
    expect(weights.data.weights.map((w) => w.weight_kg)).toEqual([30.2, 30.5]);
  });

  it('U-07: reconciles delayed pass under reused tag to original sheep D1 while new pass belongs to D2, and holds boundary pass at ends_at', async () => {
    const d1 = await createTestSheep(farmer1Token, { display_name: uniqueName('U07-D1') });
    const d2 = await createTestSheep(farmer1Token, { display_name: uniqueName('U07-D2') });
    const device = createDeviceClient();
    const tagA = uniqueTag('90007');

    // Assign A to D1
    const assignD1 = await assignTagViaScanFlow({
      token: farmer1Token,
      sheepId: d1.sheep_id,
      tagCode: tagA,
      expectedAssignmentId: null,
    });

    await sleep(150);
    const delayedMeasuredAt = new Date(Date.now() - 20);
    const delayedPass = generatePassPayload({
      tagCode: tagA,
      weightKg: 29.4,
      measuredAt: delayedMeasuredAt,
    });

    await sleep(200);
    // Remove A from D1
    const removeRes = await apiRequest<{ removed_assignment_id: string; ends_at: string }>(
      `/api/v1/sheep/${d1.sheep_id}/tags/remove`,
      {
        method: 'POST',
        token: farmer1Token,
        body: { expected_assignment_id: assignD1.assignmentId },
      }
    );
    expect(removeRes.status).toBe(200);
    const removedAt = removeRes.data.ends_at;

    // Assign A to D2
    await sleep(120);
    await assignTagViaScanFlow({
      token: farmer1Token,
      sheepId: d2.sheep_id,
      tagCode: tagA,
      expectedAssignmentId: null,
    });

    // Weigh D2 under reused tag A
    await sleep(120);
    const d2Pass = generatePassPayload({
      tagCode: tagA,
      weightKg: 34.1,
      measuredAt: new Date(Date.now() - 20),
    });
    const d2Res = await device.uploadPass(d2Pass);
    expect(d2Res.body?.decision.outcome).toBe('official');

    // Upload D1's delayed pass now that A belongs to D2 -> MUST credit D1 with active=false
    const delayedRes = await device.uploadPass(delayedPass);
    expect([200, 201]).toContain(delayedRes.status);
    expect(delayedRes.body?.decision.outcome).toBe('official');
    expect(delayedRes.body?.decision.assignment_active_at_decision).toBe(false);

    // Upload pass measured RIGHT AT ends_at boundary -> [starts_at, ends_at) excludes ends_at!
    const boundaryPass = generatePassPayload({
      tagCode: tagA,
      weightKg: 31.0,
      measuredAt: removedAt,
    });
    const boundaryRes = await device.uploadPass(boundaryPass);
    expect([200, 201]).toContain(boundaryRes.status);
    expect(boundaryRes.body?.decision.outcome).toBe('no_assignment');

    const d1Weights = await apiRequest<SheepWeightsResponseDto>(
      `/api/v1/sheep/${d1.sheep_id}/weights`,
      { token: farmer1Token }
    );
    const d2Weights = await apiRequest<SheepWeightsResponseDto>(
      `/api/v1/sheep/${d2.sheep_id}/weights`,
      { token: farmer1Token }
    );
    expect(d1Weights.data.weights.map((w) => w.weight_kg)).toEqual([29.4]);
    expect(d1Weights.data.weights[0].assignment_active_at_decision).toBe(false);
    expect(d2Weights.data.weights.map((w) => w.weight_kg)).toEqual([34.1]);
  });

  it('U-14: delayed P1 behind tag replacement A->B with dropped receipt produces identical official history as online control order', async () => {
    const device = createDeviceClient();
    const sd = makeTempSdDir('u14-test-');
    const queue = new SdQueue(sd.dir);

    try {
      // --- Delayed sequence ---
      const sheepDelayed = await createTestSheep(farmer1Token, {
        display_name: uniqueName('U14-Delayed'),
      });
      const tagA = uniqueTag('90014A');
      const tagB = uniqueTag('90014B');

      const assignA = await assignTagViaScanFlow({
        token: farmer1Token,
        sheepId: sheepDelayed.sheep_id,
        tagCode: tagA,
        expectedAssignmentId: null,
      });

      await sleep(150);
      const p0 = generatePassPayload({
        tagCode: tagA,
        weightKg: 30.0,
        measuredAt: new Date(Date.now() - 20),
      });
      const p0Res = await device.uploadPass(p0);
      expect(p0Res.body?.decision.outcome).toBe('official');

      // Queue P1 offline under A
      await sleep(150);
      const p1 = generatePassPayload({
        tagCode: tagA,
        weightKg: 31.0,
        measuredAt: new Date(Date.now() - 20),
      });
      queue.enqueue(p1);

      // Replace A -> B while P1 is still queued
      await sleep(200);
      await assignTagViaScanFlow({
        token: farmer1Token,
        sheepId: sheepDelayed.sheep_id,
        tagCode: tagB,
        expectedAssignmentId: assignA.assignmentId,
      });

      // Queue P2 offline behind P1 under B
      await sleep(150);
      const p2 = generatePassPayload({
        tagCode: tagB,
        weightKg: 31.8,
        measuredAt: new Date(Date.now() - 20),
      });
      queue.enqueue(p2);

      // Flush P1 with dropped receipt simulation
      const dropFlush = await device.flushQueue(queue, { dropFirstReceipt: true });
      expect(dropFlush.results[0].action).toBe('retained_dropped_receipt');
      expect(queue.getQueueCount()).toBe(2);
      const originalReceiptId = dropFlush.results[0].receiptId;

      // Flush again: P1 retries idempotently, P2 uploads after it
      const finalFlush = await device.flushQueue(queue);
      expect(finalFlush.finalQueueCount).toBe(0);
      expect(finalFlush.results[0].receiptId).toBe(originalReceiptId);
      expect(finalFlush.results[0].outcome).toBe('official');
      expect(finalFlush.results[0].assignmentActiveAtDecision).toBe(false);
      expect(finalFlush.results[1].outcome).toBe('official');

      const delayedWeights = await apiRequest<SheepWeightsResponseDto>(
        `/api/v1/sheep/${sheepDelayed.sheep_id}/weights`,
        { token: farmer1Token }
      );

      // --- Online control sequence ---
      const sheepControl = await createTestSheep(farmer1Token, {
        display_name: uniqueName('U14-Control'),
      });
      const ctrlA = uniqueTag('90014CA');
      const ctrlB = uniqueTag('90014CB');

      const ctrlAssignA = await assignTagViaScanFlow({
        token: farmer1Token,
        sheepId: sheepControl.sheep_id,
        tagCode: ctrlA,
        expectedAssignmentId: null,
      });
      await sleep(120);
      await device.uploadPass(
        generatePassPayload({ tagCode: ctrlA, weightKg: 30.0, measuredAt: new Date(Date.now() - 20) })
      );
      await sleep(120);
      await device.uploadPass(
        generatePassPayload({ tagCode: ctrlA, weightKg: 31.0, measuredAt: new Date(Date.now() - 20) })
      );
      await sleep(120);
      await assignTagViaScanFlow({
        token: farmer1Token,
        sheepId: sheepControl.sheep_id,
        tagCode: ctrlB,
        expectedAssignmentId: ctrlAssignA.assignmentId,
      });
      await sleep(120);
      await device.uploadPass(
        generatePassPayload({ tagCode: ctrlB, weightKg: 31.8, measuredAt: new Date(Date.now() - 20) })
      );

      const controlWeights = await apiRequest<SheepWeightsResponseDto>(
        `/api/v1/sheep/${sheepControl.sheep_id}/weights`,
        { token: farmer1Token }
      );

      // Both histories must contain identical ordered weight sequences [30.0, 31.0, 31.8].
      expect(delayedWeights.data.weights.map((w) => w.weight_kg)).toEqual([30.0, 31.0, 31.8]);
      expect(controlWeights.data.weights.map((w) => w.weight_kg)).toEqual([30.0, 31.0, 31.8]);
    } finally {
      sd.cleanup();
    }
  });

  it('U-16: records unknown tags and unassigned-gap passes as no_assignment with zero silent drops in audit endpoint, and returns empty weights for unweighed sheep', async () => {
    const device = createDeviceClient();
    const emptySheep = await createTestSheep(farmer1Token, { display_name: uniqueName('U16-Empty') });

    const emptyWeights = await apiRequest<SheepWeightsResponseDto>(
      `/api/v1/sheep/${emptySheep.sheep_id}/weights`,
      { token: farmer1Token }
    );
    expect(emptyWeights.status).toBe(200);
    expect(emptyWeights.data.weights).toHaveLength(0);
    expect(emptyWeights.data.trend.status).toBe('insufficient_data');

    // Unknown tag
    const unknownTag = uniqueTag('90016U');
    const unknownPass = generatePassPayload({
      tagCode: unknownTag,
      weightKg: 26.5,
      measuredAt: new Date(Date.now() - 500),
    });
    const unknownRes = await device.uploadPass(unknownPass);
    expect([200, 201]).toContain(unknownRes.status);
    expect(unknownRes.body?.decision.outcome).toBe('no_assignment');

    // Pass measured BEFORE any assignment on tag
    const gapSheep = await createTestSheep(farmer1Token, { display_name: uniqueName('U16-Gap') });
    const gapTag = uniqueTag('90016G');
    const beforeAssignAt = new Date(Date.now() - 60_000);
    await assignTagViaScanFlow({
      token: farmer1Token,
      sheepId: gapSheep.sheep_id,
      tagCode: gapTag,
      expectedAssignmentId: null,
    });
    const beforePass = generatePassPayload({
      tagCode: gapTag,
      weightKg: 27.0,
      measuredAt: beforeAssignAt,
    });
    const beforeRes = await device.uploadPass(beforePass);
    expect([200, 201]).toContain(beforeRes.status);
    expect(beforeRes.body?.decision.outcome).toBe('no_assignment');

    // Verify both held passes are visible in tester audit endpoint
    const auditUnknown = await apiRequest<AuditPassListResponseDto>(
      `/api/v1/audit/passes?pass_id=${encodeURIComponent(unknownPass.pass_id)}`,
      { token: tester1Token }
    );
    expect(auditUnknown.status).toBe(200);
    expect(auditUnknown.data.items).toHaveLength(1);
    expect(auditUnknown.data.items[0].outcome).toBe('no_assignment');

    const auditGap = await apiRequest<AuditPassListResponseDto>(
      `/api/v1/audit/passes?pass_id=${encodeURIComponent(beforePass.pass_id)}`,
      { token: tester1Token }
    );
    expect(auditGap.status).toBe(200);
    expect(auditGap.data.items).toHaveLength(1);
    expect(auditGap.data.items[0].outcome).toBe('no_assignment');
  });
});
