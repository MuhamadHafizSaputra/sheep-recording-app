import { deviceScanAckRequestSchema, type DeviceScanAckResponseDto } from '@sheep/shared';
import { requireDeviceContext } from '@/lib/auth-device';
import { withTransaction } from '@/lib/db';
import {
  AppError,
  formatZodError,
  handleRouteError,
  jsonOk,
  parseJsonBody,
  parseUuidParam,
} from '@/lib/http';
import { expireOverdueScanRequests } from '@/lib/scan-expiry';
import { toIso } from '@/lib/serializers';

export const dynamic = 'force-dynamic';

interface AckRow {
  request_id: string;
  state: 'ready' | 'busy';
  scan_expires_at: Date | null;
}

export async function POST(
  request: Request,
  context: { params: Promise<{ requestId: string }> }
) {
  try {
    const device = await requireDeviceContext(request);
    const { requestId: rawRequestId } = await context.params;
    const requestId = parseUuidParam(rawRequestId, 'requestId');

    const rawBody = await parseJsonBody(request);
    const parsed = deviceScanAckRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return formatZodError(parsed.error);
    }

    const ackStatus = parsed.data.status;

    const updated = await withTransaction(async (client) => {
      await expireOverdueScanRequests(client, {
        scaleId: device.scaleId,
        requestId,
      });

      if (ackStatus === 'ready') {
        const res = await client.query<AckRow>(
          `WITH ts AS (SELECT clock_timestamp() AS now)
           UPDATE scan_requests sr
              SET state = 'ready',
                  ready_at = ts.now,
                  scan_expires_at = ts.now + interval '45 seconds'
             FROM ts
            WHERE sr.request_id = $1
              AND sr.scale_id = $2
              AND sr.state = 'waiting'
              AND ts.now >= sr.created_at
              AND ts.now < sr.ready_expires_at
           RETURNING sr.request_id, sr.state, sr.scan_expires_at`,
          [requestId, device.scaleId]
        );
        return res.rows[0] ?? null;
      }

      const res = await client.query<AckRow>(
        `WITH ts AS (SELECT clock_timestamp() AS now)
         UPDATE scan_requests sr
            SET state = 'busy',
                busy_at = ts.now
           FROM ts
          WHERE sr.request_id = $1
            AND sr.scale_id = $2
            AND sr.state = 'waiting'
            AND ts.now >= sr.created_at
            AND ts.now < sr.ready_expires_at
         RETURNING sr.request_id, sr.state, sr.scan_expires_at`,
        [requestId, device.scaleId]
      );
      return res.rows[0] ?? null;
    });

    if (!updated) {
      throw new AppError(
        409,
        'REQUEST_NOT_ACTIVE',
        'Permintaan pemindaian sudah kedaluwarsa, dibatalkan, atau telah dikonfirmasi.'
      );
    }

    const body: DeviceScanAckResponseDto =
      updated.state === 'ready'
        ? {
            request_id: updated.request_id,
            state: 'ready',
            scan_expires_at: toIso(updated.scan_expires_at)!,
          }
        : {
            request_id: updated.request_id,
            state: 'busy',
          };

    return jsonOk(body, 200);
  } catch (err) {
    return handleRouteError(err);
  }
}
