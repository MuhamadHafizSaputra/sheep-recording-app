import {
  createReproductionRecordSchema,
  type PregnancyResult,
  type ReproductionKind,
} from '@sheep/shared';
import { requireUserContext } from '@/lib/auth-user';
import { withTransaction } from '@/lib/db';
import {
  AppError,
  formatZodError,
  handleRouteError,
  jsonCreated,
  jsonOk,
  parseJsonBody,
  parseUuidParam,
} from '@/lib/http';
import { assertOptionalParentInFarm, assertSheepInFarm, stringsEqual } from '@/lib/records';
import { serializeMaintenanceRecord } from '@/lib/serializers';

export const dynamic = 'force-dynamic';

interface ReproductionRow {
  entry_id: string;
  farm_id: string;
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
}

export async function POST(
  request: Request,
  context: { params: Promise<{ sheepId: string }> }
) {
  try {
    const ctx = await requireUserContext(request);
    const { sheepId: rawSheepId } = await context.params;
    const damId = parseUuidParam(rawSheepId, 'sheepId');

    const rawBody = await parseJsonBody(request);
    const parsed = createReproductionRecordSchema.safeParse(rawBody);
    if (!parsed.success) {
      return formatZodError(parsed.error);
    }

    const input = parsed.data;
    if (input.dam_id && input.dam_id !== damId) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'dam_id di body harus sama dengan sheepId pada URL.',
        { field: 'dam_id' }
      );
    }
    if (input.sire_id && input.sire_id === damId) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Pejantan (sire_id) tidak boleh sama dengan induk (dam_id).',
        { field: 'sire_id' }
      );
    }

    const result = await withTransaction(async (client) => {
      await assertSheepInFarm(client, ctx.farmId, damId);
      await assertOptionalParentInFarm(client, ctx.farmId, input.sire_id, 'sire_id');

      const insertRes = await client.query<ReproductionRow>(
        `WITH inserted AS (
           INSERT INTO reproduction_records (
             entry_id, farm_id, dam_id, recorded_by, event_date, kind,
             sire_id, mating_method, pregnancy_result, total_born, born_alive, notes
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
           ON CONFLICT (entry_id) DO NOTHING
           RETURNING *
         )
         SELECT i.entry_id, i.farm_id, i.dam_id, i.recorded_by,
                fm.display_name AS recorded_by_name,
                i.event_date, i.recorded_at, i.kind, i.sire_id, i.mating_method,
                i.pregnancy_result, i.total_born, i.born_alive, i.notes,
                i.updated_at, i.updated_by
           FROM inserted i
           JOIN farm_members fm ON fm.farm_id = i.farm_id AND fm.member_id = i.recorded_by`,
        [
          input.entry_id,
          ctx.farmId,
          damId,
          ctx.memberId,
          input.event_date,
          input.kind,
          input.sire_id ?? null,
          input.mating_method ?? null,
          input.pregnancy_result ?? null,
          input.total_born ?? null,
          input.born_alive ?? null,
          input.notes ?? null,
        ]
      );

      if (insertRes.rows[0]) {
        return { created: true, row: insertRes.rows[0] };
      }

      const existingRes = await client.query<ReproductionRow>(
        `SELECT r.entry_id, r.farm_id, r.dam_id, r.recorded_by,
                fm.display_name AS recorded_by_name,
                r.event_date, r.recorded_at, r.kind, r.sire_id, r.mating_method,
                r.pregnancy_result, r.total_born, r.born_alive, r.notes,
                r.updated_at, r.updated_by
           FROM reproduction_records r
           JOIN farm_members fm ON fm.farm_id = r.farm_id AND fm.member_id = r.recorded_by
          WHERE r.entry_id = $1
          LIMIT 1`,
        [input.entry_id]
      );
      const existing = existingRes.rows[0];
      if (!existing) {
        throw new AppError(409, 'ENTRY_ID_CONFLICT', 'entry_id sudah digunakan oleh catatan lain.');
      }

      const matches =
        existing.farm_id === ctx.farmId &&
        existing.dam_id === damId &&
        existing.recorded_by === ctx.memberId &&
        existing.event_date === input.event_date &&
        existing.kind === input.kind &&
        stringsEqual(existing.sire_id, input.sire_id) &&
        stringsEqual(existing.mating_method, input.mating_method) &&
        stringsEqual(existing.pregnancy_result, input.pregnancy_result) &&
        (existing.total_born ?? null) === (input.total_born ?? null) &&
        (existing.born_alive ?? null) === (input.born_alive ?? null) &&
        stringsEqual(existing.notes, input.notes);

      if (!matches) {
        throw new AppError(
          409,
          'ENTRY_ID_CONFLICT',
          'entry_id sudah digunakan dengan isi catatan atau kepemilikan berbeda.'
        );
      }

      return { created: false, row: existing };
    });

    const dto = serializeMaintenanceRecord({
      entry_id: result.row.entry_id,
      category: 'reproduction',
      sheep_id: result.row.dam_id,
      event_date: result.row.event_date,
      recorded_at: result.row.recorded_at,
      recorded_by: result.row.recorded_by,
      recorded_by_name: result.row.recorded_by_name,
      updated_at: result.row.updated_at,
      updated_by: result.row.updated_by,
      kind: result.row.kind,
      detail: null,
      feed_name: null,
      amount: null,
      unit: null,
      lot_number: null,
      practitioner: null,
      reason_or_result: null,
      sire_id: result.row.sire_id,
      mating_method: result.row.mating_method,
      pregnancy_result: result.row.pregnancy_result,
      total_born: result.row.total_born,
      born_alive: result.row.born_alive,
      notes: result.row.notes,
    });

    return result.created ? jsonCreated(dto) : jsonOk(dto, 200);
  } catch (err) {
    return handleRouteError(err);
  }
}
