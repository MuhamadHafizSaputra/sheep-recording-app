import {
  createSheepSchema,
  sheepListQuerySchema,
  type BirthPrecision,
  type SheepDetailDto,
  type SheepListResponseDto,
  type SheepSex,
  type SheepStatus,
  type SheepSummaryDto,
} from '@sheep/shared';
import { requireUserContext } from '@/lib/auth-user';
import { withClient, withTransaction } from '@/lib/db';
import { formatZodError, handleRouteError, jsonCreated, jsonOk, parseJsonBody } from '@/lib/http';
import { assertOptionalParentInFarm, hasEnabledAgeReference } from '@/lib/records';
import {
  serializeAgeAssessment,
  serializeWeightTrend,
  toIso,
  toNumber,
  type AgeAssessmentRow,
  type WeightTrendRow,
} from '@/lib/serializers';

export const dynamic = 'force-dynamic';

interface SheepSummaryRow {
  sheep_id: string;
  display_name: string;
  identifying_marks: string | null;
  breed: string | null;
  sex: SheepSex | null;
  status: SheepStatus;
  active_tag_code: string | null;
  latest_weight_kg: string | null;
  latest_measured_at: Date | null;
}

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

export async function GET(request: Request) {
  try {
    const ctx = await requireUserContext(request);
    const url = new URL(request.url);
    const parsedQuery = sheepListQuerySchema.safeParse({
      q: url.searchParams.get('q') ?? undefined,
      status: url.searchParams.get('status') ?? undefined,
    });
    if (!parsedQuery.success) {
      return formatZodError(parsedQuery.error);
    }

    const { q, status } = parsedQuery.data;

    const rows = await withClient(async (client) => {
      const params: unknown[] = [ctx.farmId];
      const conditions = ['s.farm_id = $1'];

      if (status !== 'all') {
        params.push(status);
        conditions.push(`s.status = $${params.length}`);
      }

      if (q && q.length > 0) {
        params.push(`%${q}%`);
        const idx = params.length;
        conditions.push(
          `(s.display_name ILIKE $${idx} OR COALESCE(s.identifying_marks, '') ILIKE $${idx} OR COALESCE(ta.tag_code, '') ILIKE $${idx})`
        );
      }

      const res = await client.query<SheepSummaryRow>(
        `SELECT s.sheep_id,
                s.display_name,
                s.identifying_marks,
                s.breed,
                s.sex,
                s.status,
                ta.tag_code AS active_tag_code,
                wt.latest_kg AS latest_weight_kg,
                wt.latest_at AS latest_measured_at
           FROM sheep s
           LEFT JOIN tag_assignments ta
             ON ta.farm_id = s.farm_id
            AND ta.sheep_id = s.sheep_id
            AND ta.ends_at IS NULL
           LEFT JOIN weight_trends wt
             ON wt.farm_id = s.farm_id
            AND wt.sheep_id = s.sheep_id
          WHERE ${conditions.join(' AND ')}
          ORDER BY s.display_name ASC, s.created_at ASC`,
        params
      );
      return res.rows;
    });

    const items: SheepSummaryDto[] = rows.map((row) => ({
      sheep_id: row.sheep_id,
      display_name: row.display_name,
      identifying_marks: row.identifying_marks,
      breed: row.breed,
      sex: row.sex,
      status: row.status,
      active_tag_code: row.active_tag_code,
      latest_weight_kg: toNumber(row.latest_weight_kg),
      latest_measured_at: toIso(row.latest_measured_at),
    }));

    const body: SheepListResponseDto = { items };
    return jsonOk(body, 200);
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireUserContext(request);
    const rawBody = await parseJsonBody(request);
    const parsed = createSheepSchema.safeParse(rawBody);
    if (!parsed.success) {
      return formatZodError(parsed.error);
    }

    const input = parsed.data;

    const detail = await withTransaction(async (client) => {
      await assertOptionalParentInFarm(client, ctx.farmId, input.dam_id, 'dam_id');
      await assertOptionalParentInFarm(client, ctx.farmId, input.sire_id, 'sire_id');

      const insertRes = await client.query<SheepRow>(
        `INSERT INTO sheep (
            farm_id, display_name, identifying_marks, breed, sex,
            birth_date, birth_precision, dam_id, sire_id, created_by
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         RETURNING sheep_id, farm_id, display_name, identifying_marks, breed, sex,
                   birth_date, birth_precision, status, status_changed_at,
                   dam_id, sire_id, created_by, created_at, updated_at`,
        [
          ctx.farmId,
          input.display_name,
          input.identifying_marks ?? null,
          input.breed ?? null,
          input.sex ?? null,
          input.birth_date ?? null,
          input.birth_precision,
          input.dam_id ?? null,
          input.sire_id ?? null,
          ctx.memberId,
        ]
      );
      const sheep = insertRes.rows[0];

      const parentIds = [sheep.dam_id, sheep.sire_id].filter(Boolean) as string[];
      const parentMap = new Map<string, string>();
      if (parentIds.length > 0) {
        const pRes = await client.query<{ sheep_id: string; display_name: string }>(
          `SELECT sheep_id, display_name
             FROM sheep
            WHERE farm_id = $1 AND sheep_id = ANY($2::uuid[])`,
          [ctx.farmId, parentIds]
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
        [ctx.farmId, sheep.sheep_id]
      );
      const assessRes = await client.query<AgeAssessmentRow>(
        `SELECT assessment, age_days, reference_id, lower_kg, source, version
           FROM age_weight_assessments
          WHERE farm_id = $1 AND sheep_id = $2
          LIMIT 1`,
        [ctx.farmId, sheep.sheep_id]
      );
      const hasRef = await hasEnabledAgeReference(client, ctx.farmId);

      const dto: SheepDetailDto = {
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
        active_assignment: null,
        dam: sheep.dam_id
          ? { sheep_id: sheep.dam_id, display_name: parentMap.get(sheep.dam_id) ?? '' }
          : null,
        sire: sheep.sire_id
          ? { sheep_id: sheep.sire_id, display_name: parentMap.get(sheep.sire_id) ?? '' }
          : null,
        trend: serializeWeightTrend(trendRes.rows[0]),
        age_assessment: serializeAgeAssessment(assessRes.rows[0], hasRef),
      };
      return dto;
    });

    return jsonCreated(detail);
  } catch (err) {
    return handleRouteError(err);
  }
}
