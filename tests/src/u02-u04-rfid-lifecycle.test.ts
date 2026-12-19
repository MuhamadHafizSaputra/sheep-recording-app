import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  SEED_SCALES,
  SEED_USERS,
  type ScanRequestDto,
  type SheepTagsResponseDto,
} from '@sheep/shared';
import {
  apiRequest,
  assignTagViaScanFlow,
  clearActiveScanRequests,
  createDeviceClient,
  createTestSheep,
  devLogin,
  uniqueName,
  uniqueTag,
  withDb,
} from './helpers';

describe('U-02, U-03 & U-04: RFID Scan Lifecycle, Replacement & Concurrency', () => {
  let farmer1Token = '';
  const scaleId = SEED_SCALES.SCALE_TEST_01.scale_id;

  beforeAll(async () => {
    const f1 = await devLogin(SEED_USERS.FARMER_1.email);
    farmer1Token = f1.access_token;
  });

  beforeEach(async () => {
    await clearActiveScanRequests(scaleId);
  });

  it('U-02: completes first tag assignment only upon commit, recording actor and creating zero extra weighing passes', async () => {
    const sheep = await createTestSheep(farmer1Token, { display_name: uniqueName('U02') });
    const device = createDeviceClient();
    const tagA = uniqueTag('90002');

    const startRes = await apiRequest<ScanRequestDto>('/api/v1/scan-requests', {
      method: 'POST',
      token: farmer1Token,
      body: { sheep_id: sheep.sheep_id, scale_id: scaleId, expected_assignment_id: null },
    });
    expect([200, 201]).toContain(startRes.status);
    const requestId = startRes.data.request_id;

    const pollRes = await device.poll({ scaleState: 'idle', queuedPassCount: 0 });
    expect(pollRes.status).toBe(200);
    expect(pollRes.body?.active_scan_request?.request_id).toBe(requestId);

    const ackRes = await device.ackScanRequest(requestId, 'ready');
    expect(ackRes.status).toBe(200);
    expect(ackRes.body?.state).toBe('ready');

    const scanRes = await device.submitScanResult(requestId, tagA);
    expect(scanRes.status).toBe(200);

    // Before commit: ZERO tag assignments.
    const beforeTags = await apiRequest<SheepTagsResponseDto>(
      `/api/v1/sheep/${sheep.sheep_id}/tags`,
      { token: farmer1Token }
    );
    expect(beforeTags.data.items).toHaveLength(0);

    const passCountBefore = await withDb(async (client) => {
      const r = await client.query<{ c: string }>(
        'SELECT count(*)::text AS c FROM sheep_recording.weighing_passes WHERE original_tag = $1',
        [tagA]
      );
      return Number(r.rows[0].c);
    });
    expect(passCountBefore).toBe(0);

    // Commit assignment.
    const commitRes = await apiRequest(`/api/v1/scan-requests/${requestId}/commit`, {
      method: 'POST',
      token: farmer1Token,
      body: { expected_assignment_id: null },
    });
    expect([200, 201]).toContain(commitRes.status);

    const afterTags = await apiRequest<SheepTagsResponseDto>(
      `/api/v1/sheep/${sheep.sheep_id}/tags`,
      { token: farmer1Token }
    );
    expect(afterTags.data.active_assignment?.tag_code).toBe(tagA);
    expect(afterTags.data.active_assignment?.assigned_by).toBe(SEED_USERS.FARMER_1.member_id);

    const passCountAfter = await withDb(async (client) => {
      const r = await client.query<{ c: string }>(
        'SELECT count(*)::text AS c FROM sheep_recording.weighing_passes WHERE original_tag = $1',
        [tagA]
      );
      return Number(r.rows[0].c);
    });
    expect(passCountAfter).toBe(0);
  });

  it('U-03: handles busy ack, ready/scan timeouts, and user cancellation rejecting late device result with 409', async () => {
    const sheep = await createTestSheep(farmer1Token, { display_name: uniqueName('U03-STATES') });
    const device = createDeviceClient();

    // 1. Busy rejection
    const busyStart = await apiRequest<ScanRequestDto>('/api/v1/scan-requests', {
      method: 'POST',
      token: farmer1Token,
      body: { sheep_id: sheep.sheep_id, scale_id: scaleId, expected_assignment_id: null },
    });
    const busyAck = await device.ackScanRequest(busyStart.data.request_id, 'busy');
    expect(busyAck.status).toBe(200);
    expect(busyAck.body?.state).toBe('busy');
    const busyRead = await apiRequest<ScanRequestDto>(
      `/api/v1/scan-requests/${busyStart.data.request_id}`,
      { token: farmer1Token }
    );
    expect(busyRead.data.state).toBe('busy');

    // 2. Ready timeout (waiting past ready_expires_at -> expired)
    const readyTimeoutStart = await apiRequest<ScanRequestDto>('/api/v1/scan-requests', {
      method: 'POST',
      token: farmer1Token,
      body: { sheep_id: sheep.sheep_id, scale_id: scaleId, expected_assignment_id: null },
    });
    await withDb(async (client) => {
      await client.query(
        `
        UPDATE sheep_recording.scan_requests
           SET created_at = now() - interval '30 seconds',
               ready_expires_at = now() - interval '5 seconds'
         WHERE request_id = $1
        `,
        [readyTimeoutStart.data.request_id]
      );
    });
    const readyExpRead = await apiRequest<ScanRequestDto>(
      `/api/v1/scan-requests/${readyTimeoutStart.data.request_id}`,
      { token: farmer1Token }
    );
    expect(readyExpRead.data.state).toBe('expired');

    // 3. Scan timeout (ready past scan_expires_at -> expired)
    const scanTimeoutStart = await apiRequest<ScanRequestDto>('/api/v1/scan-requests', {
      method: 'POST',
      token: farmer1Token,
      body: { sheep_id: sheep.sheep_id, scale_id: scaleId, expected_assignment_id: null },
    });
    await device.ackScanRequest(scanTimeoutStart.data.request_id, 'ready');
    await withDb(async (client) => {
      await client.query(
        `
        UPDATE sheep_recording.scan_requests
           SET created_at = now() - interval '120 seconds',
               ready_expires_at = now() - interval '105 seconds',
               ready_at = now() - interval '110 seconds',
               scan_expires_at = now() - interval '10 seconds'
         WHERE request_id = $1
        `,
        [scanTimeoutStart.data.request_id]
      );
    });
    const lateAfterExp = await device.submitScanResult(
      scanTimeoutStart.data.request_id,
      uniqueTag('90003E')
    );
    expect(lateAfterExp.status).toBe(409);

    // 4. User cancel + late result rejected 409
    const cancelStart = await apiRequest<ScanRequestDto>('/api/v1/scan-requests', {
      method: 'POST',
      token: farmer1Token,
      body: { sheep_id: sheep.sheep_id, scale_id: scaleId, expected_assignment_id: null },
    });
    await device.ackScanRequest(cancelStart.data.request_id, 'ready');
    const cancelRes = await apiRequest(
      `/api/v1/scan-requests/${cancelStart.data.request_id}/cancel`,
      { method: 'POST', token: farmer1Token }
    );
    expect(cancelRes.status).toBe(200);

    const lateAfterCancel = await device.submitScanResult(
      cancelStart.data.request_id,
      uniqueTag('90003C')
    );
    expect(lateAfterCancel.status).toBe(409);

    // Profile must remain completely untagged.
    const tags = await apiRequest<SheepTagsResponseDto>(
      `/api/v1/sheep/${sheep.sheep_id}/tags`,
      { token: farmer1Token }
    );
    expect(tags.data.items).toHaveLength(0);
  });

  it('U-03: replaces tag A -> B atomically at one server timestamp and supports Lepas tag RFID', async () => {
    const sheep = await createTestSheep(farmer1Token, { display_name: uniqueName('U03-SWAP') });
    const tagA = uniqueTag('90003A');
    const tagB = uniqueTag('90003B');

    const assignA = await assignTagViaScanFlow({
      token: farmer1Token,
      sheepId: sheep.sheep_id,
      tagCode: tagA,
      expectedAssignmentId: null,
    });

    const assignB = await assignTagViaScanFlow({
      token: farmer1Token,
      sheepId: sheep.sheep_id,
      tagCode: tagB,
      expectedAssignmentId: assignA.assignmentId,
    });
    expect(assignB.closedAssignmentId).toBe(assignA.assignmentId);

    const tagsAfterSwap = await apiRequest<SheepTagsResponseDto>(
      `/api/v1/sheep/${sheep.sheep_id}/tags`,
      { token: farmer1Token }
    );
    const rowA = tagsAfterSwap.data.items.find((i) => i.assignment_id === assignA.assignmentId);
    const rowB = tagsAfterSwap.data.items.find((i) => i.assignment_id === assignB.assignmentId);
    expect(rowA?.ends_at).toBeTruthy();
    expect(Date.parse(rowA!.ends_at!)).toBe(Date.parse(rowB!.starts_at));
    expect(rowB?.ends_at).toBeNull();

    // Lepas tag RFID
    const removeRes = await apiRequest(`/api/v1/sheep/${sheep.sheep_id}/tags/remove`, {
      method: 'POST',
      token: farmer1Token,
      body: { expected_assignment_id: assignB.assignmentId },
    });
    expect(removeRes.status).toBe(200);

    const tagsAfterRemove = await apiRequest<SheepTagsResponseDto>(
      `/api/v1/sheep/${sheep.sheep_id}/tags`,
      { token: farmer1Token }
    );
    expect(tagsAfterRemove.data.active_assignment).toBeNull();
    expect(tagsAfterRemove.data.items).toHaveLength(2);
  });

  it('U-04: serializes concurrent scan requests, concurrent commits on stale expected_assignment_id, and duplicate active tag claims', async () => {
    const sheep1 = await createTestSheep(farmer1Token, { display_name: uniqueName('U04-S1') });
    const sheep2 = await createTestSheep(farmer1Token, { display_name: uniqueName('U04-S2') });
    const device = createDeviceClient();

    // 1. Concurrent scan requests on same scale -> max 1 succeeds.
    const [r1, r2] = await Promise.all([
      apiRequest<ScanRequestDto>('/api/v1/scan-requests', {
        method: 'POST',
        token: farmer1Token,
        body: { sheep_id: sheep1.sheep_id, scale_id: scaleId, expected_assignment_id: null },
      }),
      apiRequest<ScanRequestDto>('/api/v1/scan-requests', {
        method: 'POST',
        token: farmer1Token,
        body: { sheep_id: sheep2.sheep_id, scale_id: scaleId, expected_assignment_id: null },
      }),
    ]);
    const okCount = [r1, r2].filter((r) => r.status === 200 || r.status === 201).length;
    const conflictCount = [r1, r2].filter((r) => r.status === 409).length;
    expect(okCount).toBe(1);
    expect(conflictCount).toBe(1);

    await clearActiveScanRequests(scaleId);

    // 2. Assigning sheep1's active tag onto sheep2 -> 409 TAG_ALREADY_ASSIGNED.
    const sharedTag = uniqueTag('90004S');
    const a1 = await assignTagViaScanFlow({
      token: farmer1Token,
      sheepId: sheep1.sheep_id,
      tagCode: sharedTag,
      expectedAssignmentId: null,
    });

    const s2Req = await apiRequest<ScanRequestDto>('/api/v1/scan-requests', {
      method: 'POST',
      token: farmer1Token,
      body: { sheep_id: sheep2.sheep_id, scale_id: scaleId, expected_assignment_id: null },
    });
    await device.ackScanRequest(s2Req.data.request_id, 'ready');
    await device.submitScanResult(s2Req.data.request_id, sharedTag);
    const dupCommit = await apiRequest(`/api/v1/scan-requests/${s2Req.data.request_id}/commit`, {
      method: 'POST',
      token: farmer1Token,
      body: { expected_assignment_id: null },
    });
    expect(dupCommit.status).toBe(409);

    // 3. Concurrent commits with same expected_assignment_id (one succeeds, second gets 409).
    const replacementTag1 = uniqueTag('90004R1');
    const replacementTag2 = uniqueTag('90004R2');

    const reqA = await apiRequest<ScanRequestDto>('/api/v1/scan-requests', {
      method: 'POST',
      token: farmer1Token,
      body: {
        sheep_id: sheep1.sheep_id,
        scale_id: scaleId,
        expected_assignment_id: a1.assignmentId,
      },
    });
    await device.ackScanRequest(reqA.data.request_id, 'ready');
    await device.submitScanResult(reqA.data.request_id, replacementTag1);

    const reqB = await apiRequest<ScanRequestDto>('/api/v1/scan-requests', {
      method: 'POST',
      token: farmer1Token,
      body: {
        sheep_id: sheep1.sheep_id,
        scale_id: scaleId,
        expected_assignment_id: a1.assignmentId,
      },
    });
    await device.ackScanRequest(reqB.data.request_id, 'ready');
    await device.submitScanResult(reqB.data.request_id, replacementTag2);

    const [cA, cB] = await Promise.all([
      apiRequest(`/api/v1/scan-requests/${reqA.data.request_id}/commit`, {
        method: 'POST',
        token: farmer1Token,
        body: { expected_assignment_id: a1.assignmentId },
      }),
      apiRequest(`/api/v1/scan-requests/${reqB.data.request_id}/commit`, {
        method: 'POST',
        token: farmer1Token,
        body: { expected_assignment_id: a1.assignmentId },
      }),
    ]);
    const commitOk = [cA, cB].filter((r) => r.status === 200 || r.status === 201).length;
    const commitConflict = [cA, cB].filter((r) => r.status === 409).length;
    expect(commitOk).toBe(1);
    expect(commitConflict).toBe(1);
  });
});
