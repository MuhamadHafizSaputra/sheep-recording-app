import crypto from 'node:crypto';
import { withClient } from './db';
import { AppError } from './http';

export interface DeviceContext {
  scaleId: string;
  farmId: string;
  deviceCode: string;
  displayName: string;
}

interface ScaleAuthRow {
  scale_id: string;
  farm_id: string;
  device_code: string;
  display_name: string;
  api_key_hash: Buffer;
  enabled: boolean;
}

/**
 * Authenticates an ESP32 scale using X-Device-Code and Authorization: Bearer <secret>.
 * Secrets are never logged (MT-02).
 */
export async function requireDeviceContext(request: Request): Promise<DeviceContext> {
  const deviceCode = request.headers.get('x-device-code')?.trim();
  if (!deviceCode) {
    throw new AppError(401, 'DEVICE_UNAUTHORIZED', 'Header X-Device-Code wajib diisi.');
  }

  const authHeader = request.headers.get('authorization');
  if (!authHeader) {
    throw new AppError(401, 'DEVICE_UNAUTHORIZED', 'Header Authorization perangkat wajib diisi.');
  }

  const match = authHeader.match(/^Bearer\s+(\S+)$/i);
  if (!match) {
    throw new AppError(401, 'DEVICE_UNAUTHORIZED', 'Format Authorization perangkat harus Bearer <secret>.');
  }

  const providedHash = crypto.createHash('sha256').update(match[1], 'utf8').digest();

  const scale = await withClient(async (client) => {
    const res = await client.query<ScaleAuthRow>(
      `SELECT scale_id, farm_id, device_code, display_name, api_key_hash, enabled
         FROM scales
        WHERE device_code = $1
        LIMIT 1`,
      [deviceCode]
    );
    return res.rows[0] ?? null;
  });

  if (!scale || !scale.enabled) {
    throw new AppError(401, 'DEVICE_UNAUTHORIZED', 'Kredensial perangkat tidak valid atau nonaktif.');
  }

  const storedHash = Buffer.isBuffer(scale.api_key_hash)
    ? scale.api_key_hash
    : Buffer.from(scale.api_key_hash);

  if (storedHash.length !== providedHash.length || !crypto.timingSafeEqual(storedHash, providedHash)) {
    throw new AppError(401, 'DEVICE_UNAUTHORIZED', 'Kredensial perangkat tidak valid atau nonaktif.');
  }

  return {
    scaleId: scale.scale_id,
    farmId: scale.farm_id,
    deviceCode: scale.device_code,
    displayName: scale.display_name,
  };
}
