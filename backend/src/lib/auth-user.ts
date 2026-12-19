import { createClient } from '@supabase/supabase-js';
import { jwtVerify } from 'jose';
import { uuidSchema, type MemberRole } from '@sheep/shared';
import { withClient } from './db';
import { getAuthMode, getLocalJwtSecret, getSupabaseConfig } from './env';
import { AppError } from './http';

export interface UserContext {
  accountId: string;
  memberId: string;
  farmId: string;
  farmName: string;
  farmTimeZone: string;
  displayName: string;
  role: MemberRole;
}

function extractBearerToken(request: Request): string {
  const header = request.headers.get('authorization');
  if (!header) {
    throw new AppError(401, 'UNAUTHORIZED', 'Token autentikasi tidak ditemukan.');
  }
  const match = header.match(/^Bearer\s+(\S+)$/i);
  if (!match) {
    throw new AppError(401, 'UNAUTHORIZED', 'Format header Authorization harus Bearer <token>.');
  }
  return match[1];
}

async function verifyAccessToken(token: string): Promise<string> {
  const authMode = getAuthMode();

  if (authMode === 'local_jwt') {
    try {
      const { payload } = await jwtVerify(token, getLocalJwtSecret(), {
        algorithms: ['HS256'],
      });
      const sub = payload.sub;
      const parsed = uuidSchema.safeParse(sub);
      if (!parsed.success) {
        throw new AppError(401, 'UNAUTHORIZED', 'Token autentikasi tidak memuat subjek akun yang valid.');
      }
      return parsed.data;
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError(401, 'UNAUTHORIZED', 'Token autentikasi tidak valid atau telah kedaluwarsa.');
    }
  }

  const { url, anonKey } = getSupabaseConfig();
  const supabase = createClient(url, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });

  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Sesi autentikasi Supabase tidak valid atau telah kedaluwarsa.');
  }
  const parsed = uuidSchema.safeParse(data.user.id);
  if (!parsed.success) {
    throw new AppError(401, 'UNAUTHORIZED', 'ID pengguna autentikasi tidak valid.');
  }
  return parsed.data;
}

interface MembershipRow {
  member_id: string;
  farm_id: string;
  farm_name: string;
  farm_time_zone: string;
  display_name: string;
  role: MemberRole;
}

export async function requireUserContext(request: Request): Promise<UserContext> {
  const token = extractBearerToken(request);
  const accountId = await verifyAccessToken(token);

  const requestedFarmIdHeader = request.headers.get('x-farm-id')?.trim();
  let requestedFarmId: string | null = null;
  if (requestedFarmIdHeader) {
    const parsedFarm = uuidSchema.safeParse(requestedFarmIdHeader);
    if (!parsedFarm.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Header X-Farm-Id harus berformat UUID yang valid.', {
        field: 'X-Farm-Id',
      });
    }
    requestedFarmId = parsedFarm.data;
  }

  const row = await withClient(async (client) => {
    if (requestedFarmId) {
      const res = await client.query<MembershipRow>(
        `SELECT fm.member_id, fm.farm_id, f.name AS farm_name, f.time_zone AS farm_time_zone,
                fm.display_name, fm.role
           FROM farm_members fm
           JOIN farms f ON f.farm_id = fm.farm_id
          WHERE fm.account_id = $1
            AND fm.farm_id = $2
            AND fm.enabled = true
          LIMIT 1`,
        [accountId, requestedFarmId]
      );
      return res.rows[0] ?? null;
    }

    const res = await client.query<MembershipRow>(
      `SELECT fm.member_id, fm.farm_id, f.name AS farm_name, f.time_zone AS farm_time_zone,
              fm.display_name, fm.role
         FROM farm_members fm
         JOIN farms f ON f.farm_id = fm.farm_id
        WHERE fm.account_id = $1
          AND fm.enabled = true
        ORDER BY fm.created_at ASC, fm.farm_id ASC
        LIMIT 1`,
      [accountId]
    );
    return res.rows[0] ?? null;
  });

  if (!row) {
    throw new AppError(
      403,
      'FORBIDDEN_FARM',
      requestedFarmId
        ? 'Anda tidak memiliki akses aktif ke peternakan yang diminta.'
        : 'Akun Anda tidak terdaftar sebagai anggota aktif pada peternakan mana pun.'
    );
  }

  return {
    accountId,
    memberId: row.member_id,
    farmId: row.farm_id,
    farmName: row.farm_name,
    farmTimeZone: row.farm_time_zone,
    displayName: row.display_name,
    role: row.role,
  };
}

export function requireRole(ctx: UserContext, allowedRoles: readonly MemberRole[]): void {
  if (!allowedRoles.includes(ctx.role)) {
    throw new AppError(
      403,
      'FORBIDDEN_ROLE',
      'Peran akun Anda tidak memiliki izin untuk mengakses endpoint ini.'
    );
  }
}
