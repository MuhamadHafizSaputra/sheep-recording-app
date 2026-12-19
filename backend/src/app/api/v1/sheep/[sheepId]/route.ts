import type { PoolClient } from 'pg';
import {
  updateSheepSchema,
  type BirthPrecision,
  type SheepDetailDto,
  type SheepSex,
  type SheepStatus,
} from '@sheep/shared';
import { requireUserContext } from '@/lib/auth-user';
import { withClient, withTransaction } from '@/lib/db';
import {
  AppError,
  formatZodError,
  handleRouteError,
  jsonOk,
  parseJsonBody,
  parseUuidParam,
} from '@/lib/http';
import { assertOptionalParentInFarm, hasEnabledAgeReference } from '@/lib/records';
import {
  serializeAgeAssessment,
  serializeTagAssignment,
  serializeWeightTrend,
  toIso,
  type AgeAssessmentRow,
  type TagAssignmentRow,
  type WeightTrendRow,
} from '@/lib/serializers';

export const dynamic = 'force-dynamic';

interface SheepRow {
  sheep_id: string;
  farm_id: string;
  display_name: string;
  identifying_marks: string | null;
  breed: string | null;
  sex: SheepSex | null;
  birth_date: string | null;
  birth_precision: BirthPrecision;
  status: SheepStatus;
  status_changed_at: Date | null;
  dam_id: string | null;
  sire_id: string | null;
  created_by: string | null;
  created_at: Date;
  updated_at: Date;
}

async function loadSheepDetail(
  client: PoolClient,
  farmId: string,
  sheepId: string
): Promise<SheepDetailDto | null> {
  const sheepRes = await client.query<SheepRow>(
    `SELECT sheep_id, farm_id, display_name, identifying_marks, breed, sex,
            birth_date, birth_precision, status, status_changed_at,
            dam_id, sire_id, created_by, created_at, updated_at
       FROM sheep
      WHERE farm_id = $1 AND sheep_id = $2
      LIMIT 1`,
    [farmId, sheepId]
  );
  const sheep = sheepRes.rows[0];
  if (!sheep) {
    return null;
  }

  const tagRes = await client.query<TagAssignmentRow>(
    `SELECT ta.assignment_id, ta.sheep_id, ta.tag_code, ta.starts_at, ta.ends_at,
            ta.assigned_by, fm_a.display_name AS assigned_by_name,
            ta.removed_by, fm_r.display_name AS removed_by_name
       FROM tag_assignments ta
       JOIN farm_members fm_a ON fm_a.farm_id = ta.farm_id AND fm_a.member_id = ta.assigned_by
       LEFT JOIN farm_members fm_r ON fm_r.farm_id = ta.farm_id AND fm_r.member_id = ta.removed_by
      WHERE ta.farm_id = $1 AND ta.sheep_id = $2 AND ta.ends_at IS NULL
      LIMIT 1`,
    [farmId, sheepId]
  );

  const parentIds = [sheep.dam_id, sheep.sire_id].filter(Boolean) as string[];
  const parentMap = new Map<string, string>();
  if (parentIds.length > 0) {
    const pRes = await client.query<{ sheep_id: string; display_name: string }>(
      `SELECT sheep_id, display_name
         FROM sheep
        WHERE farm_id = $1 AND sheep_id = ANY($2::uuid[])`,
      [farmId, parentIds]
    );
    for (const p of pRes.rows) {
      parentMap.set(p.sheep_id, p.display_name);
    }
  }

  const trendRes = await client.query<WeightTrendRow>(
    `SELECT previous_at, latest_at, previous_kg, latest_kg, change_pct, daily_gain_g
       FROM weight_trends
      WHERE farm_id = $1 AND sheep_id = $2
      LIMIT 1`,
    [farmId, sheepId]
  );

  const assessRes = await client.query<AgeAssessmentRow>(
    `SELECT assessment, age_days, reference_id, lower_kg, source, version
       FROM age_weight_assessments
      WHERE farm_id = $1 AND sheep_id = $2
      LIMIT 1`,
    [farmId, sheepId]
  );
  const hasRef = await hasEnabledAgeReference(client, farmId);

  return {
    sheep_id: sheep.sheep_id,
    farm_id: sheep.farm_id,
    display_name: sheep.display_name,
    identifying_marks: sheep.identifying_marks,
    breed: sheep.breed,
    sex: sheep.sex,
    birth_date: sheep.birth_date,
    birth_precision: sheep.birth_precision,
    status: sheep.status,
    status_changed_at: toIso(sheep.status_changed_at),
    dam_id: sheep.dam_id,
    sire_id: sheep.sire_id,
    created_by: sheep.created_by,
    created_at: toIso(sheep.created_at)!,
    updated_at: toIso(sheep.updated_at)!,
    active_assignment: tagRes.rows[0] ? serializeTagAssignment(tagRes.rows[0]) : null,
    dam: sheep.dam_id
      ? { sheep_id: sheep.dam_id, display_name: parentMap.get(sheep.dam_id) ?? '' }
      : null,
    sire: sheep.sire_id
      ? { sheep_id: sheep.sire_id, display_name: parentMap.get(sheep.sire_id) ?? '' }
      : null,
    trend: serializeWeightTrend(trendRes.rows[0]),
    age_assessment: serializeAgeAssessment(assessRes.rows[0], hasRef),
  };
}

