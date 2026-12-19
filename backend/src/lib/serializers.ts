import type {
  AgeAssessmentCode,
  AgeAssessmentDto,
  FeedUnit,
  HealthRecordKind,
  MaintenanceRecordDto,
  PregnancyResult,
  RecordCategory,
  ReproductionKind,
  ScanRequestDto,
  ScanRequestState,
  TagAssignmentDto,
  TrendStatus,
  WeightTrendDto,
} from '@sheep/shared';

export function toNumber(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) {
    return null;
  }
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

export function toIso(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  const dt = new Date(value);
  return Number.isNaN(dt.getTime()) ? value : dt.toISOString();
}

export interface WeightTrendRow {
  previous_at: Date | string | null;
  latest_at: Date | string | null;
  previous_kg: string | number | null;
  latest_kg: string | number | null;
  change_pct: string | number | null;
  daily_gain_g: string | number | null;
}

export function serializeWeightTrend(row: WeightTrendRow | null | undefined): WeightTrendDto {
  if (!row || !row.latest_at || !row.previous_at) {
    return {
      previous_at: toIso(row?.previous_at),
      latest_at: toIso(row?.latest_at),
      previous_kg: toNumber(row?.previous_kg),
      latest_kg: toNumber(row?.latest_kg),
      change_pct: null,
      daily_gain_g: null,
      status: 'insufficient_data',
    };
  }

  const previousKg = toNumber(row.previous_kg);
  const latestKg = toNumber(row.latest_kg);
  const changePct = toNumber(row.change_pct);
  const dailyGainG = toNumber(row.daily_gain_g);

  let status: TrendStatus;
  if (previousKg === null || previousKg <= 0) {
    status = 'invalid_baseline';
  } else if (dailyGainG === null) {
    status = 'same_day';
  } else {
    status = 'ok';
  }

  return {
    previous_at: toIso(row.previous_at),
    latest_at: toIso(row.latest_at),
    previous_kg: previousKg,
    latest_kg: latestKg,
    change_pct: changePct,
    daily_gain_g: dailyGainG,
    status,
  };
}

export interface AgeAssessmentRow {
  assessment: AgeAssessmentCode;
  age_days: number | string | null;
  reference_id: string | null;
  lower_kg: string | number | null;
  source: string | null;
  version: string | null;
}

export function serializeAgeAssessment(
  row: AgeAssessmentRow | null | undefined,
  hasEnabledReference: boolean
): AgeAssessmentDto {
  if (!row) {
    return {
      enabled: hasEnabledReference,
      assessment: 'no_official_weight',
      age_days: null,
      lower_kg: null,
      source: null,
      version: null,
    };
  }

  const isRefActive =
    hasEnabledReference ||
    row.reference_id !== null ||
    row.assessment === 'below_reference' ||
    row.assessment === 'at_or_above_reference' ||
    row.assessment === 'ambiguous_reference';

  return {
    enabled: isRefActive,
    assessment: row.assessment,
    age_days: toNumber(row.age_days),
    lower_kg: toNumber(row.lower_kg),
    source: row.source,
    version: row.version,
  };
}

export interface TagAssignmentRow {
  assignment_id: string;
  sheep_id: string;
  tag_code: string;
  starts_at: Date | string;
  ends_at: Date | string | null;
  assigned_by: string;
  assigned_by_name?: string | null;
  removed_by: string | null;
  removed_by_name?: string | null;
}

export function serializeTagAssignment(row: TagAssignmentRow): TagAssignmentDto {
  const dto: TagAssignmentDto = {
    assignment_id: row.assignment_id,
    sheep_id: row.sheep_id,
    tag_code: row.tag_code,
    starts_at: toIso(row.starts_at)!,
    ends_at: toIso(row.ends_at),
    assigned_by: row.assigned_by,
    removed_by: row.removed_by,
  };
  if (row.assigned_by_name !== undefined && row.assigned_by_name !== null) {
    dto.assigned_by_name = row.assigned_by_name;
  }
  if (row.removed_by_name !== undefined) {
    dto.removed_by_name = row.removed_by_name;
  }
  return dto;
}

export interface ScanRequestRow {
  request_id: string;
  sheep_id: string;
  scale_id: string;
  expected_assignment_id: string | null;
  state: ScanRequestState;
  ready_expires_at: Date | string;
  scan_expires_at: Date | string | null;
  ready_at: Date | string | null;
  busy_at: Date | string | null;
  scanned_at: Date | string | null;
  scanned_tag: string | null;
  saved_assignment_id: string | null;
  created_at: Date | string;
}

export function serializeScanRequest(row: ScanRequestRow): ScanRequestDto {
  return {
    request_id: row.request_id,
    sheep_id: row.sheep_id,
    scale_id: row.scale_id,
    expected_assignment_id: row.expected_assignment_id,
    state: row.state,
    ready_expires_at: toIso(row.ready_expires_at)!,
    scan_expires_at: toIso(row.scan_expires_at),
    ready_at: toIso(row.ready_at),
    busy_at: toIso(row.busy_at),
    scanned_at: toIso(row.scanned_at),
    scanned_tag: row.scanned_tag,
    saved_assignment_id: row.saved_assignment_id,
    created_at: toIso(row.created_at)!,
  };
}

export interface MaintenanceRecordRow {
  entry_id: string;
  category: RecordCategory;
  sheep_id: string;
  event_date: string;
  recorded_at: Date | string;
  recorded_by: string;
  recorded_by_name: string;
  updated_at: Date | string | null;
  updated_by: string | null;
  kind: HealthRecordKind | ReproductionKind | null;
  detail: string | null;
  feed_name: string | null;
  amount: string | number | null;
  unit: string | FeedUnit | null;
  lot_number: string | null;
  practitioner: string | null;
  reason_or_result: string | null;
  sire_id: string | null;
  mating_method: string | null;
  pregnancy_result: PregnancyResult | null;
  total_born: number | null;
  born_alive: number | null;
  notes: string | null;
}

function deriveRecordTitle(row: MaintenanceRecordRow): string {
  if (row.category === 'feed') {
    return row.feed_name ?? 'Pakan';
  }
  if (row.category === 'health') {
    return row.detail ?? 'Kesehatan';
  }
  switch (row.kind) {
    case 'mating':
      return 'Perkawinan';
    case 'pregnancy_check':
      return 'Pemeriksaan Kebuntingan';
    case 'birth':
      return 'Kelahiran';
    default:
      return 'Reproduksi';
  }
}

export function serializeMaintenanceRecord(row: MaintenanceRecordRow): MaintenanceRecordDto {
  return {
    entry_id: row.entry_id,
    category: row.category,
    sheep_id: row.sheep_id,
    event_date: row.event_date,
    recorded_at: toIso(row.recorded_at)!,
    recorded_by: row.recorded_by,
    recorded_by_name: row.recorded_by_name,
    updated_at: toIso(row.updated_at),
    updated_by: row.updated_by,
    kind: row.kind,
    title: deriveRecordTitle(row),
    detail: row.detail,
    feed_name: row.feed_name,
    amount: toNumber(row.amount),
    unit: row.unit,
    lot_number: row.lot_number,
    practitioner: row.practitioner,
    reason_or_result: row.reason_or_result,
    sire_id: row.sire_id,
    mating_method: row.mating_method,
    pregnancy_result: row.pregnancy_result,
    total_born: row.total_born,
    born_alive: row.born_alive,
    notes: row.notes,
  };
}
