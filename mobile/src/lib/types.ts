/**
 * Mirror ramping dari @sheep/shared agar mobile/ tetap mandiri (tanpa impor lintas workspace di Metro).
 * Semua bentuk DTO dan enum wajib selaras 100% dengan shared/src/types/api.ts dan api-contract.md.
 */

export type AuthMode = 'local_jwt' | 'supabase';

export type MemberRole = 'farmer' | 'tester' | 'admin';

export type SheepSex = 'female' | 'male';

export type BirthPrecision = 'unknown' | 'estimated' | 'exact';

export type SheepStatus = 'active' | 'sold' | 'deceased';

export type RecordCategory = 'health' | 'feed' | 'reproduction';

export type HealthRecordKind = 'observation' | 'vaccination' | 'medication' | 'care';

export type FeedUnit = 'kg' | 'g' | 'liter' | 'porsi';

export type ReproductionKind = 'mating' | 'pregnancy_check' | 'birth';

export type PregnancyResult = 'positive' | 'negative' | 'uncertain';

export type ClockStatus = 'trusted' | 'uncertain' | 'unknown';

export type ScanRequestState =
  | 'waiting'
  | 'ready'
  | 'busy'
  | 'scanned'
  | 'cancelled'
  | 'expired'
  | 'saved';

export type PassDecisionOutcome =
  | 'official'
  | 'no_assignment'
  | 'ambiguous_assignment'
  | 'untrusted_clock';

export type TrendStatus =
  | 'ok'
  | 'insufficient_data'
  | 'same_day'
  | 'invalid_baseline';

export type AgeAssessmentCode =
  | 'no_official_weight'
  | 'birth_date_uncertain'
  | 'measurement_before_birth'
  | 'no_reviewed_reference'
  | 'ambiguous_reference'
  | 'below_reference'
  | 'at_or_above_reference';

export interface ApiErrorBody {
  code: string;
  message: string;
  field?: string;
  details?: Record<string, unknown>;
}

export interface ApiErrorEnvelope {
  error: ApiErrorBody;
}

export interface FarmDto {
  farm_id: string;
  name: string;
  time_zone: string;
}

export interface ScaleStatusDto {
  scale_id: string;
  device_code: string;
  display_name: string;
  firmware_version: string | null;
  last_seen_at: string | null;
  reported_queue_count: number | null;
  queue_reported_at: string | null;
}

export interface MeResponseDto {
  member_id: string;
  account_id: string;
  display_name: string;
  role: MemberRole;
  farm: FarmDto;
  scales: ScaleStatusDto[];
}

export interface TagAssignmentDto {
  assignment_id: string;
  sheep_id: string;
  tag_code: string;
  starts_at: string;
  ends_at: string | null;
  assigned_by: string;
  assigned_by_name?: string;
  removed_by: string | null;
  removed_by_name?: string | null;
}

export interface SheepSummaryDto {
  sheep_id: string;
  display_name: string;
  identifying_marks: string | null;
  breed: string | null;
  sex: SheepSex | null;
  status: SheepStatus;
  active_tag_code: string | null;
  latest_weight_kg: number | null;
  latest_measured_at: string | null;
}

export interface SheepListResponseDto {
  items: SheepSummaryDto[];
}

export interface WeightTrendDto {
  previous_at: string | null;
  latest_at: string | null;
  previous_kg: number | null;
  latest_kg: number | null;
  change_pct: number | null;
  daily_gain_g: number | null;
  status: TrendStatus;
}

export interface AgeAssessmentDto {
  enabled: boolean;
  assessment: AgeAssessmentCode;
  age_days?: number | null;
  lower_kg?: number | null;
  source?: string | null;
  version?: string | null;
}

export interface SheepParentSummaryDto {
  sheep_id: string;
  display_name: string;
}

export interface SheepDetailDto {
  sheep_id: string;
  farm_id: string;
  display_name: string;
  identifying_marks: string | null;
  breed: string | null;
  sex: SheepSex | null;
  birth_date: string | null;
  birth_precision: BirthPrecision;
  status: SheepStatus;
  status_changed_at: string | null;
  dam_id: string | null;
  sire_id: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  active_assignment: TagAssignmentDto | null;
  dam: SheepParentSummaryDto | null;
  sire: SheepParentSummaryDto | null;
  trend: WeightTrendDto;
  age_assessment: AgeAssessmentDto;
}

export interface CreateSheepPayload {
  display_name: string;
  identifying_marks?: string | null;
  breed?: string | null;
  sex?: SheepSex | null;
  birth_date?: string | null;
  birth_precision: BirthPrecision;
  dam_id?: string | null;
  sire_id?: string | null;
}

