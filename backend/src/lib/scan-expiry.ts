import type { PoolClient } from 'pg';

/**
 * Transitions overdue waiting/ready scan requests to 'expired'.
 */
export async function expireOverdueScanRequests(
  client: PoolClient,
  filter?: { scaleId?: string; requestId?: string; farmId?: string }
): Promise<number> {
  const conditions = [
    `((state = 'waiting' AND clock_timestamp() >= ready_expires_at)
      OR (state = 'ready' AND clock_timestamp() >= scan_expires_at))`,
  ];
  const params: unknown[] = [];

  if (filter?.scaleId) {
    params.push(filter.scaleId);
    conditions.push(`scale_id = $${params.length}`);
  }
  if (filter?.requestId) {
    params.push(filter.requestId);
    conditions.push(`request_id = $${params.length}`);
  }
  if (filter?.farmId) {
    params.push(filter.farmId);
    conditions.push(`farm_id = $${params.length}`);
  }

  const res = await client.query(
    `UPDATE scan_requests
        SET state = 'expired'
      WHERE ${conditions.join(' AND ')}`,
    params
  );

  return res.rowCount ?? 0;
}
