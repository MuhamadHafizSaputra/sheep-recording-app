import type { MeResponseDto, ScaleStatusDto } from '@sheep/shared';
import { requireUserContext } from '@/lib/auth-user';
import { withClient } from '@/lib/db';
import { handleRouteError, jsonOk } from '@/lib/http';
import { toIso } from '@/lib/serializers';

export const dynamic = 'force-dynamic';

interface ScaleRow {
  scale_id: string;
  device_code: string;
  display_name: string;
  firmware_version: string | null;
  last_seen_at: Date | null;
  reported_queue_count: number | null;
  queue_reported_at: Date | null;
}

export async function GET(request: Request) {
  try {
    const ctx = await requireUserContext(request);

    const scales = await withClient(async (client) => {
      const res = await client.query<ScaleRow>(
        `SELECT scale_id, device_code, display_name, firmware_version,
                last_seen_at, reported_queue_count, queue_reported_at
           FROM scales
          WHERE farm_id = $1
            AND enabled = true
          ORDER BY display_name ASC, scale_id ASC`,
        [ctx.farmId]
      );
      return res.rows;
    });

    const scaleDtos: ScaleStatusDto[] = scales.map((s) => ({
      scale_id: s.scale_id,
      device_code: s.device_code,
      display_name: s.display_name,
      firmware_version: s.firmware_version,
      last_seen_at: toIso(s.last_seen_at),
      reported_queue_count: s.reported_queue_count,
      queue_reported_at: toIso(s.queue_reported_at),
    }));

    const body: MeResponseDto = {
      member_id: ctx.memberId,
      account_id: ctx.accountId,
      display_name: ctx.displayName,
      role: ctx.role,
      farm: {
        farm_id: ctx.farmId,
        name: ctx.farmName,
        time_zone: ctx.farmTimeZone,
      },
      scales: scaleDtos,
    };

    return jsonOk(body, 200);
  } catch (err) {
    return handleRouteError(err);
  }
}
