import { requireUserContext } from '@/lib/auth-user';
import { withTransaction } from '@/lib/db';
import { AppError, handleRouteError, jsonOk, parseUuidParam } from '@/lib/http';
import { expireOverdueScanRequests } from '@/lib/scan-expiry';
import { serializeScanRequest, type ScanRequestRow } from '@/lib/serializers';

export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  context: { params: Promise<{ requestId: string }> }
) {
  try {
    const ctx = await requireUserContext(request);
    const { requestId: rawRequestId } = await context.params;
    const requestId = parseUuidParam(rawRequestId, 'requestId');

    const row = await withTransaction(async (client) => {
      await expireOverdueScanRequests(client, { farmId: ctx.farmId, requestId });

      const res = await client.query<ScanRequestRow>(
        `SELECT request_id, sheep_id, scale_id, expected_assignment_id, state,
                ready_expires_at, scan_expires_at, ready_at, busy_at,
                scanned_at, scanned_tag, saved_assignment_id, created_at
           FROM scan_requests
          WHERE farm_id = $1 AND request_id = $2
          LIMIT 1`,
        [ctx.farmId, requestId]
      );
      return res.rows[0] ?? null;
    });

    if (!row) {
      throw new AppError(404, 'SCAN_REQUEST_NOT_FOUND', 'Permintaan pemindaian tidak ditemukan.');
    }

    return jsonOk(serializeScanRequest(row), 200);
  } catch (err) {
    return handleRouteError(err);
  }
}
