import {
  devicePassUploadSchema,
  expandCompactSamples,
  type DevicePassConflictResponseDto,
  type DevicePassStoredResponseDto,
  type PassDecisionOutcome,
} from '@sheep/shared';
import { requireDeviceContext } from '@/lib/auth-device';
import { withClient, withTransaction } from '@/lib/db';
import { getClockMaxFutureSkewSec } from '@/lib/env';
import { AppError, formatZodError, handleRouteError, jsonOk, parseJsonBody } from '@/lib/http';
import { toIso } from '@/lib/serializers';

export const dynamic = 'force-dynamic';

interface StorePassRow {
  storage_state: 'stored' | 'conflict';
  durable_receipt: string | null;
}

interface DecisionRow {
  outcome: PassDecisionOutcome;
  assignment_active_at_decision: boolean | null;
  server_time: Date;
}

export async function POST(request: Request) {
  try {
    const device = await requireDeviceContext(request);
    const rawBody = await parseJsonBody(request);
    const parsed = devicePassUploadSchema.safeParse(rawBody);
    if (!parsed.success) {
      return formatZodError(parsed.error);
    }

    const input = parsed.data;
    const expanded = expandCompactSamples(input);

    // Server future-skew guard for trusted-clock passes
    if (expanded.clock_status === 'trusted') {
      const maxSkewSec = getClockMaxFutureSkewSec();
      const measuredMs = Date.parse(expanded.measured_at);
      if (measuredMs > Date.now() + maxSkewSec * 1000) {
        throw new AppError(
          422,
          'VALIDATION_ERROR',
          `Timestamp measured_at melampaui batas waktu masa depan server (${maxSkewSec} detik) untuk clock_status 'trusted'.`,
          {
            field: 'measured_at',
            details: { max_future_skew_sec: maxSkewSec },
          }
        );
      }
    }

    // Run store_pass inside a transaction and commit before reading pass_decisions
    // because the complete_pass constraint trigger is DEFERRABLE INITIALLY DEFERRED.
    const storeResult = await withTransaction(async (client) => {
      await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))`, [
        expanded.pass_id,
      ]);

      const existingCheck = await client.query(
        `SELECT 1 FROM weighing_passes WHERE pass_id = $1 LIMIT 1`,
        [expanded.pass_id]
      );
      const existedBefore = (existingCheck.rowCount ?? 0) > 0;

      const res = await client.query<StorePassRow>(
        `SELECT storage_state, durable_receipt
           FROM sheep_recording.store_pass($1::uuid, $2::jsonb)`,
        [device.scaleId, JSON.stringify(expanded)]
      );
      const row = res.rows[0];
      if (!row) {
        throw new Error('store_pass did not return a result row');
      }

      return {
        existedBefore,
        storageState: row.storage_state,
        receiptId: row.durable_receipt,
      };
    });

    if (storeResult.storageState === 'conflict') {
      const conflictBody: DevicePassConflictResponseDto = {
        pass_id: expanded.pass_id,
        storage_state: 'conflict',
        receipt_id: null,
        error: {
          code: 'PASS_PAYLOAD_CONFLICT',
          message:
            'Existing pass_id has a different canonical payload; original evidence preserved.',
        },
      };
      return jsonOk(conflictBody, 409);
    }

    if (!storeResult.receiptId) {
      throw new Error('store_pass returned stored state without receipt_id');
    }

    const decision = await withClient(async (client) => {
      const res = await client.query<DecisionRow>(
        `SELECT outcome, assignment_active_at_decision, clock_timestamp() AS server_time
           FROM pass_decisions
          WHERE pass_id = $1
          LIMIT 1`,
        [expanded.pass_id]
      );
      return res.rows[0] ?? null;
    });

    if (!decision) {
      throw new Error('pass_decisions row missing after committed store_pass');
    }

    const body: DevicePassStoredResponseDto = {
      pass_id: expanded.pass_id,
      storage_state: 'stored',
      receipt_id: storeResult.receiptId,
      decision: {
        outcome: decision.outcome,
        assignment_active_at_decision: decision.assignment_active_at_decision,
      },
      server_time: toIso(decision.server_time)!,
    };

    return jsonOk(body, storeResult.existedBefore ? 200 : 201);
  } catch (err) {
    return handleRouteError(err);
  }
}
