import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  SEED_FARMS,
  SEED_SCALES,
  SEED_USERS,
  type SheepWeightsResponseDto,
} from '@sheep/shared';
import { generatePassPayload } from '../../esp32-sim/src/generator';
import {
  apiRequest,
  clearActiveScanRequests,
  createDeviceClient,
  createTestSheep,
  devLogin,
  uniqueName,
  uniqueTag,
  withDb,
} from './helpers';

/**
 * Helper to insert a historical tag assignment interval directly for deterministic
 * multi-day trend and age-reference testing (U-17, U-18).
 */
async function insertHistoricalAssignment(params: {
  sheepId: string;
  tagCode: string;
  startsAt: string;
  endsAt?: string | null;
}): Promise<string> {
  return withDb(async (client) => {
    const res = await client.query<{ assignment_id: string }>(
      `
      INSERT INTO sheep_recording.tag_assignments
        (farm_id, sheep_id, tag_code, starts_at, ends_at, assigned_by, removed_by)
      VALUES ($1::uuid, $2::uuid, $3::text, $4::timestamptz, $5::timestamptz, $6::uuid, $7::uuid)
      RETURNING assignment_id
      `,
      [
        SEED_FARMS.FARM_1.farm_id,
        params.sheepId,
        params.tagCode,
        params.startsAt,
        params.endsAt ?? null,
        SEED_USERS.FARMER_1.member_id,
        params.endsAt ? SEED_USERS.FARMER_1.member_id : null,
      ]
    );
    return res.rows[0].assignment_id;
  });
}

