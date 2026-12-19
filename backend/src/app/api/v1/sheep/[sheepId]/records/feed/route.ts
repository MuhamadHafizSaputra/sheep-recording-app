import { createFeedRecordSchema, type FeedUnit } from '@sheep/shared';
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
import { assertSheepInFarm, numbersEqual, stringsEqual } from '@/lib/records';
import { serializeMaintenanceRecord } from '@/lib/serializers';

export const dynamic = 'force-dynamic';

interface FeedRow {
  entry_id: string;
  farm_id: string;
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
}

export async function POST(
  request: Request,
  context: { params: Promise<{ sheepId: string }> }
) {
  try {
    const ctx = await requireUserContext(request);
    const { sheepId: rawSheepId } = await context.params;
    const sheepId = parseUuidParam(rawSheepId, 'sheepId');

    const rawBody = await parseJsonBody(request);
    const parsed = createFeedRecordSchema.safeParse(rawBody);
    if (!parsed.success) {
      return formatZodError(parsed.error);
    }

    const input = parsed.data;

    const result = await withTransaction(async (client) => {
      await assertSheepInFarm(client, ctx.farmId, sheepId);

      const insertRes = await client.query<FeedRow>(
        `WITH inserted AS (
           INSERT INTO feed_records (
             entry_id, farm_id, sheep_id, recorded_by, event_date, feed_name,
             amount, unit, notes
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           ON CONFLICT (entry_id) DO NOTHING
           RETURNING *
         )
         SELECT i.entry_id, i.farm_id, i.sheep_id, i.recorded_by,
                fm.display_name AS recorded_by_name,
                i.event_date, i.recorded_at, i.feed_name, i.amount, i.unit, i.notes,
                i.updated_at, i.updated_by
           FROM inserted i
           JOIN farm_members fm ON fm.farm_id = i.farm_id AND fm.member_id = i.recorded_by`,
        [
          input.entry_id,
          ctx.farmId,
          sheepId,
          ctx.memberId,
          input.event_date,
          input.feed_name,
          input.amount ?? null,
          input.unit ?? null,
          input.notes ?? null,
        ]
      );

      if (insertRes.rows[0]) {
        return { created: true, row: insertRes.rows[0] };
      }

      const existingRes = await client.query<FeedRow>(
        `SELECT f.entry_id, f.farm_id, f.sheep_id, f.recorded_by,
                fm.display_name AS recorded_by_name,
                f.event_date, f.recorded_at, f.feed_name, f.amount, f.unit, f.notes,
                f.updated_at, f.updated_by
           FROM feed_records f
           JOIN farm_members fm ON fm.farm_id = f.farm_id AND fm.member_id = f.recorded_by
          WHERE f.entry_id = $1
          LIMIT 1`,
        [input.entry_id]
      );
      const existing = existingRes.rows[0];
      if (!existing) {
        throw new AppError(409, 'ENTRY_ID_CONFLICT', 'entry_id sudah digunakan oleh catatan lain.');
      }

      const matches =
        existing.farm_id === ctx.farmId &&
        existing.sheep_id === sheepId &&
        existing.recorded_by === ctx.memberId &&
        existing.event_date === input.event_date &&
        existing.feed_name === input.feed_name &&
        numbersEqual(existing.amount, input.amount) &&
        stringsEqual(existing.unit, input.unit) &&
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
      category: 'feed',
      sheep_id: result.row.sheep_id,
      event_date: result.row.event_date,
      recorded_at: result.row.recorded_at,
      recorded_by: result.row.recorded_by,
      recorded_by_name: result.row.recorded_by_name,
      updated_at: result.row.updated_at,
      updated_by: result.row.updated_by,
      kind: null,
      detail: null,
      feed_name: result.row.feed_name,
      amount: result.row.amount,
      unit: result.row.unit,
      lot_number: null,
      practitioner: null,
      reason_or_result: null,
      sire_id: null,
      mating_method: null,
      pregnancy_result: null,
      total_born: null,
      born_alive: null,
      notes: result.row.notes,
    });

    return result.created ? jsonCreated(dto) : jsonOk(dto, 200);
  } catch (err) {
    return handleRouteError(err);
  }
}
