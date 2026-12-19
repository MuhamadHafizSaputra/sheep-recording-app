/**
 * Deterministic UUIDs and development/acceptance-test credentials shared across
 * database seed, backend dev-login, esp32-sim, tests, and mobile fixtures.
 */

export const SEED_FARMS = {
  FARM_1: {
    farm_id: '11111111-1111-4111-8111-111111111101',
    name: 'Farm Bantul',
    time_zone: 'Asia/Jakarta',
  },
  FARM_2: {
    farm_id: '22222222-2222-4222-8222-222222222202',
    name: 'Farm Lain',
    time_zone: 'Asia/Jakarta',
  },
} as const;

export const SEED_USERS = {
  FARMER_1: {
    account_id: 'aaaa1111-1111-4111-8111-111111111101',
    member_id: 'bbbb1111-1111-4111-8111-111111111101',
    farm_id: SEED_FARMS.FARM_1.farm_id,
    email: 'farmer1@test.local',
    display_name: 'Budi Peternak',
    role: 'farmer' as const,
  },
  TESTER_1: {
    account_id: 'aaaa1111-1111-4111-8111-111111111102',
    member_id: 'bbbb1111-1111-4111-8111-111111111102',
    farm_id: SEED_FARMS.FARM_1.farm_id,
    email: 'tester1@test.local',
    display_name: 'Hafiz Penguji',
    role: 'tester' as const,
  },
  FARMER_2: {
    account_id: 'aaaa2222-2222-4222-8222-222222222201',
    member_id: 'bbbb2222-2222-4222-8222-222222222201',
    farm_id: SEED_FARMS.FARM_2.farm_id,
    email: 'farmer2@test.local',
    display_name: 'Sari Farm Lain',
    role: 'farmer' as const,
  },
} as const;

export const SEED_SCALES = {
  SCALE_TEST_01: {
    scale_id: 'cccc1111-1111-4111-8111-111111111101',
    farm_id: SEED_FARMS.FARM_1.farm_id,
    device_code: 'SCALE-TEST-01',
    display_name: 'Timbangan Kandang Utama',
    secret: 'test-scale-secret-01',
    firmware_version: '0.1.0-sim',
  },
} as const;

export const SEED_SHEEP = {
  D1: {
    sheep_id: 'dddd1111-1111-4111-8111-111111111101',
    farm_id: SEED_FARMS.FARM_1.farm_id,
    display_name: 'D1',
    identifying_marks: 'Bercak hitam telinga kiri',
    breed: 'Garut',
    sex: 'female' as const,
    birth_date: '2026-01-15',
    birth_precision: 'exact' as const,
    status: 'active' as const,
    created_by: SEED_USERS.FARMER_1.member_id,
  },
  D2: {
    sheep_id: 'dddd1111-1111-4111-8111-111111111102',
    farm_id: SEED_FARMS.FARM_1.farm_id,
    display_name: 'D2',
    identifying_marks: 'Tanduk melingkar putih',
    breed: 'Garut',
    sex: 'male' as const,
    birth_date: '2025-11-10',
    birth_precision: 'estimated' as const,
    status: 'active' as const,
    created_by: SEED_USERS.FARMER_1.member_id,
  },
} as const;

export const SEED_AGE_REFERENCES = {
  GARUT_FEMALE_U18: {
    reference_id: 'eeee1111-1111-4111-8111-111111111101',
    farm_id: SEED_FARMS.FARM_1.farm_id,
    breed: 'Garut',
    sex: 'female' as const,
    min_age_days: 0,
    max_age_days: 1095,
    lower_kg: 25.0,
    source: 'Simulasi Uji U-18 (Referensi Internal Pengujian)',
    version: 'sim-v1',
    reviewed_at: '2026-12-01T00:00:00.000Z',
    enabled: true,
  },
} as const;

export const SEED_SAMPLE_TAGS = {
  TAG_A: '900118000000001',
  TAG_B: '900118000000002',
} as const;

export const SEED_USERS_LIST = [
  SEED_USERS.FARMER_1,
  SEED_USERS.TESTER_1,
  SEED_USERS.FARMER_2,
] as const;
