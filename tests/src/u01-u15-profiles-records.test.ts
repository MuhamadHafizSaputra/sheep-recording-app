import crypto from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  SEED_USERS,
  type MaintenanceRecordsResponseDto,
  type SheepDetailDto,
} from '@sheep/shared';
import {
  apiRequest,
  createTestSheep,
  devLogin,
  uniqueName,
  withDb,
} from './helpers';

describe('U-01 & U-15: Profiles, Maintenance Records, Idempotency & Access Control', () => {
  let farmer1Token = '';
  let farmer2Token = '';

  beforeAll(async () => {
    const f1 = await devLogin(SEED_USERS.FARMER_1.email);
    const f2 = await devLogin(SEED_USERS.FARMER_2.email);
    farmer1Token = f1.access_token;
    farmer2Token = f2.access_token;
  });

  it('U-01: creates untagged sheep, updates profile preserving permanent sheep_id, and saves health/feed/reproduction records isolated per sheep', async () => {
    const sheepA = await createTestSheep(farmer1Token, {
      display_name: uniqueName('U01-A'),
      identifying_marks: 'Tanda awal',
      sex: 'female',
    });
    const sheepB = await createTestSheep(farmer1Token, {
      display_name: uniqueName('U01-B'),
      sex: 'female',
    });
    expect(sheepA.active_assignment).toBeNull();

    // Update identifying marks & status — sheep_id must remain permanent.
    const patchRes = await apiRequest<SheepDetailDto>(`/api/v1/sheep/${sheepA.sheep_id}`, {
      method: 'PATCH',
      token: farmer1Token,
      body: {
        identifying_marks: 'Bercak hitam telinga kanan',
        status: 'active',
      },
    });
    expect(patchRes.status).toBe(200);
    expect(patchRes.data.sheep_id).toBe(sheepA.sheep_id);
    expect(patchRes.data.identifying_marks).toBe('Bercak hitam telinga kanan');

    // Health observation without diagnosis + vaccination.
    const obsId = crypto.randomUUID();
    const obsRes = await apiRequest(`/api/v1/sheep/${sheepA.sheep_id}/records/health`, {
      method: 'POST',
      token: farmer1Token,
      body: {
        entry_id: obsId,
        event_date: '2026-11-03',
        kind: 'observation',
        detail: 'Kaki kiri depan pincang',
      },
    });
    expect([200, 201]).toContain(obsRes.status);

    const vaxId = crypto.randomUUID();
    const vaxRes = await apiRequest(`/api/v1/sheep/${sheepA.sheep_id}/records/health`, {
      method: 'POST',
      token: farmer1Token,
      body: {
        entry_id: vaxId,
        event_date: '2026-11-04',
        kind: 'vaccination',
        detail: 'Vaksin Anthrax',
        amount: 2,
        unit: 'ml',
      },
    });
    expect([200, 201]).toContain(vaxRes.status);

    // Feed without amount (shared trough) + with amount & unit.
    const feedNoAmtId = crypto.randomUUID();
    const feedNoAmtRes = await apiRequest(`/api/v1/sheep/${sheepA.sheep_id}/records/feed`, {
      method: 'POST',
      token: farmer1Token,
      body: {
        entry_id: feedNoAmtId,
        event_date: '2026-11-05',
        feed_name: 'Rumput gajah',
        notes: 'Palung bersama',
      },
    });
    expect([200, 201]).toContain(feedNoAmtRes.status);

    const feedAmtId = crypto.randomUUID();
    const feedAmtRes = await apiRequest(`/api/v1/sheep/${sheepA.sheep_id}/records/feed`, {
      method: 'POST',
      token: farmer1Token,
      body: {
        entry_id: feedAmtId,
        event_date: '2026-11-06',
        feed_name: 'Konsentrat',
        amount: 250,
        unit: 'g',
      },
    });
    expect([200, 201]).toContain(feedAmtRes.status);

    // Reproduction birth record (twin lambs).
    const reproId = crypto.randomUUID();
    const reproRes = await apiRequest(`/api/v1/sheep/${sheepA.sheep_id}/records/reproduction`, {
      method: 'POST',
      token: farmer1Token,
      body: {
        entry_id: reproId,
        event_date: '2026-11-12',
        kind: 'birth',
        total_born: 2,
        born_alive: 2,
      },
    });
    expect([200, 201]).toContain(reproRes.status);

    // Verify records appear on sheepA ordered by event_date DESC, and NOT on sheepB.
    const listA = await apiRequest<MaintenanceRecordsResponseDto>(
      `/api/v1/sheep/${sheepA.sheep_id}/records`,
      { token: farmer1Token }
    );
    expect(listA.status).toBe(200);
    expect(listA.data.items.map((i) => i.entry_id)).toEqual([
      reproId,
      feedAmtId,
      feedNoAmtId,
      vaxId,
      obsId,
    ]);

    const listB = await apiRequest<MaintenanceRecordsResponseDto>(
      `/api/v1/sheep/${sheepB.sheep_id}/records`,
      { token: farmer1Token }
    );
    expect(listB.status).toBe(200);
    expect(listB.data.items).toHaveLength(0);
  });

  it('U-01: rejects invalid maintenance record inputs without polluting database', async () => {
    const sheep = await createTestSheep(farmer1Token, { display_name: uniqueName('U01-INV') });

    // Missing event_date
    const missingDate = await apiRequest(`/api/v1/sheep/${sheep.sheep_id}/records/feed`, {
      method: 'POST',
      token: farmer1Token,
      body: {
        entry_id: crypto.randomUUID(),
        feed_name: 'Rumput',
      },
    });
    expect([400, 422]).toContain(missingDate.status);

    // Negative feed amount
    const negFeed = await apiRequest(`/api/v1/sheep/${sheep.sheep_id}/records/feed`, {
      method: 'POST',
      token: farmer1Token,
      body: {
        entry_id: crypto.randomUUID(),
        event_date: '2026-11-05',
        feed_name: 'Konsentrat',
        amount: -100,
        unit: 'g',
      },
    });
    expect([400, 422]).toContain(negFeed.status);

    // Amount without unit
    const unpairedFeed = await apiRequest(`/api/v1/sheep/${sheep.sheep_id}/records/feed`, {
      method: 'POST',
      token: farmer1Token,
      body: {
        entry_id: crypto.randomUUID(),
        event_date: '2026-11-05',
        feed_name: 'Konsentrat',
        amount: 200,
      },
    });
    expect([400, 422]).toContain(unpairedFeed.status);

    // born_alive > total_born
    const invalidBirth = await apiRequest(`/api/v1/sheep/${sheep.sheep_id}/records/reproduction`, {
      method: 'POST',
      token: farmer1Token,
      body: {
        entry_id: crypto.randomUUID(),
        event_date: '2026-11-12',
        kind: 'birth',
        total_born: 2,
        born_alive: 3,
      },
    });
    expect([400, 422]).toContain(invalidBirth.status);

    const list = await apiRequest<MaintenanceRecordsResponseDto>(
      `/api/v1/sheep/${sheep.sheep_id}/records`,
      { token: farmer1Token }
    );
    expect(list.data.items).toHaveLength(0);
  });

  it('U-01: supports editing and soft-deleting maintenance records with audit trail', async () => {
    const sheep = await createTestSheep(farmer1Token, { display_name: uniqueName('U01-EDIT') });
    const entryId = crypto.randomUUID();

    const createRes = await apiRequest(`/api/v1/sheep/${sheep.sheep_id}/records/health`, {
      method: 'POST',
      token: farmer1Token,
      body: {
        entry_id: entryId,
        event_date: '2026-11-10',
        kind: 'observation',
        detail: 'Typo awal',
      },
    });
    expect([200, 201]).toContain(createRes.status);

    const editRes = await apiRequest(
      `/api/v1/sheep/${sheep.sheep_id}/records/health/${entryId}`,
      {
        method: 'PATCH',
        token: farmer1Token,
        body: { detail: 'Sudah diperbaiki' },
      }
    );
    expect(editRes.status).toBe(200);

    const delRes = await apiRequest(
      `/api/v1/sheep/${sheep.sheep_id}/records/health/${entryId}`,
      {
        method: 'DELETE',
        token: farmer1Token,
      }
    );
    expect(delRes.status).toBe(200);

    // Hidden from active timeline
    const active = await apiRequest<MaintenanceRecordsResponseDto>(
      `/api/v1/sheep/${sheep.sheep_id}/records`,
      { token: farmer1Token }
    );
    expect(active.data.items).toHaveLength(0);

    // Still preserved in DB with audit columns populated
    const dbRow = await withDb(async (client) => {
      const res = await client.query<{
        detail: string;
        updated_at: Date | null;
        updated_by: string | null;
        deleted_at: Date | null;
        deleted_by: string | null;
      }>(
        `
        SELECT detail, updated_at, updated_by, deleted_at, deleted_by
          FROM sheep_recording.health_records
         WHERE entry_id = $1
        `,
        [entryId]
      );
      return res.rows[0];
    });
    expect(dbRow).toBeDefined();
    expect(dbRow.detail).toBe('Sudah diperbaiki');
    expect(dbRow.updated_at).not.toBeNull();
    expect(dbRow.updated_by).toBe(SEED_USERS.FARMER_1.member_id);
    expect(dbRow.deleted_at).not.toBeNull();
    expect(dbRow.deleted_by).toBe(SEED_USERS.FARMER_1.member_id);
  });

  it('U-15: enforces client-UUID entry_id idempotency, allows distinct entries with identical content, and rejects conflicting payload reuse', async () => {
    const sheep = await createTestSheep(farmer1Token, { display_name: uniqueName('U15-IDEM') });
    const entryId1 = crypto.randomUUID();
    const payload = {
      entry_id: entryId1,
      event_date: '2026-11-15',
      kind: 'vaccination',
      detail: 'Vaksin PMK',
      amount: 2,
      unit: 'ml',
    };

    const first = await apiRequest(`/api/v1/sheep/${sheep.sheep_id}/records/health`, {
      method: 'POST',
      token: farmer1Token,
      body: payload,
    });
    expect([200, 201]).toContain(first.status);

    // Exact retry simulating lost HTTP response -> idempotent 200, still 1 row.
    const retry = await apiRequest(`/api/v1/sheep/${sheep.sheep_id}/records/health`, {
      method: 'POST',
      token: farmer1Token,
      body: payload,
    });
    expect(retry.status).toBe(200);

    // Conflicting content with same entry_id -> 409 conflict.
    const conflict = await apiRequest(`/api/v1/sheep/${sheep.sheep_id}/records/health`, {
      method: 'POST',
      token: farmer1Token,
      body: { ...payload, detail: 'Obat berbeda' },
    });
    expect(conflict.status).toBe(409);

    // Separate intentional activity with identical content & NEW entry_id -> 2nd row created.
    const entryId2 = crypto.randomUUID();
    const second = await apiRequest(`/api/v1/sheep/${sheep.sheep_id}/records/health`, {
      method: 'POST',
      token: farmer1Token,
      body: { ...payload, entry_id: entryId2 },
    });
    expect([200, 201]).toContain(second.status);

    const list = await apiRequest<MaintenanceRecordsResponseDto>(
      `/api/v1/sheep/${sheep.sheep_id}/records`,
      { token: farmer1Token }
    );
    expect(list.data.items).toHaveLength(2);
    const ids = list.data.items.map((i) => i.entry_id).sort();
    expect(ids).toEqual([entryId1, entryId2].sort());
  });

  it('U-15: rejects unauthenticated requests (401) and cross-farm access (403/404)', async () => {
    const sheep = await createTestSheep(farmer1Token, { display_name: uniqueName('U15-AUTH') });

    const noAuth = await apiRequest(`/api/v1/sheep/${sheep.sheep_id}`);
    expect(noAuth.status).toBe(401);

    const badAuth = await apiRequest(`/api/v1/sheep/${sheep.sheep_id}`, {
      token: 'not-a-valid-jwt',
    });
    expect(badAuth.status).toBe(401);

    const crossRead = await apiRequest(`/api/v1/sheep/${sheep.sheep_id}`, {
      token: farmer2Token,
    });
    expect([403, 404]).toContain(crossRead.status);

    const crossWrite = await apiRequest(`/api/v1/sheep/${sheep.sheep_id}/records/health`, {
      method: 'POST',
      token: farmer2Token,
      body: {
        entry_id: crypto.randomUUID(),
        event_date: '2026-11-15',
        kind: 'observation',
        detail: 'Akses ilegal',
      },
    });
    expect([403, 404]).toContain(crossWrite.status);
  });
});