export async function GET(
  request: Request,
  context: { params: Promise<{ sheepId: string }> }
) {
  try {
    const ctx = await requireUserContext(request);
    const { sheepId: rawSheepId } = await context.params;
    const sheepId = parseUuidParam(rawSheepId, 'sheepId');

    const detail = await withClient((client) => loadSheepDetail(client, ctx.farmId, sheepId));
    if (!detail) {
      throw new AppError(404, 'SHEEP_NOT_FOUND', 'Domba tidak ditemukan pada peternakan ini.');
    }

    return jsonOk(detail, 200);
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ sheepId: string }> }
) {
  try {
    const ctx = await requireUserContext(request);
    const { sheepId: rawSheepId } = await context.params;
    const sheepId = parseUuidParam(rawSheepId, 'sheepId');

    const rawBody = await parseJsonBody(request);
    const parsed = updateSheepSchema.safeParse(rawBody);
    if (!parsed.success) {
      return formatZodError(parsed.error);
    }

    const input = parsed.data;

    const detail = await withTransaction(async (client) => {
      const existingRes = await client.query<SheepRow>(
        `SELECT sheep_id, farm_id, display_name, identifying_marks, breed, sex,
                birth_date, birth_precision, status, status_changed_at,
                dam_id, sire_id, created_by, created_at, updated_at
           FROM sheep
          WHERE farm_id = $1 AND sheep_id = $2
          FOR UPDATE`,
        [ctx.farmId, sheepId]
      );
      const existing = existingRes.rows[0];
      if (!existing) {
        throw new AppError(404, 'SHEEP_NOT_FOUND', 'Domba tidak ditemukan pada peternakan ini.');
      }

      const nextBirthDate =
        input.birth_date !== undefined ? input.birth_date : existing.birth_date;
      const nextBirthPrecision =
        input.birth_precision !== undefined ? input.birth_precision : existing.birth_precision;

      if ((nextBirthDate !== null) !== (nextBirthPrecision !== 'unknown')) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          'Tanggal lahir dan tingkat kepastian tanggal lahir harus konsisten.',
          { field: 'birth_precision' }
        );
      }

      const nextDamId = input.dam_id !== undefined ? input.dam_id : existing.dam_id;
      const nextSireId = input.sire_id !== undefined ? input.sire_id : existing.sire_id;

      if (nextDamId === sheepId) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Domba tidak dapat menjadi induknya sendiri.', {
          field: 'dam_id',
        });
      }
      if (nextSireId === sheepId) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Domba tidak dapat menjadi pejantannya sendiri.', {
          field: 'sire_id',
        });
      }
      if (nextDamId && nextSireId && nextDamId === nextSireId) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          'Induk betina (dam_id) dan pejantan (sire_id) tidak boleh sama.',
          { field: 'sire_id' }
        );
      }

      if (input.dam_id !== undefined) {
        await assertOptionalParentInFarm(client, ctx.farmId, input.dam_id, 'dam_id');
      }
      if (input.sire_id !== undefined) {
        await assertOptionalParentInFarm(client, ctx.farmId, input.sire_id, 'sire_id');
      }

      const nextStatus = input.status ?? existing.status;
      const statusChanged = nextStatus !== existing.status;

      await client.query(
        `UPDATE sheep
            SET display_name = $3,
                identifying_marks = $4,
                breed = $5,
                sex = $6,
                birth_date = $7,
                birth_precision = $8,
                status = $9,
                status_changed_at = CASE WHEN $10 THEN clock_timestamp() ELSE status_changed_at END,
                dam_id = $11,
                sire_id = $12,
                updated_at = clock_timestamp()
          WHERE farm_id = $1 AND sheep_id = $2`,
        [
          ctx.farmId,
          sheepId,
          input.display_name ?? existing.display_name,
          input.identifying_marks !== undefined
            ? input.identifying_marks
            : existing.identifying_marks,
          input.breed !== undefined ? input.breed : existing.breed,
          input.sex !== undefined ? input.sex : existing.sex,
          nextBirthDate,
          nextBirthPrecision,
          nextStatus,
          statusChanged,
          nextDamId,
          nextSireId,
        ]
      );

      return loadSheepDetail(client, ctx.farmId, sheepId);
    });

    return jsonOk(detail!, 200);
  } catch (err) {
    return handleRouteError(err);
  }
}