export interface UpdateSheepPayload {
  display_name?: string;
  identifying_marks?: string | null;
  breed?: string | null;
  sex?: SheepSex | null;
  birth_date?: string | null;
  birth_precision?: BirthPrecision;
  status?: SheepStatus;
  dam_id?: string | null;
  sire_id?: string | null;
}

export interface MaintenanceRecordDto {
  entry_id: string;
  category: RecordCategory;
  sheep_id: string;
  event_date: string;
  recorded_at: string;
  recorded_by: string;
  recorded_by_name: string;
  updated_at: string | null;
  updated_by: string | null;
  kind: HealthRecordKind | ReproductionKind | null;
  title: string;
  detail: string | null;
  feed_name: string | null;
  amount: number | null;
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

export interface MaintenanceRecordsResponseDto {
  sheep_id: string;
  items: MaintenanceRecordDto[];
}

export interface CreateHealthRecordPayload {
  entry_id: string;
  event_date: string;
  kind: HealthRecordKind;
  detail: string;
  amount?: number | null;
  unit?: string | null;
  lot_number?: string | null;
  practitioner?: string | null;
  reason_or_result?: string | null;
  notes?: string | null;
}

export interface CreateFeedRecordPayload {
  entry_id: string;
  event_date: string;
  feed_name: string;
  amount?: number | null;
  unit?: FeedUnit | null;
  notes?: string | null;
}

export interface CreateReproductionRecordPayload {
  entry_id: string;
  event_date: string;
  kind: ReproductionKind;
  dam_id?: string;
  sire_id?: string | null;
  mating_method?: string | null;
  pregnancy_result?: PregnancyResult | null;
  total_born?: number | null;
  born_alive?: number | null;
  notes?: string | null;
}

export interface OfficialWeightDto {
  pass_id: string;
  assignment_id: string;
  measured_at: string;
  weight_kg: number;
  assignment_active_at_decision: boolean;
}

export interface ScaleSyncStatusDto {
  scale_id: string;
  display_name: string;
  reported_queue_count: number | null;
  queue_reported_at: string | null;
}

export interface SheepWeightsResponseDto {
  sheep_id: string;
  weights: OfficialWeightDto[];
  trend: WeightTrendDto;
  age_assessment: AgeAssessmentDto;
  scale_sync_status: ScaleSyncStatusDto[];
}

export interface ScanRequestDto {
  request_id: string;
  sheep_id: string;
  scale_id: string;
  expected_assignment_id: string | null;
  state: ScanRequestState;
  ready_expires_at: string;
  scan_expires_at: string | null;
  ready_at: string | null;
  busy_at: string | null;
  scanned_at: string | null;
  scanned_tag: string | null;
  saved_assignment_id: string | null;
  created_at: string;
}

export interface CommitScanResponseDto {
  request_id: string;
  state: 'saved';
  saved_assignment_id: string;
  assignment: TagAssignmentDto;
  closed_assignment_id: string | null;
}

export interface RemoveTagResponseDto {
  removed_assignment_id: string;
  ends_at: string;
}

export interface SheepTagsResponseDto {
  sheep_id: string;
  active_assignment: TagAssignmentDto | null;
  items: TagAssignmentDto[];
}

export interface AuditPassSummaryDto {
  pass_id: string;
  scale_id: string;
  device_code: string;
  batch_id: string | null;
  original_tag: string;
  measured_at: string;
  clock_status: ClockStatus;
  local_weight_kg: number;
  rule_version: string;
  contract_version: string;
  receipt_id: string;
  received_at: string;
  outcome: PassDecisionOutcome;
  assignment_id: string | null;
  sheep_id: string | null;
  assignment_active_at_decision: boolean | null;
  sample_count: number;
  conflict_count: number;
}

export interface AuditPassListResponseDto {
  items: AuditPassSummaryDto[];
}

export interface DevLoginResponseDto {
  access_token: string;
  token_type: 'Bearer';
  user: {
    account_id: string;
    email: string;
    display_name: string;
    role: MemberRole;
    farm_id: string;
  };
}

/**
 * Akun cepat untuk mode pengembangan local_jwt (selaras dengan shared/src/seed-constants.ts).
 */
export const DEV_TEST_ACCOUNTS = [
  {
    email: 'farmer1@test.local',
    label: 'Budi Peternak',
    subtitle: 'Peternak • Farm Bantul',
  },
  {
    email: 'tester1@test.local',
    label: 'Hafiz Penguji',
    subtitle: 'Penguji (Audit) • Farm Bantul',
  },
  {
    email: 'farmer2@test.local',
    label: 'Sari Farm Lain',
    subtitle: 'Peternak • Farm Lain (Uji Akses U-12)',
  },
] as const;
