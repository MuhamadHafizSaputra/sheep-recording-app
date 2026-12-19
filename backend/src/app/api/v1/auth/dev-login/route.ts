import { SignJWT } from 'jose';
import { z } from 'zod';
import { SEED_USERS_LIST, uuidSchema, type FarmDto, type MemberRole } from '@sheep/shared';
import { withClient } from '@/lib/db';
import { getAuthMode, getLocalJwtSecret } from '@/lib/env';
import { AppError, formatZodError, handleRouteError, jsonOk, parseJsonBody } from '@/lib/http';

export const dynamic = 'force-dynamic';

const localDevLoginSchema = z
  .object({
    email: z.string().trim().email().optional(),
    account_id: uuidSchema.optional(),
    password: z.string().min(1).optional(),
  })
  .refine((data) => Boolean(data.email || data.account_id), {
    message: 'email atau account_id wajib diisi.',
    path: ['email'],
  });

interface MembershipFarmRow {
  member_id: string;
  farm_id: string;
  name: string;
  time_zone: string;
  display_name: string;
  role: MemberRole;
}

export async function POST(request: Request) {
  try {
    if (getAuthMode() !== 'local_jwt') {
      throw new AppError(404, 'NOT_FOUND', 'Endpoint dev-login hanya tersedia pada mode AUTH_MODE=local_jwt.');
    }

    const rawBody = await parseJsonBody(request);
    const parsed = localDevLoginSchema.safeParse(rawBody);
    if (!parsed.success) {
      return formatZodError(parsed.error);
    }

    const { email, account_id } = parsed.data;
    const seedUser = SEED_USERS_LIST.find((u) => {
      if (account_id && u.account_id.toLowerCase() === account_id.toLowerCase()) {
        return true;
      }
      if (email && u.email.toLowerCase() === email.toLowerCase()) {
        return true;
      }
      return false;
    });

    if (!seedUser) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Akun pengujian tidak ditemukan.');
    }

    const memberships = await withClient(async (client) => {
      const res = await client.query<MembershipFarmRow>(
        `SELECT fm.member_id, fm.farm_id, f.name, f.time_zone, fm.display_name, fm.role
           FROM farm_members fm
           JOIN farms f ON f.farm_id = fm.farm_id
          WHERE fm.account_id = $1
            AND fm.enabled = true
          ORDER BY fm.created_at ASC, fm.farm_id ASC`,
        [seedUser.account_id]
      );
      return res.rows;
    });

    if (memberships.length === 0) {
      throw new AppError(
        403,
        'FORBIDDEN_FARM',
        'Akun pengujian belum terdaftar atau nonaktif di basis data.'
      );
    }

    const primary = memberships[0];
    const token = await new SignJWT({
      email: seedUser.email,
      role: primary.role,
      farm_id: primary.farm_id,
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(seedUser.account_id)
      .setIssuedAt()
      .setExpirationTime('24h')
      .sign(getLocalJwtSecret());

    const farms: Array<FarmDto & { member_id: string; role: MemberRole }> = memberships.map(
      (m) => ({
        farm_id: m.farm_id,
        name: m.name,
        time_zone: m.time_zone,
        member_id: m.member_id,
        role: m.role,
      })
    );

    return jsonOk(
      {
        access_token: token,
        token_type: 'Bearer' as const,
        user: {
          account_id: seedUser.account_id,
          email: seedUser.email,
          display_name: primary.display_name,
          role: primary.role,
          farm_id: primary.farm_id,
        },
        farms,
      },
      200
    );
  } catch (err) {
    return handleRouteError(err);
  }
}