describe('U-17 & U-18: Weight Trends (%/ADG) & Age Reference Assessment', () => {
  let farmer1Token = '';
  const scaleId = SEED_SCALES.SCALE_TEST_01.scale_id;

  beforeAll(async () => {
    const f1 = await devLogin(SEED_USERS.FARMER_1.email);
    farmer1Token = f1.access_token;
  });

  beforeEach(async () => {
    await clearActiveScanRequests(scaleId);
  });

  it('U-17: handles 0 weights, 1 weight (insufficient_data), reversed upload order (-4.0% / -86 g/day), same_day (null ADG), and ignores held/other-sheep weights', async () => {
    const device = createDeviceClient();
    const sheep = await createTestSheep(farmer1Token, { display_name: uniqueName('U17') });
    const otherSheep = await createTestSheep(farmer1Token, { display_name: uniqueName('U17-Other') });
    const tag = uniqueTag('90017');
    const otherTag = uniqueTag('90017O');

    await insertHistoricalAssignment({
      sheepId: sheep.sheep_id,
      tagCode: tag,
      startsAt: '2026-10-01T00:00:00.000Z',
    });
    await insertHistoricalAssignment({
      sheepId: otherSheep.sheep_id,
      tagCode: otherTag,
      startsAt: '2026-10-01T00:00:00.000Z',
    });

    // 0 weights -> empty list, insufficient_data
    const w0 = await apiRequest<SheepWeightsResponseDto>(
      `/api/v1/sheep/${sheep.sheep_id}/weights`,
      { token: farmer1Token }
    );
    expect(w0.status).toBe(200);
    expect(w0.data.weights).toHaveLength(0);
    expect(w0.data.trend.status).toBe('insufficient_data');

    // Upload NEWER weight FIRST (t2 = 28.8 kg on 2026-11-15)
    const pNew = generatePassPayload({
      tagCode: tag,
      weightKg: 28.8,
      measuredAt: '2026-11-15T02:00:00.000Z',
    });
    const rNew = await device.uploadPass(pNew);
    expect(rNew.body?.decision.outcome).toBe('official');

    // 1 weight -> insufficient_data
    const w1 = await apiRequest<SheepWeightsResponseDto>(
      `/api/v1/sheep/${sheep.sheep_id}/weights`,
      { token: farmer1Token }
    );
    expect(w1.data.weights).toHaveLength(1);
    expect(w1.data.trend.status).toBe('insufficient_data');

    // Upload OLDER weight SECOND (t1 = 30.0 kg on 2026-11-01, 14 days earlier)
    const pOld = generatePassPayload({
      tagCode: tag,
      weightKg: 30.0,
      measuredAt: '2026-11-01T02:00:00.000Z',
    });
    const rOld = await device.uploadPass(pOld);
    expect(rOld.body?.decision.outcome).toBe('official');

    // Held pass (untrusted clock) & other sheep's weight MUST NOT affect trend
    await device.uploadPass(
      generatePassPayload({
        tagCode: tag,
        weightKg: 45.0,
        measuredAt: '2026-11-16T02:00:00.000Z',
        clockStatus: 'uncertain',
      })
    );
    await device.uploadPass(
      generatePassPayload({
        tagCode: otherTag,
        weightKg: 50.0,
        measuredAt: '2026-11-16T02:00:00.000Z',
      })
    );

    const w2 = await apiRequest<SheepWeightsResponseDto>(
      `/api/v1/sheep/${sheep.sheep_id}/weights`,
      { token: farmer1Token }
    );
    expect(w2.data.weights.map((w) => w.weight_kg)).toEqual([30.0, 28.8]);
    expect(w2.data.trend.status).toBe('ok');
    expect(w2.data.trend.previous_kg).toBe(30.0);
    expect(w2.data.trend.latest_kg).toBe(28.8);
    expect(w2.data.trend.change_pct).toBe(-4.0);
    expect(w2.data.trend.daily_gain_g).toBe(-86);

    // Same calendar day in Asia/Jakarta (UTC+7): 2026-11-15T10:00Z = 17:00 WIB (same day as 02:00Z = 09:00 WIB)
    const pSameDay = generatePassPayload({
      tagCode: tag,
      weightKg: 29.52,
      measuredAt: '2026-11-15T10:00:00.000Z',
    });
    await device.uploadPass(pSameDay);

    const wSameDay = await apiRequest<SheepWeightsResponseDto>(
      `/api/v1/sheep/${sheep.sheep_id}/weights`,
      { token: farmer1Token }
    );
    expect(wSameDay.data.trend.status).toBe('same_day');
    expect(wSameDay.data.trend.daily_gain_g).toBeNull();
    expect(wSameDay.data.trend.change_pct).toBe(2.5);
  });

  it('U-18: matches lowercase breed "garut" against Garut age reference, toggles label at exact boundary, ignores late older weight, and suppresses estimated birth_precision', async () => {
    const device = createDeviceClient();

    // Exact birth_date + lowercase breed 'garut'
    const exactSheep = await createTestSheep(farmer1Token, {
      display_name: uniqueName('U18-Exact'),
      breed: 'garut',
      sex: 'female',
      birth_date: '2026-01-15',
      birth_precision: 'exact',
    });
    const exactTag = uniqueTag('90018E');
    await insertHistoricalAssignment({
      sheepId: exactSheep.sheep_id,
      tagCode: exactTag,
      startsAt: '2026-06-01T00:00:00.000Z',
    });

    // Weight below 25.0 kg threshold -> below_reference
    await device.uploadPass(
      generatePassPayload({
        tagCode: exactTag,
        weightKg: 24.0,
        measuredAt: '2026-11-01T02:00:00.000Z',
      })
    );
    const belowRes = await apiRequest<SheepWeightsResponseDto>(
      `/api/v1/sheep/${exactSheep.sheep_id}/weights`,
      { token: farmer1Token }
    );
    expect(belowRes.data.age_assessment.enabled).toBe(true);
    expect(belowRes.data.age_assessment.assessment).toBe('below_reference');
    expect(belowRes.data.age_assessment.lower_kg).toBe(25.0);

    // Newer weight EXACTLY at 25.0 kg -> at_or_above_reference
    await device.uploadPass(
      generatePassPayload({
        tagCode: exactTag,
        weightKg: 25.0,
        measuredAt: '2026-11-15T02:00:00.000Z',
      })
    );
    const atBoundaryRes = await apiRequest<SheepWeightsResponseDto>(
      `/api/v1/sheep/${exactSheep.sheep_id}/weights`,
      { token: farmer1Token }
    );
    expect(atBoundaryRes.data.age_assessment.assessment).toBe('at_or_above_reference');

    // Older weight (20.0 kg) uploaded late MUST NOT override latest 25.0 kg assessment
    await device.uploadPass(
      generatePassPayload({
        tagCode: exactTag,
        weightKg: 20.0,
        measuredAt: '2026-10-15T02:00:00.000Z',
      })
    );
    const afterLateOld = await apiRequest<SheepWeightsResponseDto>(
      `/api/v1/sheep/${exactSheep.sheep_id}/weights`,
      { token: farmer1Token }
    );
    expect(afterLateOld.data.age_assessment.assessment).toBe('at_or_above_reference');

    // Estimated birth_precision -> suppressed (birth_date_uncertain)
    const estSheep = await createTestSheep(farmer1Token, {
      display_name: uniqueName('U18-Est'),
      breed: 'garut',
      sex: 'female',
      birth_date: '2026-01-15',
      birth_precision: 'estimated',
    });
    const estTag = uniqueTag('90018U');
    await insertHistoricalAssignment({
      sheepId: estSheep.sheep_id,
      tagCode: estTag,
      startsAt: '2026-06-01T00:00:00.000Z',
    });
    await device.uploadPass(
      generatePassPayload({
        tagCode: estTag,
        weightKg: 20.0,
        measuredAt: '2026-11-01T02:00:00.000Z',
      })
    );
    const estRes = await apiRequest<SheepWeightsResponseDto>(
      `/api/v1/sheep/${estSheep.sheep_id}/weights`,
      { token: farmer1Token }
    );
    expect(estRes.data.age_assessment.assessment).toBe('birth_date_uncertain');

    // Unmatched breed -> no_reviewed_reference
    const otherBreedSheep = await createTestSheep(farmer1Token, {
      display_name: uniqueName('U18-NoRef'),
      breed: 'Texel',
      sex: 'female',
      birth_date: '2026-01-15',
      birth_precision: 'exact',
    });
    const otherBreedTag = uniqueTag('90018N');
    await insertHistoricalAssignment({
      sheepId: otherBreedSheep.sheep_id,
      tagCode: otherBreedTag,
      startsAt: '2026-06-01T00:00:00.000Z',
    });
    await device.uploadPass(
      generatePassPayload({
        tagCode: otherBreedTag,
        weightKg: 20.0,
        measuredAt: '2026-11-01T02:00:00.000Z',
      })
    );
    const noRefRes = await apiRequest<SheepWeightsResponseDto>(
      `/api/v1/sheep/${otherBreedSheep.sheep_id}/weights`,
      { token: farmer1Token }
    );
    expect(noRefRes.data.age_assessment.assessment).toBe('no_reviewed_reference');
  });
});
