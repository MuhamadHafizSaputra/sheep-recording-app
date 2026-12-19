import { devicePollRequestSchema, type DevicePollResponseDto } from '@sheep/shared';
import { requireDeviceContext } from '@/lib/auth-device';
import { withTransaction } from '@/lib/db';
import { formatZodError, handleRouteError, jsonOk, parseJsonBody } from '@/lib/http';
import { expireOverdueScanRequests } from '@/lib/scan-expiry';
import { toIso } from '@/lib/serializers';

export const dynamic = 'force-dynamic';

interface ActiveScanRow {
  request_id: string;
  state: 'waiting' | 'ready';
  ready_expires_at: Date;
  scan_expires_at: Date | null;
}

export async function POST(request: Request) {
  try {
    const device = await requireDeviceContext(request);
    const rawBody = await parseJsonBody(request);
    const parsed = devicePollRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return formatZodError(parsed.error);
    }

    const input = parsed.data;

    const result = await withTransaction(async (client) => {
      const serverTimeRes = await client.query<{ server_time: Date }>(
        `UPDATE scales
            SET last_seen_at = clock_timestamp(),
                firmware_version = COALESCE($2, firmware_version),
                reported_queue_count = CASE WHEN $3::integer IS NOT NULL THEN $3::integer ELSE reported_queue_count END,
                queue_reported_at = CASE WHEN $3::integer IS NOT NULL THEN clock_timestamp() ELSE queue_reported_at END,
                updated_at = clock_timestamp()
          WHERE scale_id = $1
          RETURNING clock_timestamp() AS server_time`,
        [
          device.scaleId,
          input.firmware_version ?? null,
          input.queued_pass_count ?? null,
        ]
      );

      await expireOverdueScanRequests(client, { scaleId: device.scaleId });

      const activeRes = await client.query<ActiveScanRow>(
        `SELECT request_id, state, ready_expires_at, scan_expires_at
           FROM scan_requests
          WHERE scale_id = $1
            AND state IN ('waiting', 'ready')
          ORDER BY created_at DESC
          LIMIT 1`,
        [device.scaleId]
      );

      const serverTime = toIso(serverTimeRes.rows[0]?.server_time ?? new Date())!;
      const active = activeRes.rows[0];

      const body: DevicePollResponseDto = {
        server_time: serverTime,
        active_scan_request: active
          ? {
              request_id: active.request_id,
              state: active.state,
              ready_expires_at: toIso(active.ready_expires_at)!,
              scan_expires_at: toIso(active.scan_expires_at),
            }
          : null,
      };
      return body;
    });

    return jsonOk(result, 200);
  } catch (err) {
    return handleRouteError(err);
  }
}
