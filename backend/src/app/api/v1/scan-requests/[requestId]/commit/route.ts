import { commitScanRequestSchema, type CommitScanResponseDto } from '@sheep/shared';
import { requireUserContext } from '@/lib/auth-user';
import { withTransaction } from '@/lib/db';
import {
  AppError,
  formatZodError,
  handleRouteError,
  jsonOk,
  parseJsonBody,
  parseUuidParam,
} from '@/lib/http';
import { expireOverdueScanRequests } from '@/lib/scan-expiry';
import { serializeTagAssignment, type TagAssignmentRow } from '@/lib/serializers';

export const dynamic = 'force-dynamic';

interface ScanLockRow {
  request_id: string;
  sheep_id: string;
  expected_assignment_id: string | null;
  state: string;
  scanned_tag: string | null;
  saved_assignment_id: string | null;
}

export async function POST(
  request: Request,
  context: { params: Promise<{ requestId: string }> }
) {
  try {
    const ctx = await requireUserContext(request);
    const { requestId: rawRequestId } = await context.params;
    const requestId = parseUuidParam(rawRequestId, 'requestId');

    const rawBody = await parseJsonBody(request);
    const parsed = commitScanRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return formatZodError(parsed.error);
    }

    const expectedAssignmentId = parsed.data.expected_assignment_id;

    const response = await withTransaction(async (client) => {
      // Serialize all tag mutations & reconciliation on the farm row (matches schema triggers).
      await client.query(`SELECT 1 FROM farms WHERE farm_id = $1 FOR NO KEY UPDATE`, [ctx.farmId]);

      await expireOverdueScanRequests(client, { farmId: ctx.farmId, requestId });

      const reqRes = await client.query<ScanLockRow>(
        `SELECT request_id, sheep_id, expected_assignment_id, state, scanned_tag, saved_assignment_id
           FROM scan_requests
          WHERE farm_id = $1 AND request_id = $2
          FOR UPDATE`,
        [ctx.farmId, requestId]
      );
      const scanReq = reqRes.rows[0];
      if (!scanReq) {
        throw new AppError(404, 'SCAN_REQUEST_NOT_FOUND', 'Permintaan pemindaian tidak ditemukan.');
      }

      // Idempotent retry when already saved
      if (scanReq.state === 'saved' && scanReq.saved_assignment_id) {
        const savedTagRes = await client.query<TagAssignmentRow>(
          `SELECT ta.assignment_id, ta.sheep_id, ta.tag_code, ta.starts_at, ta.ends_at,
                  ta.assigned_by, fm_a.display_name AS assigned_by_name,
                  ta.removed_by, fm_r.display_name AS removed_by_name
             FROM tag_assignments ta
             JOIN farm_members fm_a ON fm_a.farm_id = ta.farm_id AND fm_a.member_id = ta.assigned_by
             LEFT JOIN farm_members fm_r ON fm_r.farm_id = ta.farm_id AND fm_r.member_id = ta.removed_by
            WHERE ta.farm_id = $1 AND ta.assignment_id = $2
            LIMIT 1`,
          [ctx.farmId, scanReq.saved_assignment_id]
        );
        const savedTag = savedTagRes.rows[0];
        if (!savedTag) {
          throw new Error('Saved assignment referenced by scan_request is missing');
        }
        const body: CommitScanResponseDto = {
          request_id: scanReq.request_id,
          state: 'saved',
          saved_assignment_id: scanReq.saved_assignment_id,
          assignment: serializeTagAssignment(savedTag),
          closed_assignment_id: scanReq.expected_assignment_id,
        };
        return body;
      }

      if (scanReq.state !== 'scanned' || !scanReq.scanned_tag) {
        throw new AppError(
          409,
          'REQUEST_NOT_SCANNED',
          `Permintaan pemindaian belum memiliki hasil pindaian yang siap disimpan (status: ${scanReq.state}).`
        );
      }

      if (scanReq.expected_assignment_id !== expectedAssignmentId) {
        throw new AppError(
          409,
          'ASSIGNMENT_CONFLICT',
          'expected_assignment_id tidak sesuai dengan permintaan pemindaian.'
        );
      }

      const scannedTag = scanReq.scanned_tag.trim();

      const currentRes = await client.query<{ assignment_id: string; starts_at: Date }>(
        `SELECT assignment_id, starts_at
           FROM tag_assignments
          WHERE farm_id = $1 AND sheep_id = $2 AND ends_at IS NULL
          FOR UPDATE`,
        [ctx.farmId, scanReq.sheep_id]
      );
      const currentAssignment = currentRes.rows[0] ?? null;
      const currentAssignmentId = currentAssignment?.assignment_id ?? null;

      if (currentAssignmentId !== expectedAssignmentId) {
        throw new AppError(
          409,
          'ASSIGNMENT_CONFLICT',
          'Status tag aktif pada domba telah berubah sebelum tag baru disimpan.',
          {
            details: {
              expected_assignment_id: expectedAssignmentId,
              current_assignment_id: currentAssignmentId,
            },
          }
        );
      }

      const tagOwnerRes = await client.query<{ assignment_id: string; sheep_id: string }>(
        `SELECT assignment_id, sheep_id
           FROM tag_assignments
          WHERE farm_id = $1 AND tag_code = $2 AND ends_at IS NULL
          LIMIT 1`,
        [ctx.farmId, scannedTag]
      );
      if (tagOwnerRes.rows[0]) {
        throw new AppError(
          409,
          'TAG_ALREADY_ASSIGNED',
          'Tag RFID ini sedang aktif terpasang pada domba lain di peternakan ini.',
          {
            details: {
              tag_code: scannedTag,
              sheep_id: tagOwnerRes.rows[0].sheep_id,
            },
          }
        );
      }

      const nowRes = await client.query<{ effective_at: Date }>(
        `SELECT CASE
                  WHEN $1::uuid IS NULL THEN date_trunc('milliseconds', clock_timestamp())
                  ELSE (
                    SELECT GREATEST(
                             date_trunc('milliseconds', clock_timestamp()),
                             date_trunc('milliseconds', ta.starts_at) + interval '1 millisecond'
                           )
                      FROM tag_assignments ta
                     WHERE ta.assignment_id = $1::uuid
                  )
                END AS effective_at`,
        [currentAssignmentId]
      );
      const effectiveAt = nowRes.rows[0].effective_at;

      if (currentAssignment) {
        await client.query(
          `UPDATE tag_assignments
              SET ends_at = $3,
                  removed_by = $4
            WHERE farm_id = $1 AND assignment_id = $2`,
          [ctx.farmId, currentAssignment.assignment_id, effectiveAt, ctx.memberId]
        );
      }

      const insertRes = await client.query<TagAssignmentRow>(
        `INSERT INTO tag_assignments (
           farm_id, sheep_id, tag_code, starts_at, assigned_by
         )
         VALUES ($1, $2, $3, $4, $5)
         RETURNING assignment_id, sheep_id, tag_code, starts_at, ends_at, assigned_by, removed_by`,
        [ctx.farmId, scanReq.sheep_id, scannedTag, effectiveAt, ctx.memberId]
      );
      const newAssignment = insertRes.rows[0];

      await client.query(
        `UPDATE scan_requests
            SET state = 'saved',
                saved_assignment_id = $3
          WHERE farm_id = $1 AND request_id = $2`,
        [ctx.farmId, scanReq.request_id, newAssignment.assignment_id]
      );

      const body: CommitScanResponseDto = {
        request_id: scanReq.request_id,
        state: 'saved',
        saved_assignment_id: newAssignment.assignment_id,
        assignment: serializeTagAssignment({
          ...newAssignment,
          assigned_by_name: ctx.displayName,
          removed_by_name: null,
        }),
        closed_assignment_id: currentAssignmentId,
      };
      return body;
    });

    return jsonOk(response, 200);
  } catch (err) {
    return handleRouteError(err);
  }
}
