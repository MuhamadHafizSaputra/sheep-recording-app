import type { PoolClient } from 'pg';
import { AppError } from './http';

export async function assertSheepInFarm(
  client: PoolClient,
  farmId: string,
  sheepId: string,
  fieldLabel = 'sheep_id'
): Promise<void> {
  const res = await client.query(
    `SELECT 1 FROM sheep WHERE farm_id = $1 AND sheep_id = $2 LIMIT 1`,
    [farmId, sheepId]
  );
  if (res.rowCount === 0) {
    throw new AppError(404, 'SHEEP_NOT_FOUND', 'Domba tidak ditemukan pada peternakan ini.', {
      field: fieldLabel,
    });
  }
}

export async function assertOptionalParentInFarm(
  client: PoolClient,
  farmId: string,
  parentId: string | null | undefined,
  fieldName: 'dam_id' | 'sire_id'
): Promise<void> {
  if (!parentId) {
    return;
  }
  const res = await client.query(
    `SELECT 1 FROM sheep WHERE farm_id = $1 AND sheep_id = $2 LIMIT 1`,
    [farmId, parentId]
  );
  if (res.rowCount === 0) {
    throw new AppError(400, 'VALIDATION_ERROR', `Referensi ${fieldName} tidak ditemukan pada peternakan ini.`, {
      field: fieldName,
    });
  }
}

export async function hasEnabledAgeReference(client: PoolClient, farmId: string): Promise<boolean> {
  const res = await client.query(
    `SELECT 1 FROM age_references WHERE farm_id = $1 AND enabled = true LIMIT 1`,
    [farmId]
  );
  return (res.rowCount ?? 0) > 0;
}

export function numbersEqual(a: string | number | null | undefined, b: number | null | undefined): boolean {
  const normA = a === null || a === undefined ? null : Number(a);
  const normB = b === null || b === undefined ? null : b;
  if (normA === null && normB === null) return true;
  if (normA === null || normB === null) return false;
  return normA === normB;
}

export function stringsEqual(a: string | null | undefined, b: string | null | undefined): boolean {
  const normA = a ?? null;
  const normB = b ?? null;
  return normA === normB;
}
