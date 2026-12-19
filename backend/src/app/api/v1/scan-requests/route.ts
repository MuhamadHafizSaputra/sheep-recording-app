import { createScanRequestSchema } from '@sheep/shared';
import { requireUserContext } from '@/lib/auth-user';
import { withTransaction } from '@/lib/db';
import { AppError, formatZodError, handleRouteError, jsonCreated, parseJsonBody } from '@/lib/http';
import { assertSheepInFarm } from '@/lib/records';
import { expireOverdueScanRequests } from '@/lib/scan-expiry';
import { serializeScanRequest, type ScanRequestRow } from '@/lib/serializers';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const ctx = await requireUserContext(request);
    const rawBody = await parseJsonBody(request);
    const parsed = createScanRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return formatZodError(parsed.error);
    }

    const input = parsed.data;

    const created = await withTransaction(async (client) => {
      await assertSheepInFarm(client, ctx.farmId, input.sheep_id);

      const scaleRes = await client.query<{ scale_id: string }>(
        `SELECT scale_id
           FROM scales
          WHERE farm_id = $1 AND scale_id = $2 AND enabled = true
          LIMIT 1`,
        [ctx.farmId, input.scale_id]
      );
      if (scaleRes.rowCount === 0) {
        throw new AppError(404, 'SCALE_NOT_FOUND', 'Timbangan tidak ditemukan atau nonaktif pada peternakan ini.', {
          field: 'scale_id',
        });
      }

      const activeTagRes = await client.query<{ assignment_id: string }>(
        `SELECT assignment_id
           FROM tag_assignments
          WHERE farm_id = $1 AND sheep_id = $2 AND ends_at IS NULL
          LIMIT 1`,
        [ctx.farmId, input.sheep_id]
      );
      const currentAssignmentId = activeTagRes.rows[0]?.assignment_id ?? null;

      if (currentAssignmentId !== input.expected_assignment_id) {
        throw new AppError(
          409,
          'ASSIGNMENT_CONFLICT',
          'Status tag aktif pada domba telah berubah; muat ulang profil sebelum memindai.',
          {
            details: {
              expected_assignment_id: input.expected_assignment_id,
              current_assignment_id: currentAssignmentId,
            },
          }
        );
      }

      await expireOverdueScanRequests(client, { scaleId: input.scale_id });

      const insertRes = await client.query<ScanRequestRow>(
        `WITH ts AS (SELECT clock_timestamp() AS now)
         INSERT INTO scan_requests (
           farm_id, sheep_id, scale_id, requested_by, expected_assignment_id,
           created_at, ready_expires_at, state
         )
         SELECT $1, $2, $3, $4, $5, ts.now, ts.now + interval '15 seconds', 'waiting'
           FROM ts
         RETURNING request_id, sheep_id, scale_id, expected_assignment_id, state,
                   ready_expires_at, scan_expires_at, ready_at, busy_at,
                   scanned_at, scanned_tag, saved_assignment_id, created_at`,
        [ctx.farmId, input.sheep_id, input.scale_id, ctx.memberId, input.expected_assignment_id]
      );

      return insertRes.rows[0];
    });

    return jsonCreated(serializeScanRequest(created));
  } catch (err) {
    return handleRouteError(err);
  }
}
