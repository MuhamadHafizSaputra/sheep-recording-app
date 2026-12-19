import { deviceScanResultRequestSchema, type DeviceScanResultResponseDto } from '@sheep/shared';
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

interface ResultRow {
  request_id: string;
  state: 'scanned';
  scanned_at: Date;
  scanned_tag: string;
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
    const parsed = deviceScanResultRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return formatZodError(parsed.error);
    }

    const scannedTag = parsed.data.scanned_tag;

    const outcome = await withTransaction(async (client) => {
      await expireOverdueScanRequests(client, {
        scaleId: device.scaleId,
        requestId,
      });

      const res = await client.query<ResultRow>(
        `WITH ts AS (SELECT clock_timestamp() AS now)
         UPDATE scan_requests sr
            SET state = 'scanned',
                scanned_at = ts.now,
                scanned_tag = btrim($3)
           FROM ts
          WHERE sr.request_id = $1
            AND sr.scale_id = $2
            AND sr.state = 'ready'
            AND ts.now >= sr.ready_at
            AND ts.now < sr.scan_expires_at
         RETURNING sr.request_id, sr.state, sr.scanned_at, sr.scanned_tag`,
        [requestId, device.scaleId, scannedTag]
      );

      if (res.rows[0]) {
        return { updated: res.rows[0], currentState: null as string | null };
      }

      const checkRes = await client.query<{ state: string }>(
        `SELECT state
           FROM scan_requests
          WHERE request_id = $1 AND scale_id = $2
          LIMIT 1`,
        [requestId, device.scaleId]
      );

      return { updated: null, currentState: checkRes.rows[0]?.state ?? null };
    });

    if (!outcome.updated) {
      if (outcome.currentState === 'cancelled') {
        throw new AppError(
          409,
          'REQUEST_CANCELLED',
          'Permintaan pemindaian telah dibatalkan oleh peternak.'
        );
      }
      if (outcome.currentState === 'expired') {
        throw new AppError(
          409,
          'REQUEST_EXPIRED',
          'Waktu pemindaian RFID telah habis; kembali ke mode penimbangan.'
        );
      }
      throw new AppError(
        409,
        'REQUEST_NOT_ACTIVE',
        'Permintaan pemindaian tidak berada dalam status ready pada timbangan ini.'
      );
    }

    const body: DeviceScanResultResponseDto = {
      request_id: outcome.updated.request_id,
      state: 'scanned',
      scanned_at: toIso(outcome.updated.scanned_at)!,
      scanned_tag: outcome.updated.scanned_tag,
    };
    return jsonOk(body, 200);
  } catch (err) {
    return handleRouteError(err);
  }
}
