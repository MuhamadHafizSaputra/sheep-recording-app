import { z } from 'zod';
import {
  uuidSchema,
  type AuditPassListResponseDto,
  type AuditPassSummaryDto,
  type ClockStatus,
  type PassDecisionOutcome,
} from '@sheep/shared';
import { requireRole, requireUserContext } from '@/lib/auth-user';
import { withClient } from '@/lib/db';
import { formatZodError, handleRouteError, jsonOk } from '@/lib/http';
import { toIso, toNumber } from '@/lib/serializers';

export const dynamic = 'force-dynamic';

const querySchema = z.object({
  pass_id: uuidSchema.optional(),
  scale_id: uuidSchema.optional(),
  original_tag: z.string().trim().min(1).optional(),
  outcome: z
    .enum(['official', 'no_assignment', 'ambiguous_assignment', 'untrusted_clock'])
    .optional(),
});

interface AuditPassRow {
  pass_id: string;
  scale_id: string;
  device_code: string;
  batch_id: string | null;
  original_tag: string;
  measured_at: Date;
  clock_status: ClockStatus;
  local_weight_kg: string;
  rule_version: string;
  contract_version: string;
  receipt_id: string;
  received_at: Date;
  outcome: PassDecisionOutcome;
  assignment_id: string | null;
  sheep_id: string | null;
  assignment_active_at_decision: boolean | null;
  sample_count: string | number;
  conflict_count: string | number;
}

export async function GET(request: Request) {
  try {
    const ctx = await requireUserContext(request);
    requireRole(ctx, ['tester', 'admin']);

    const url = new URL(request.url);
    const parsed = querySchema.safeParse({
      pass_id: url.searchParams.get('pass_id') ?? undefined,
      scale_id: url.searchParams.get('scale_id') ?? undefined,
      original_tag: url.searchParams.get('original_tag') ?? undefined,
      outcome: url.searchParams.get('outcome') ?? undefined,
    });
    if (!parsed.success) {
      return formatZodError(parsed.error);
    }

    const { pass_id, scale_id, original_tag, outcome } = parsed.data;

    const rows = await withClient(async (client) => {
      const params: unknown[] = [ctx.farmId];
      const conditions = ['p.farm_id = $1'];

      if (pass_id) {
        params.push(pass_id);
        conditions.push(`p.pass_id = $${params.length}`);
      }
      if (scale_id) {
        params.push(scale_id);
        conditions.push(`p.scale_id = $${params.length}`);
      }
      if (original_tag) {
        params.push(original_tag);
        conditions.push(`p.original_tag = $${params.length}`);
      }
      if (outcome) {
        params.push(outcome);
        conditions.push(`d.outcome = $${params.length}`);
      }

      const res = await client.query<AuditPassRow>(
        `SELECT p.pass_id,
                p.scale_id,
                s.device_code,
                p.batch_id,
                p.original_tag,
                p.measured_at,
                p.clock_status,
                p.local_weight_kg,
                p.rule_version,
                p.contract_version,
                p.receipt_id,
                p.received_at,
                d.outcome,
                d.assignment_id,
                ta.sheep_id,
                d.assignment_active_at_decision,
                (SELECT count(*) FROM weighing_samples ws WHERE ws.pass_id = p.pass_id) AS sample_count,
                (SELECT count(*) FROM upload_conflicts uc WHERE uc.pass_id = p.pass_id) AS conflict_count
           FROM weighing_passes p
           JOIN scales s ON s.scale_id = p.scale_id
           JOIN pass_decisions d ON d.pass_id = p.pass_id
           LEFT JOIN tag_assignments ta ON ta.assignment_id = d.assignment_id
          WHERE ${conditions.join(' AND ')}
          ORDER BY p.measured_at DESC, p.received_at DESC, p.pass_id DESC
          LIMIT 200`,
        params
      );
      return res.rows;
    });

    const items: AuditPassSummaryDto[] = rows.map((row) => ({
      pass_id: row.pass_id,
      scale_id: row.scale_id,
      device_code: row.device_code,
      batch_id: row.batch_id,
      original_tag: row.original_tag,
      measured_at: toIso(row.measured_at)!,
      clock_status: row.clock_status,
      local_weight_kg: toNumber(row.local_weight_kg) ?? 0,
      rule_version: row.rule_version,
      contract_version: row.contract_version,
      receipt_id: row.receipt_id,
      received_at: toIso(row.received_at)!,
      outcome: row.outcome,
      assignment_id: row.assignment_id,
      sheep_id: row.sheep_id,
      assignment_active_at_decision: row.assignment_active_at_decision,
      sample_count: Number(row.sample_count),
      conflict_count: Number(row.conflict_count),
    }));

    const body: AuditPassListResponseDto = { items };
    return jsonOk(body, 200);
  } catch (err) {
    return handleRouteError(err);
  }
}
