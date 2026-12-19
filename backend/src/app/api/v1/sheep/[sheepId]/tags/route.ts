import type { SheepTagsResponseDto } from '@sheep/shared';
import { requireUserContext } from '@/lib/auth-user';
import { withClient } from '@/lib/db';
import { handleRouteError, jsonOk, parseUuidParam } from '@/lib/http';
import { assertSheepInFarm } from '@/lib/records';
import { serializeTagAssignment, type TagAssignmentRow } from '@/lib/serializers';

export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  context: { params: Promise<{ sheepId: string }> }
) {
  try {
    const ctx = await requireUserContext(request);
    const { sheepId: rawSheepId } = await context.params;
    const sheepId = parseUuidParam(rawSheepId, 'sheepId');

    const rows = await withClient(async (client) => {
      await assertSheepInFarm(client, ctx.farmId, sheepId);

      const res = await client.query<TagAssignmentRow>(
        `SELECT ta.assignment_id, ta.sheep_id, ta.tag_code, ta.starts_at, ta.ends_at,
                ta.assigned_by, fm_a.display_name AS assigned_by_name,
                ta.removed_by, fm_r.display_name AS removed_by_name
           FROM tag_assignments ta
           JOIN farm_members fm_a ON fm_a.farm_id = ta.farm_id AND fm_a.member_id = ta.assigned_by
           LEFT JOIN farm_members fm_r ON fm_r.farm_id = ta.farm_id AND fm_r.member_id = ta.removed_by
          WHERE ta.farm_id = $1 AND ta.sheep_id = $2
          ORDER BY ta.starts_at DESC, ta.assignment_id DESC`,
        [ctx.farmId, sheepId]
      );
      return res.rows;
    });

    const items = rows.map(serializeTagAssignment);
    const activeAssignment = items.find((item) => item.ends_at === null) ?? null;

    const body: SheepTagsResponseDto = {
      sheep_id: sheepId,
      active_assignment: activeAssignment,
      items,
    };
    return jsonOk(body, 200);
  } catch (err) {
    return handleRouteError(err);
  }
}
