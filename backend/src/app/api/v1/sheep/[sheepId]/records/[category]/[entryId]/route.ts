import {
  recordCategorySchema,
  updateFeedRecordSchema,
  updateHealthRecordSchema,
  updateReproductionRecordSchema,
  type FeedUnit,
  type HealthRecordKind,
  type PregnancyResult,
  type ReproductionKind,
} from '@sheep/shared';
import { requireUserContext } from '@/lib/auth-user';
import { withTransaction } from '@/lib/db';
import {
  AppError,
  formatZodError,
  handleRouteError,
  jsonOk,
  parseJsonBody,
  parseUuidParam,
} from '@/lib/http';
import { assertOptionalParentInFarm, assertSheepInFarm } from '@/lib/records';
import { serializeMaintenanceRecord } from '@/lib/serializers';

export const dynamic = 'force-dynamic';

interface HealthRow {
  entry_id: string;
  sheep_id: string;
  recorded_by: string;
  recorded_by_name: string;
  event_date: string;
  recorded_at: Date;
  kind: HealthRecordKind;
  detail: string;
  amount: string | null;
  unit: string | null;
  lot_number: string | null;
  practitioner: string | null;
  reason_or_result: string | null;
  notes: string | null;
  updated_at: Date | null;
  updated_by: string | null;
  deleted_at: Date | null;
}

interface FeedRow {
  entry_id: string;
  sheep_id: string;
  recorded_by: string;
  recorded_by_name: string;
  event_date: string;
  recorded_at: Date;
  feed_name: string;
  amount: string | null;
  unit: FeedUnit | null;
  notes: string | null;
  updated_at: Date | null;
  updated_by: string | null;
  deleted_at: Date | null;
}

