import type { HealthResponseDto } from '@sheep/shared';
import { getPool } from '@/lib/db';
import { getAuthMode } from '@/lib/env';
import { jsonOk } from '@/lib/http';

export const dynamic = 'force-dynamic';

export async function GET() {
  const authMode = getAuthMode();
  try {
    const res = await getPool().query<{ server_time: Date }>(
      'SELECT clock_timestamp() AS server_time'
    );
    const serverTime = res.rows[0]?.server_time?.toISOString() ?? new Date().toISOString();
    const body: HealthResponseDto = {
      status: 'ok',
      auth_mode: authMode,
      database: 'connected',
      server_time: serverTime,
    };
    return jsonOk(body, 200);
  } catch {
    const body: HealthResponseDto = {
      status: 'degraded',
      auth_mode: authMode,
      database: 'error',
      server_time: new Date().toISOString(),
    };
    return jsonOk(body, 503);
  }
}
