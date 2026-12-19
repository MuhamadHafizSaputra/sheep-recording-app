import { requireUserContext } from '@/lib/auth-user';
import { withTransaction } from '@/lib/db';
import { AppError, handleRouteError, jsonOk, parseUuidParam } from '@/lib/http';
import { expireOverdueScanRequests } from '@/lib/scan-expiry';
import { serializeScanRequest, type ScanRequestRow } from '@/lib/serializers';

export const dynamic = 'force-dynamic';

export async function POST(
  request: Request,
  context: { params: Promise<{ requestId: string }> }
) {
  try {
    const ctx = await requireUserContext(request);
    const { requestId: rawRequestId } = await context.params;
    const requestId = parseUuidParam(rawRequestId, 'requestId');

    const updated = await withTransaction(async (client) => {
      await expireOverdueScanRequests(client, { farmId: ctx.farmId, requestId });

      const res = await client.query<ScanRequestRow>(
        `UPDATE scan_requests
            SET state = 'cancelled'
          WHERE farm_id = $1
            AND request_id = $2
            AND state IN ('waiting', 'ready', 'scanned')
          RETURNING request_id, sheep_id, scale_id, expected_assignment_id, state,
                    ready_expires_at, scan_expires_at, ready_at, busy_at,
                    scanned_at, scanned_tag, saved_assignment_id, created_at`,
        [ctx.farmId, requestId]
      );

      if (res.rows[0]) {
        return res.rows[0];
      }

      const checkRes = await client.query<{ state: string }>(
        `SELECT state FROM scan_requests WHERE farm_id = $1 AND request_id = $2 LIMIT 1`,
        [ctx.farmId, requestId]
      );
      if (checkRes.rowCount === 0) {
        throw new AppError(404, 'SCAN_REQUEST_NOT_FOUND', 'Permintaan pemindaian tidak ditemukan.');
      }

      throw new AppError(
        409,
        'REQUEST_NOT_CANCELLABLE',
        `Permintaan pemindaian dengan status '${checkRes.rows[0].state}' tidak dapat dibatalkan.`
      );
    });

    return jsonOk(serializeScanRequest(updated), 200);
  } catch (err) {
    return handleRouteError(err);
  }
}
