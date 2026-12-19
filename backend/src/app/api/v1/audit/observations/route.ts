import {
  createTrialObservationSchema,
  type LocalOutcome,
  type TrialObservationDto,
} from '@sheep/shared';
import { requireRole, requireUserContext } from '@/lib/auth-user';
import { withTransaction } from '@/lib/db';
import { AppError, formatZodError, handleRouteError, jsonCreated, parseJsonBody } from '@/lib/http';
import { toIso, toNumber } from '@/lib/serializers';

export const dynamic = 'force-dynamic';

interface ObservationRow {
  observation_id: string;
  farm_id: string;
  scale_id: string;
  pass_id: string | null;
  observer_id: string;
  observed_at: Date;
  local_attempt_ref: string | null;
  local_outcome: LocalOutcome;
  fully_on_platform: boolean | null;
  warning_count: number | null;
  reference_kg: string | null;
  evidence_ref: string | null;
  notes: string | null;
}

export async function POST(request: Request) {
  try {
    const ctx = await requireUserContext(request);
    requireRole(ctx, ['tester', 'admin']);

    const rawBody = await parseJsonBody(request);
    const parsed = createTrialObservationSchema.safeParse(rawBody);
    if (!parsed.success) {
      return formatZodError(parsed.error);
    }

    const input = parsed.data;

    const dto = await withTransaction(async (client) => {
      const scaleRes = await client.query(
        `SELECT 1 FROM scales WHERE farm_id = $1 AND scale_id = $2 LIMIT 1`,
        [ctx.farmId, input.scale_id]
      );
      if (scaleRes.rowCount === 0) {
        throw new AppError(404, 'SCALE_NOT_FOUND', 'Timbangan tidak ditemukan pada peternakan ini.', {
          field: 'scale_id',
        });
      }

      if (input.pass_id) {
        const passRes = await client.query(
          `SELECT 1 FROM weighing_passes WHERE farm_id = $1 AND pass_id = $2 LIMIT 1`,
          [ctx.farmId, input.pass_id]
        );
        if (passRes.rowCount === 0) {
          throw new AppError(404, 'PASS_NOT_FOUND', 'pass_id tidak ditemukan pada peternakan ini.', {
            field: 'pass_id',
          });
        }
      }

      const insertRes = await client.query<ObservationRow>(
        `INSERT INTO trial_observations (
           farm_id, scale_id, pass_id, observer_id, observed_at,
           local_attempt_ref, local_outcome, fully_on_platform,
           warning_count, reference_kg, evidence_ref, notes
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         RETURNING observation_id, farm_id, scale_id, pass_id, observer_id, observed_at,
                   local_attempt_ref, local_outcome, fully_on_platform,
                   warning_count, reference_kg, evidence_ref, notes`,
        [
          ctx.farmId,
          input.scale_id,
          input.pass_id ?? null,
          ctx.memberId,
          input.observed_at,
          input.local_attempt_ref ?? null,
          input.local_outcome,
          input.fully_on_platform ?? null,
          input.warning_count ?? null,
          input.reference_kg ?? null,
          input.evidence_ref ?? null,
          input.notes ?? null,
        ]
      );
      const row = insertRes.rows[0];
      const serialized: TrialObservationDto = {
        observation_id: row.observation_id,
        farm_id: row.farm_id,
        scale_id: row.scale_id,
        pass_id: row.pass_id,
        observer_id: row.observer_id,
        observed_at: toIso(row.observed_at)!,
        local_attempt_ref: row.local_attempt_ref,
        local_outcome: row.local_outcome,
        fully_on_platform: row.fully_on_platform,
        warning_count: row.warning_count,
        reference_kg: toNumber(row.reference_kg),
        evidence_ref: row.evidence_ref,
        notes: row.notes,
      };
      return serialized;
    });

    return jsonCreated(dto);
  } catch (err) {
    return handleRouteError(err);
  }
}
