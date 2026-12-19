import crypto from 'node:crypto';
import { Client } from 'pg';
import {
  SEED_AGE_REFERENCES,
  SEED_FARMS,
  SEED_SCALES,
  SEED_SHEEP,
  SEED_USERS_LIST,
} from '@sheep/shared';
import { getDatabaseUrl } from './env';

function sha256Buffer(secret: string): Buffer {
  return crypto.createHash('sha256').update(secret, 'utf8').digest();
}

async function run(): Promise<void> {
  const databaseUrl = getDatabaseUrl();
  const client = new Client({ connectionString: databaseUrl });

  await client.connect();
  try {
    await client.query('BEGIN');

    // 1. Farms
    for (const farm of [SEED_FARMS.FARM_1, SEED_FARMS.FARM_2]) {
      await client.query(
        `
        INSERT INTO sheep_recording.farms (farm_id, name, time_zone)
        VALUES ($1, $2, $3)
        ON CONFLICT (farm_id) DO UPDATE
          SET name = EXCLUDED.name,
              time_zone = EXCLUDED.time_zone,
              updated_at = clock_timestamp()
        `,
        [farm.farm_id, farm.name, farm.time_zone]
      );
    }

    // 2. Farm members (farmer1, tester1, farmer2)
    for (const user of SEED_USERS_LIST) {
      await client.query(
        `
        INSERT INTO sheep_recording.farm_members
          (member_id, farm_id, account_id, display_name, role, enabled)
        VALUES ($1, $2, $3, $4, $5, true)
        ON CONFLICT (farm_id, account_id) DO UPDATE
          SET display_name = EXCLUDED.display_name,
              role = EXCLUDED.role,
              enabled = true,
              updated_at = clock_timestamp()
        `,
        [user.member_id, user.farm_id, user.account_id, user.display_name, user.role]
      );
    }

    // 3. Test scale (SCALE-TEST-01)
    const scale = SEED_SCALES.SCALE_TEST_01;
    const apiKeyHash = sha256Buffer(scale.secret);
    await client.query(
      `
      INSERT INTO sheep_recording.scales
        (scale_id, farm_id, device_code, display_name, api_key_hash, firmware_version, enabled)
      VALUES ($1, $2, $3, $4, $5, $6, true)
      ON CONFLICT (scale_id) DO UPDATE
        SET farm_id = EXCLUDED.farm_id,
            device_code = EXCLUDED.device_code,
            display_name = EXCLUDED.display_name,
            api_key_hash = EXCLUDED.api_key_hash,
            firmware_version = EXCLUDED.firmware_version,
            enabled = true,
            updated_at = clock_timestamp()
      `,
      [
        scale.scale_id,
        scale.farm_id,
        scale.device_code,
        scale.display_name,
        apiKeyHash,
        scale.firmware_version,
      ]
    );

    // 4. Seed sheep (D1, D2 — untagged initially for clean lifecycle testing)
    for (const sheep of [SEED_SHEEP.D1, SEED_SHEEP.D2]) {
      await client.query(
        `
        INSERT INTO sheep_recording.sheep
          (sheep_id, farm_id, display_name, identifying_marks, breed, sex, birth_date, birth_precision, status, created_by)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
        ON CONFLICT (sheep_id) DO UPDATE
          SET display_name = EXCLUDED.display_name,
              identifying_marks = EXCLUDED.identifying_marks,
              breed = EXCLUDED.breed,
              sex = EXCLUDED.sex,
              birth_date = EXCLUDED.birth_date,
              birth_precision = EXCLUDED.birth_precision,
              status = EXCLUDED.status,
              updated_at = clock_timestamp()
        `,
        [
          sheep.sheep_id,
          sheep.farm_id,
          sheep.display_name,
          sheep.identifying_marks,
          sheep.breed,
          sheep.sex,
          sheep.birth_date,
          sheep.birth_precision,
          sheep.status,
          sheep.created_by,
        ]
      );
    }

    // 5. Optional/simulation age reference row matching U-18 (Garut, female, enabled = true)
    const ref = SEED_AGE_REFERENCES.GARUT_FEMALE_U18;
    await client.query(
      `
      INSERT INTO sheep_recording.age_references
        (reference_id, farm_id, breed, sex, min_age_days, max_age_days, lower_kg, source, version, reviewed_at, enabled)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
      ON CONFLICT (reference_id) DO UPDATE
        SET farm_id = EXCLUDED.farm_id,
            breed = EXCLUDED.breed,
            sex = EXCLUDED.sex,
            min_age_days = EXCLUDED.min_age_days,
            max_age_days = EXCLUDED.max_age_days,
            lower_kg = EXCLUDED.lower_kg,
            source = EXCLUDED.source,
            version = EXCLUDED.version,
            reviewed_at = EXCLUDED.reviewed_at,
            enabled = EXCLUDED.enabled
      `,
      [
        ref.reference_id,
        ref.farm_id,
        ref.breed,
        ref.sex,
        ref.min_age_days,
        ref.max_age_days,
        ref.lower_kg,
        ref.source,
        ref.version,
        ref.reviewed_at,
        ref.enabled,
      ]
    );

    await client.query('COMMIT');
    console.log('[seed] Seeded farms (2), members (3), scales (1), sheep (2), age_references (1).');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    await client.end();
  }
}

run().catch((err) => {
  console.error('[seed] Failed:', err);
  process.exit(1);
});
