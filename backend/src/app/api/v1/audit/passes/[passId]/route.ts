import type {
  AuditConflictDto,
  AuditPassDetailDto,
  AuditPassSampleDto,
  ClockStatus,
  PassDecisionOutcome,
} from '@sheep/shared';
import { requireRole, requireUserContext } from '@/lib/auth-user';
import { withClient } from '@/lib/db';
import { AppError, handleRouteError, jsonOk, parseUuidParam } from '@/lib/http';
import { toIso, toNumber } from '@/lib/serializers';

export const dynamic = 'force-dynamic';

interface AuditPassHeaderRow {
  pass_id: string;
  scale_id: string;
  device_code: string;
  batch_id: string | null;
  original_tag: string;
  measured_at: Date;
  clock_status: ClockStatus;
  first_sample_no: number;
  last_sample_no: number;
  window_start_no: number;
  window_end_no: number;
  local_weight_kg: string;
  rule_version: string;
  contract_version: string;
  raw_unit: string;
  receipt_id: string;
  received_at: Date;
  outcome: PassDecisionOutcome;
  assignment_id: string | null;
  sheep_id: string | null;
  assignment_active_at_decision: boolean | null;
  decided_at: Date;
}

interface SampleRow {
  sample_no: number;
  sampled_at: Date;
  raw_value: string;
}

interface ConflictRow {
  conflict_id: string;
  pass_id: string;
  sending_scale_id: string;
  received_at: Date;
  conflicting_digest_hex: string;
  submitted_evidence: Record<string, unknown>;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ passId: string }> }
) {
  try {
    const ctx = await requireUserContext(request);
    requireRole(ctx, ['tester', 'admin']);

    const { passId: rawPassId } = await context.params;
    const passId = parseUuidParam(rawPassId, 'passId');

    const detail = await withClient(async (client) => {
      const headerRes = await client.query<AuditPassHeaderRow>(
        `SELECT p.pass_id,
                p.scale_id,
                s.device_code,
                p.batch_id,
                p.original_tag,
                p.measured_at,
                p.clock_status,
                p.first_sample_no,
                p.last_sample_no,
                p.window_start_no,
                p.window_end_no,
                p.local_weight_kg,
                p.rule_version,
                p.contract_version,
                p.raw_unit,
                p.receipt_id,
                p.received_at,
                d.outcome,
                d.assignment_id,
                ta.sheep_id,
                d.assignment_active_at_decision,
                d.decided_at
           FROM weighing_passes p
           JOIN scales s ON s.scale_id = p.scale_id
           JOIN pass_decisions d ON d.pass_id = p.pass_id
           LEFT JOIN tag_assignments ta ON ta.assignment_id = d.assignment_id
          WHERE p.farm_id = $1 AND p.pass_id = $2
          LIMIT 1`,
        [ctx.farmId, passId]
      );
      const header = headerRes.rows[0];
      if (!header) {
        return null;
      }

      const samplesRes = await client.query<SampleRow>(
        `SELECT sample_no, sampled_at, raw_value
           FROM weighing_samples
          WHERE pass_id = $1
          ORDER BY sample_no ASC`,
        [passId]
      );

      const conflictsRes = await client.query<ConflictRow>(
        `SELECT conflict_id,
                pass_id,
                sending_scale_id,
                received_at,
                encode(conflicting_digest, 'hex') AS conflicting_digest_hex,
                submitted_evidence
           FROM upload_conflicts
          WHERE pass_id = $1
          ORDER BY received_at DESC, conflict_id DESC`,
        [passId]
      );

      const samples: AuditPassSampleDto[] = samplesRes.rows.map((s) => ({
        sample_no: s.sample_no,
        sampled_at: toIso(s.sampled_at)!,
        raw_value: toNumber(s.raw_value) ?? 0,
      }));

      const conflicts: AuditConflictDto[] = conflictsRes.rows.map((c) => ({
        conflict_id: c.conflict_id,
        pass_id: c.pass_id,
        sending_scale_id: c.sending_scale_id,
        received_at: toIso(c.received_at)!,
        conflicting_digest_hex: c.conflicting_digest_hex,
        submitted_evidence: c.submitted_evidence,
      }));

      const body: AuditPassDetailDto = {
        pass_id: header.pass_id,
        scale_id: header.scale_id,
        device_code: header.device_code,
        batch_id: header.batch_id,
        original_tag: header.original_tag,
        measured_at: toIso(header.measured_at)!,
        clock_status: header.clock_status,
        first_sample_no: header.first_sample_no,
        last_sample_no: header.last_sample_no,
        window_start_no: header.window_start_no,
        window_end_no: header.window_end_no,
        local_weight_kg: toNumber(header.local_weight_kg) ?? 0,
        rule_version: header.rule_version,
        contract_version: header.contract_version,
        raw_unit: header.raw_unit,
        receipt_id: header.receipt_id,
        received_at: toIso(header.received_at)!,
        outcome: header.outcome,
        assignment_id: header.assignment_id,
        sheep_id: header.sheep_id,
        assignment_active_at_decision: header.assignment_active_at_decision,
        decided_at: toIso(header.decided_at)!,
        sample_count: samples.length,
        conflict_count: conflicts.length,
        samples,
        conflicts,
      };
      return body;
    });

    if (!detail) {
      throw new AppError(404, 'PASS_NOT_FOUND', 'Catatan penimbangan tidak ditemukan pada peternakan ini.');
    }

    return jsonOk(detail, 200);
  } catch (err) {
    return handleRouteError(err);
  }
}
