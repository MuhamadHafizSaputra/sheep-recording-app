import { z } from 'zod';
import type { MaintenanceRecordsResponseDto } from '@sheep/shared';
import { requireUserContext } from '@/lib/auth-user';
import { withClient } from '@/lib/db';
import { formatZodError, handleRouteError, jsonOk, parseUuidParam } from '@/lib/http';
import { assertSheepInFarm } from '@/lib/records';
import { serializeMaintenanceRecord, type MaintenanceRecordRow } from '@/lib/serializers';

export const dynamic = 'force-dynamic';

const querySchema = z.object({
  category: z.enum(['all', 'health', 'feed', 'reproduction']).default('all'),
});

export async function GET(
  request: Request,
  context: { params: Promise<{ sheepId: string }> }
) {
  try {
    const ctx = await requireUserContext(request);
    const { sheepId: rawSheepId } = await context.params;
    const sheepId = parseUuidParam(rawSheepId, 'sheepId');

    const url = new URL(request.url);
    const parsedQuery = querySchema.safeParse({
      category: url.searchParams.get('category') ?? undefined,
    });
    if (!parsedQuery.success) {
      return formatZodError(parsedQuery.error);
    }

    const { category } = parsedQuery.data;

    const rows = await withClient(async (client) => {
      await assertSheepInFarm(client, ctx.farmId, sheepId);

      const parts: string[] = [];

      if (category === 'all' || category === 'health') {
        parts.push(`
          SELECT h.entry_id,
                 'health'::text AS category,
                 h.sheep_id,
                 h.event_date,
                 h.recorded_at,
                 h.recorded_by,
                 fm.display_name AS recorded_by_name,
                 h.updated_at,
                 h.updated_by,
                 h.kind,
                 h.detail,
                 NULL::text AS feed_name,
                 h.amount,
                 h.unit,
                 h.lot_number,
                 h.practitioner,
                 h.reason_or_result,
                 NULL::uuid AS sire_id,
                 NULL::text AS mating_method,
                 NULL::text AS pregnancy_result,
                 NULL::integer AS total_born,
                 NULL::integer AS born_alive,
                 h.notes
            FROM health_records h
            JOIN farm_members fm ON fm.farm_id = h.farm_id AND fm.member_id = h.recorded_by
           WHERE h.farm_id = $1
             AND h.sheep_id = $2
             AND h.deleted_at IS NULL
        `);
      }

      if (category === 'all' || category === 'feed') {
        parts.push(`
          SELECT f.entry_id,
                 'feed'::text AS category,
                 f.sheep_id,
                 f.event_date,
                 f.recorded_at,
                 f.recorded_by,
                 fm.display_name AS recorded_by_name,
                 f.updated_at,
                 f.updated_by,
                 NULL::text AS kind,
                 NULL::text AS detail,
                 f.feed_name,
                 f.amount,
                 f.unit,
                 NULL::text AS lot_number,
                 NULL::text AS practitioner,
                 NULL::text AS reason_or_result,
                 NULL::uuid AS sire_id,
                 NULL::text AS mating_method,
                 NULL::text AS pregnancy_result,
                 NULL::integer AS total_born,
                 NULL::integer AS born_alive,
                 f.notes
            FROM feed_records f
            JOIN farm_members fm ON fm.farm_id = f.farm_id AND fm.member_id = f.recorded_by
           WHERE f.farm_id = $1
             AND f.sheep_id = $2
             AND f.deleted_at IS NULL
        `);
      }

      if (category === 'all' || category === 'reproduction') {
        parts.push(`
          SELECT r.entry_id,
                 'reproduction'::text AS category,
                 r.dam_id AS sheep_id,
                 r.event_date,
                 r.recorded_at,
                 r.recorded_by,
                 fm.display_name AS recorded_by_name,
                 r.updated_at,
                 r.updated_by,
                 r.kind,
                 NULL::text AS detail,
                 NULL::text AS feed_name,
                 NULL::numeric AS amount,
                 NULL::text AS unit,
                 NULL::text AS lot_number,
                 NULL::text AS practitioner,
                 NULL::text AS reason_or_result,
                 r.sire_id,
                 r.mating_method,
                 r.pregnancy_result,
                 r.total_born,
                 r.born_alive,
                 r.notes
            FROM reproduction_records r
            JOIN farm_members fm ON fm.farm_id = r.farm_id AND fm.member_id = r.recorded_by
           WHERE r.farm_id = $1
             AND r.dam_id = $2
             AND r.deleted_at IS NULL
        `);
      }

      const sql = `
        SELECT * FROM (
          ${parts.join(' UNION ALL ')}
        ) timeline
        ORDER BY event_date DESC, recorded_at DESC, entry_id DESC
      `;
      const res = await client.query<MaintenanceRecordRow>(sql, [ctx.farmId, sheepId]);
      return res.rows;
    });

    const body: MaintenanceRecordsResponseDto = {
      sheep_id: sheepId,
      items: rows.map(serializeMaintenanceRecord),
    };
    return jsonOk(body, 200);
  } catch (err) {
    return handleRouteError(err);
  }
}
