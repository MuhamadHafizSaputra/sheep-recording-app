import type {
  OfficialWeightDto,
  ScaleSyncStatusDto,
  SheepWeightsResponseDto,
} from '@sheep/shared';
import { requireUserContext } from '@/lib/auth-user';
import { withClient } from '@/lib/db';
import { handleRouteError, jsonOk, parseUuidParam } from '@/lib/http';
import { assertSheepInFarm, hasEnabledAgeReference } from '@/lib/records';
import {
  serializeAgeAssessment,
  serializeWeightTrend,
  toIso,
  toNumber,
  type AgeAssessmentRow,
  type WeightTrendRow,
} from '@/lib/serializers';

export const dynamic = 'force-dynamic';

interface OfficialWeightRow {
  pass_id: string;
  assignment_id: string;
  measured_at: Date;
  weight_kg: string;
  assignment_active_at_decision: boolean;
}

interface ScaleSyncRow {
  scale_id: string;
  display_name: string;
  reported_queue_count: number | null;
  queue_reported_at: Date | null;
  last_seen_at: Date | null;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ sheepId: string }> }
) {
  try {
    const ctx = await requireUserContext(request);
    const { sheepId: rawSheepId } = await context.params;
    const sheepId = parseUuidParam(rawSheepId, 'sheepId');

    const data = await withClient(async (client) => {
      await assertSheepInFarm(client, ctx.farmId, sheepId);

      const weightsRes = await client.query<OfficialWeightRow>(
        `SELECT pass_id, assignment_id, measured_at, weight_kg, assignment_active_at_decision
           FROM official_weights
          WHERE farm_id = $1 AND sheep_id = $2
          ORDER BY measured_at ASC, pass_id ASC`,
        [ctx.farmId, sheepId]
      );

      const trendRes = await client.query<WeightTrendRow>(
        `SELECT previous_at, latest_at, previous_kg, latest_kg, change_pct, daily_gain_g
           FROM weight_trends
          WHERE farm_id = $1 AND sheep_id = $2
          LIMIT 1`,
        [ctx.farmId, sheepId]
      );

      const assessRes = await client.query<AgeAssessmentRow>(
        `SELECT assessment, age_days, reference_id, lower_kg, source, version
           FROM age_weight_assessments
          WHERE farm_id = $1 AND sheep_id = $2
          LIMIT 1`,
        [ctx.farmId, sheepId]
      );

      const hasRef = await hasEnabledAgeReference(client, ctx.farmId);

      const scalesRes = await client.query<ScaleSyncRow>(
        `SELECT scale_id, display_name, reported_queue_count, queue_reported_at, last_seen_at
           FROM scales
          WHERE farm_id = $1 AND enabled = true
          ORDER BY display_name ASC, scale_id ASC`,
        [ctx.farmId]
      );

      const weights: OfficialWeightDto[] = weightsRes.rows.map((w) => ({
        pass_id: w.pass_id,
        assignment_id: w.assignment_id,
        measured_at: toIso(w.measured_at)!,
        weight_kg: toNumber(w.weight_kg) ?? 0,
        assignment_active_at_decision: w.assignment_active_at_decision,
      }));

      const scaleSyncStatus: Array<ScaleSyncStatusDto & { last_seen_at: string | null }> =
        scalesRes.rows.map((s) => ({
          scale_id: s.scale_id,
          display_name: s.display_name,
          reported_queue_count: s.reported_queue_count,
          queue_reported_at: toIso(s.queue_reported_at),
          last_seen_at: toIso(s.last_seen_at),
        }));

      const body: SheepWeightsResponseDto = {
        sheep_id: sheepId,
        weights,
        trend: serializeWeightTrend(trendRes.rows[0]),
        age_assessment: serializeAgeAssessment(assessRes.rows[0], hasRef),
        scale_sync_status: scaleSyncStatus,
      };
      return body;
    });

    return jsonOk(data, 200);
  } catch (err) {
    return handleRouteError(err);
  }
}