interface ReproductionRow {
  entry_id: string;
  dam_id: string;
  recorded_by: string;
  recorded_by_name: string;
  event_date: string;
  recorded_at: Date;
  kind: ReproductionKind;
  sire_id: string | null;
  mating_method: string | null;
  pregnancy_result: PregnancyResult | null;
  total_born: number | null;
  born_alive: number | null;
  notes: string | null;
  updated_at: Date | null;
  updated_by: string | null;
  deleted_at: Date | null;
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ sheepId: string; category: string; entryId: string }> }
) {
  try {
    const ctx = await requireUserContext(request);
    const { sheepId: rawSheepId, category: rawCategory, entryId: rawEntryId } = await context.params;
    const sheepId = parseUuidParam(rawSheepId, 'sheepId');
    const entryId = parseUuidParam(rawEntryId, 'entryId');

    const catParsed = recordCategorySchema.safeParse(rawCategory);
    if (!catParsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Kategori catatan harus health, feed, atau reproduction.', {
        field: 'category',
      });
    }
    const category = catParsed.data;
    const rawBody = await parseJsonBody(request);

    if (category === 'health') {
      const parsed = updateHealthRecordSchema.safeParse(rawBody);
      if (!parsed.success) return formatZodError(parsed.error);
      const input = parsed.data;

      const updated = await withTransaction(async (client) => {
        await assertSheepInFarm(client, ctx.farmId, sheepId);
        const existingRes = await client.query<HealthRow>(
          `SELECT h.entry_id, h.sheep_id, h.recorded_by, fm.display_name AS recorded_by_name,
                  h.event_date, h.recorded_at, h.kind, h.detail, h.amount, h.unit,
                  h.lot_number, h.practitioner, h.reason_or_result, h.notes,
                  h.updated_at, h.updated_by, h.deleted_at
             FROM health_records h
             JOIN farm_members fm ON fm.farm_id = h.farm_id AND fm.member_id = h.recorded_by
            WHERE h.farm_id = $1 AND h.sheep_id = $2 AND h.entry_id = $3
            FOR UPDATE OF h`,
          [ctx.farmId, sheepId, entryId]
        );
        const existing = existingRes.rows[0];
        if (!existing) {
          throw new AppError(404, 'RECORD_NOT_FOUND', 'Catatan kesehatan tidak ditemukan.');
        }
        if (existing.deleted_at) {
          throw new AppError(409, 'RECORD_DELETED', 'Catatan yang sudah dihapus tidak dapat diubah.');
        }

        const nextKind = input.kind ?? existing.kind;
        const nextAmount =
          input.amount !== undefined ? input.amount : existing.amount !== null ? Number(existing.amount) : null;
        const nextUnit = input.unit !== undefined ? input.unit : existing.unit;

        if ((nextAmount !== null) !== (nextUnit !== null)) {
          throw new AppError(
            400,
            'VALIDATION_ERROR',
            'Jumlah (amount) dan satuan (unit) harus diisi berpasangan.',
            { field: nextAmount !== null ? 'unit' : 'amount' }
          );
        }
        if (nextAmount !== null && nextKind !== 'vaccination' && nextKind !== 'medication') {
          throw new AppError(
            400,
            'VALIDATION_ERROR',
            'Dosis hanya berlaku untuk jenis vaksinasi atau pengobatan.',
            { field: 'amount' }
          );
        }

        const res = await client.query<HealthRow>(
          `UPDATE health_records
              SET event_date = $4,
                  kind = $5,
                  detail = $6,
                  amount = $7,
                  unit = $8,
                  lot_number = $9,
                  practitioner = $10,
                  reason_or_result = $11,
                  notes = $12,
                  updated_at = clock_timestamp(),
                  updated_by = $13
            WHERE farm_id = $1 AND sheep_id = $2 AND entry_id = $3
            RETURNING entry_id, sheep_id, recorded_by, event_date, recorded_at, kind, detail,
                      amount, unit, lot_number, practitioner, reason_or_result, notes,
                      updated_at, updated_by, deleted_at`,
          [
            ctx.farmId,
            sheepId,
            entryId,
            input.event_date ?? existing.event_date,
            nextKind,
            input.detail ?? existing.detail,
            nextAmount,
            nextUnit,
            input.lot_number !== undefined ? input.lot_number : existing.lot_number,
            input.practitioner !== undefined ? input.practitioner : existing.practitioner,
            input.reason_or_result !== undefined ? input.reason_or_result : existing.reason_or_result,
            input.notes !== undefined ? input.notes : existing.notes,
            ctx.memberId,
          ]
        );
        return { ...res.rows[0], recorded_by_name: existing.recorded_by_name };
      });

      return jsonOk(
        serializeMaintenanceRecord({
          entry_id: updated.entry_id,
          category: 'health',
          sheep_id: updated.sheep_id,
          event_date: updated.event_date,
          recorded_at: updated.recorded_at,
          recorded_by: updated.recorded_by,
          recorded_by_name: updated.recorded_by_name,
          updated_at: updated.updated_at,
          updated_by: updated.updated_by,
          kind: updated.kind,
          detail: updated.detail,
          feed_name: null,
          amount: updated.amount,
          unit: updated.unit,
          lot_number: updated.lot_number,
          practitioner: updated.practitioner,
          reason_or_result: updated.reason_or_result,
          sire_id: null,
          mating_method: null,
          pregnancy_result: null,
          total_born: null,
          born_alive: null,
          notes: updated.notes,
        }),
        200
      );
    }

    if (category === 'feed') {
      const parsed = updateFeedRecordSchema.safeParse(rawBody);
      if (!parsed.success) return formatZodError(parsed.error);
      const input = parsed.data;

      const updated = await withTransaction(async (client) => {
        await assertSheepInFarm(client, ctx.farmId, sheepId);
        const existingRes = await client.query<FeedRow>(
          `SELECT f.entry_id, f.sheep_id, f.recorded_by, fm.display_name AS recorded_by_name,
                  f.event_date, f.recorded_at, f.feed_name, f.amount, f.unit, f.notes,
                  f.updated_at, f.updated_by, f.deleted_at
             FROM feed_records f
             JOIN farm_members fm ON fm.farm_id = f.farm_id AND fm.member_id = f.recorded_by
            WHERE f.farm_id = $1 AND f.sheep_id = $2 AND f.entry_id = $3
            FOR UPDATE OF f`,
          [ctx.farmId, sheepId, entryId]
        );
        const existing = existingRes.rows[0];
        if (!existing) {
          throw new AppError(404, 'RECORD_NOT_FOUND', 'Catatan pakan tidak ditemukan.');
        }
        if (existing.deleted_at) {
          throw new AppError(409, 'RECORD_DELETED', 'Catatan yang sudah dihapus tidak dapat diubah.');
        }

        const nextAmount =
          input.amount !== undefined ? input.amount : existing.amount !== null ? Number(existing.amount) : null;
        const nextUnit = input.unit !== undefined ? input.unit : existing.unit;

        if ((nextAmount !== null) !== (nextUnit !== null)) {
          throw new AppError(
            400,
            'VALIDATION_ERROR',
            'Jumlah pakan (amount) dan satuan (unit) harus diisi berpasangan.',
            { field: nextAmount !== null ? 'unit' : 'amount' }
          );
        }

        const res = await client.query<FeedRow>(
          `UPDATE feed_records
              SET event_date = $4,
                  feed_name = $5,
                  amount = $6,
                  unit = $7,
                  notes = $8,
                  updated_at = clock_timestamp(),
                  updated_by = $9
            WHERE farm_id = $1 AND sheep_id = $2 AND entry_id = $3
            RETURNING entry_id, sheep_id, recorded_by, event_date, recorded_at, feed_name,
                      amount, unit, notes, updated_at, updated_by, deleted_at`,
          [
            ctx.farmId,
            sheepId,
            entryId,
            input.event_date ?? existing.event_date,
            input.feed_name ?? existing.feed_name,
            nextAmount,
            nextUnit,
            input.notes !== undefined ? input.notes : existing.notes,
            ctx.memberId,
          ]
        );
        return { ...res.rows[0], recorded_by_name: existing.recorded_by_name };
      });

      return jsonOk(
        serializeMaintenanceRecord({
          entry_id: updated.entry_id,
          category: 'feed',
          sheep_id: updated.sheep_id,
          event_date: updated.event_date,
          recorded_at: updated.recorded_at,
          recorded_by: updated.recorded_by,
          recorded_by_name: updated.recorded_by_name,
          updated_at: updated.updated_at,
          updated_by: updated.updated_by,
          kind: null,
          detail: null,
          feed_name: updated.feed_name,
          amount: updated.amount,
          unit: updated.unit,
          lot_number: null,
          practitioner: null,
          reason_or_result: null,
          sire_id: null,
          mating_method: null,
          pregnancy_result: null,
          total_born: null,
          born_alive: null,
          notes: updated.notes,
        }),
        200
      );
    }

    // reproduction
    const parsed = updateReproductionRecordSchema.safeParse(rawBody);
    if (!parsed.success) return formatZodError(parsed.error);
    const input = parsed.data;

    const updated = await withTransaction(async (client) => {
      await assertSheepInFarm(client, ctx.farmId, sheepId);
      const existingRes = await client.query<ReproductionRow>(
        `SELECT r.entry_id, r.dam_id, r.recorded_by, fm.display_name AS recorded_by_name,
                r.event_date, r.recorded_at, r.kind, r.sire_id, r.mating_method,
                r.pregnancy_result, r.total_born, r.born_alive, r.notes,
                r.updated_at, r.updated_by, r.deleted_at
           FROM reproduction_records r
           JOIN farm_members fm ON fm.farm_id = r.farm_id AND fm.member_id = r.recorded_by
          WHERE r.farm_id = $1 AND r.dam_id = $2 AND r.entry_id = $3
          FOR UPDATE OF r`,
        [ctx.farmId, sheepId, entryId]
      );
      const existing = existingRes.rows[0];
      if (!existing) {
        throw new AppError(404, 'RECORD_NOT_FOUND', 'Catatan reproduksi tidak ditemukan.');
      }
      if (existing.deleted_at) {
        throw new AppError(409, 'RECORD_DELETED', 'Catatan yang sudah dihapus tidak dapat diubah.');
      }

      const nextKind = input.kind ?? existing.kind;
      const nextSireId = input.sire_id !== undefined ? input.sire_id : existing.sire_id;
      const nextMatingMethod =
        input.mating_method !== undefined ? input.mating_method : existing.mating_method;
      const nextPregnancyResult =
        input.pregnancy_result !== undefined ? input.pregnancy_result : existing.pregnancy_result;
      const nextTotalBorn = input.total_born !== undefined ? input.total_born : existing.total_born;
      const nextBornAlive = input.born_alive !== undefined ? input.born_alive : existing.born_alive;

      if (nextSireId === sheepId) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          'Pejantan (sire_id) tidak boleh sama dengan induk (dam_id).',
          { field: 'sire_id' }
        );
      }
      if (input.sire_id !== undefined) {
        await assertOptionalParentInFarm(client, ctx.farmId, input.sire_id, 'sire_id');
      }
      if (nextKind !== 'mating' && (nextSireId !== null || nextMatingMethod !== null)) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          'sire_id dan mating_method hanya berlaku untuk catatan perkawinan.',
          { field: 'kind' }
        );
      }
      if ((nextKind === 'pregnancy_check') !== (nextPregnancyResult !== null)) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          'pregnancy_result wajib diisi hanya untuk pemeriksaan kebuntingan.',
          { field: 'pregnancy_result' }
        );
      }
      if ((nextKind === 'birth') !== (nextTotalBorn !== null)) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          'total_born wajib diisi hanya untuk catatan kelahiran.',
          { field: 'total_born' }
        );
      }
      if (nextKind !== 'birth' && nextBornAlive !== null) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          'born_alive hanya berlaku untuk catatan kelahiran.',
          { field: 'born_alive' }
        );
      }
      if (nextBornAlive !== null && nextTotalBorn !== null && nextBornAlive > nextTotalBorn) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          'Jumlah lahir hidup (born_alive) tidak boleh melebihi total lahir (total_born).',
          { field: 'born_alive' }
        );
      }

      const res = await client.query<ReproductionRow>(
        `UPDATE reproduction_records
            SET event_date = $4,
                kind = $5,
                sire_id = $6,
                mating_method = $7,
                pregnancy_result = $8,
                total_born = $9,
                born_alive = $10,
                notes = $11,
                updated_at = clock_timestamp(),
                updated_by = $12
          WHERE farm_id = $1 AND dam_id = $2 AND entry_id = $3
          RETURNING entry_id, dam_id, recorded_by, event_date, recorded_at, kind,
                    sire_id, mating_method, pregnancy_result, total_born, born_alive,
                    notes, updated_at, updated_by, deleted_at`,
        [
          ctx.farmId,
          sheepId,
          entryId,
          input.event_date ?? existing.event_date,
          nextKind,
          nextSireId,
          nextMatingMethod,
          nextPregnancyResult,
          nextTotalBorn,
          nextBornAlive,
          input.notes !== undefined ? input.notes : existing.notes,
          ctx.memberId,
        ]
      );
      return { ...res.rows[0], recorded_by_name: existing.recorded_by_name };
    });

    return jsonOk(
      serializeMaintenanceRecord({
        entry_id: updated.entry_id,
        category: 'reproduction',
        sheep_id: updated.dam_id,
        event_date: updated.event_date,
        recorded_at: updated.recorded_at,
        recorded_by: updated.recorded_by,
        recorded_by_name: updated.recorded_by_name,
        updated_at: updated.updated_at,
        updated_by: updated.updated_by,
        kind: updated.kind,
        detail: null,
        feed_name: null,
        amount: null,
        unit: null,
        lot_number: null,
        practitioner: null,
        reason_or_result: null,
        sire_id: updated.sire_id,
        mating_method: updated.mating_method,
        pregnancy_result: updated.pregnancy_result,
        total_born: updated.total_born,
        born_alive: updated.born_alive,
        notes: updated.notes,
      }),
      200
    );
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ sheepId: string; category: string; entryId: string }> }
) {
  try {
    const ctx = await requireUserContext(request);
    const { sheepId: rawSheepId, category: rawCategory, entryId: rawEntryId } = await context.params;
    const sheepId = parseUuidParam(rawSheepId, 'sheepId');
    const entryId = parseUuidParam(rawEntryId, 'entryId');

    const catParsed = recordCategorySchema.safeParse(rawCategory);
    if (!catParsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Kategori catatan harus health, feed, atau reproduction.', {
        field: 'category',
      });
    }
    const category = catParsed.data;

    const deleted = await withTransaction(async (client) => {
      await assertSheepInFarm(client, ctx.farmId, sheepId);

      const table =
        category === 'health'
          ? 'health_records'
          : category === 'feed'
            ? 'feed_records'
            : 'reproduction_records';
      const ownerCol = category === 'reproduction' ? 'dam_id' : 'sheep_id';

      const res = await client.query<{ entry_id: string; deleted_at: Date }>(
        `UPDATE ${table}
            SET deleted_at = clock_timestamp(),
                deleted_by = $4
          WHERE farm_id = $1
            AND ${ownerCol} = $2
            AND entry_id = $3
            AND deleted_at IS NULL
          RETURNING entry_id, deleted_at`,
        [ctx.farmId, sheepId, entryId, ctx.memberId]
      );

      if (res.rows[0]) {
        return res.rows[0];
      }

      const checkRes = await client.query<{ deleted_at: Date | null }>(
        `SELECT deleted_at FROM ${table} WHERE farm_id = $1 AND ${ownerCol} = $2 AND entry_id = $3 LIMIT 1`,
        [ctx.farmId, sheepId, entryId]
      );
      if (checkRes.rowCount === 0) {
        throw new AppError(404, 'RECORD_NOT_FOUND', 'Catatan pemeliharaan tidak ditemukan.');
      }
      throw new AppError(409, 'RECORD_ALREADY_DELETED', 'Catatan pemeliharaan sudah dihapus sebelumnya.');
    });

    return jsonOk(
      {
        entry_id: deleted.entry_id,
        category,
        deleted_at: deleted.deleted_at.toISOString(),
      },
      200
    );
  } catch (err) {
    return handleRouteError(err);
  }
}
