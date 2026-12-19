import { removeTagSchema, type RemoveTagResponseDto } from '@sheep/shared';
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
import { assertSheepInFarm } from '@/lib/records';

export const dynamic = 'force-dynamic';

export async function POST(
  request: Request,
  context: { params: Promise<{ sheepId: string }> }
) {
  try {
    const ctx = await requireUserContext(request);
    const { sheepId: rawSheepId } = await context.params;
    const sheepId = parseUuidParam(rawSheepId, 'sheepId');

    const rawBody = await parseJsonBody(request);
    const parsed = removeTagSchema.safeParse(rawBody);
    if (!parsed.success) {
      return formatZodError(parsed.error);
    }

    const expectedAssignmentId = parsed.data.expected_assignment_id;

    const result = await withTransaction(async (client) => {
      await client.query(`SELECT 1 FROM farms WHERE farm_id = $1 FOR NO KEY UPDATE`, [ctx.farmId]);
      await assertSheepInFarm(client, ctx.farmId, sheepId);

      const activeRes = await client.query<{ assignment_id: string }>(
        `SELECT assignment_id
           FROM tag_assignments
          WHERE farm_id = $1 AND sheep_id = $2 AND ends_at IS NULL
          FOR UPDATE`,
        [ctx.farmId, sheepId]
      );
      const current = activeRes.rows[0] ?? null;

      if (!current || current.assignment_id !== expectedAssignmentId) {
        throw new AppError(
          409,
          'ASSIGNMENT_CONFLICT',
          'Tag aktif pada domba tidak sesuai dengan expected_assignment_id atau sudah dilepas.',
          {
            details: {
              expected_assignment_id: expectedAssignmentId,
              current_assignment_id: current?.assignment_id ?? null,
            },
          }
        );
      }

      const updateRes = await client.query<{ assignment_id: string; ends_at: Date }>(
        `UPDATE tag_assignments
            SET ends_at = GREATEST(
                  date_trunc('milliseconds', clock_timestamp()),
                  date_trunc('milliseconds', starts_at) + interval '1 millisecond'
                ),
                removed_by = $3
          WHERE farm_id = $1 AND assignment_id = $2 AND ends_at IS NULL
          RETURNING assignment_id, ends_at`,
        [ctx.farmId, current.assignment_id, ctx.memberId]
      );
      return updateRes.rows[0];
    });

    const body: RemoveTagResponseDto = {
      removed_assignment_id: result.assignment_id,
      ends_at: result.ends_at.toISOString(),
    };
    return jsonOk(body, 200);
  } catch (err) {
    return handleRouteError(err);
  }
}
