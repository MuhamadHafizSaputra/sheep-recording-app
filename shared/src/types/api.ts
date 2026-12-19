import type { ClockStatus } from '../schemas/device';
import type {
  BirthPrecision,
  FeedUnit,
  HealthRecordKind,
  LocalOutcome,
  PregnancyResult,
  RecordCategory,
  ReproductionKind,
  SheepSex,
  SheepStatus,
} from '../schemas/mobile';

export interface ApiErrorBody {
  code: string;
  message: string;
  field?: string;
  details?: Record<string, unknown>;
}

export interface ApiErrorEnvelope {
  error: ApiErrorBody;
}

export type MemberRole = 'farmer' | 'tester' | 'admin';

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

// Device API responses
export interface DevicePassStoredResponseDto {
  pass_id: string;
  storage_state: 'stored';
  receipt_id: string;
  decision: {
    outcome: PassDecisionOutcome;
    assignment_active_at_decision: boolean | null;
  };
  server_time: string;
}

export interface DevicePassConflictResponseDto {
  pass_id: string;
  storage_state: 'conflict';
  receipt_id: null;
  error: ApiErrorBody;
}

export interface DeviceActiveScanRequestDto {
  request_id: string;
  state: 'waiting' | 'ready';
  ready_expires_at: string;
  scan_expires_at: string | null;
}

export interface DevicePollResponseDto {
  server_time: string;
  active_scan_request: DeviceActiveScanRequestDto | null;
}

export interface DeviceScanAckResponseDto {
  request_id: string;
  state: 'ready' | 'busy';
  scan_expires_at?: string;
}

export interface DeviceScanResultResponseDto {
  request_id: string;
  state: 'scanned';
  scanned_at: string;
  scanned_tag: string;
}

// Audit API responses
export interface AuditConflictDto {
  conflict_id: string;
  pass_id: string;
  sending_scale_id: string;
  received_at: string;
  conflicting_digest_hex: string;
  submitted_evidence: Record<string, unknown>;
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

export interface AuditPassSampleDto {
  sample_no: number;
  sampled_at: string;
  raw_value: number;
}

export interface AuditPassDetailDto extends AuditPassSummaryDto {
  first_sample_no: number;
  last_sample_no: number;
  window_start_no: number;
  window_end_no: number;
  raw_unit: string;
  decided_at: string;
  samples: AuditPassSampleDto[];
  conflicts: AuditConflictDto[];
}

export interface TrialObservationDto {
  observation_id: string;
  farm_id: string;
  scale_id: string;
  pass_id: string | null;
  observer_id: string;
  observed_at: string;
  local_attempt_ref: string | null;
  local_outcome: LocalOutcome;
  fully_on_platform: boolean | null;
  warning_count: number | null;
  reference_kg: number | null;
  evidence_ref: string | null;
  notes: string | null;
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

export interface HealthResponseDto {
  status: 'ok' | 'degraded';
  auth_mode: string;
  database: 'connected' | 'error';
  server_time: string;
}
