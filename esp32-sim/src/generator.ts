import crypto from 'node:crypto';
import type {
  ClockStatus,
  CompactSampleTuple,
  DevicePassUploadInput,
  WeighingSampleInput,
} from '@sheep/shared';

export const DEFAULT_CONTRACT_VERSION = '1.0';
export const DEFAULT_RULE_VERSION = 'ma5-sd0.15-w20-cal20261215';
export const DEFAULT_RAW_UNIT = 'kg';

export interface GeneratePassOptions {
  passId?: string;
  batchId?: string | null;
  batchOpenedAt?: string | null;
  tagCode: string;
  weightKg: number;
  /**
   * Exact timestamp of the final sample in the accepted stable window (window_end_no).
   * Defaults to current time rounded to 100 ms.
   */
  measuredAt?: string | Date;
  clockStatus?: ClockStatus;
  sampleCount?: number;
  windowSize?: number;
  sampleIntervalMs?: number;
  firstSampleNo?: number;
  compact?: boolean;
  ruleVersion?: string;
  contractVersion?: string;
  rawUnit?: string;
  /** Deterministic jitter seed offset so retries produce identical sample payloads. */
  jitterSeed?: number;
}

function roundTo2(value: number): number {
  return Math.round(value * 100) / 100;
}

function deterministicNoise(index: number, seed: number): number {
  // Deterministic pseudo-random value in [-1, 1] for reproducible tests.
  const x = Math.sin((index + 1) * 12.9898 + seed * 78.233) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
}

function normalizeMeasuredAtMs(input?: string | Date): number {
  if (!input) {
    return Math.floor(Date.now() / 100) * 100;
  }
  const ms = input instanceof Date ? input.getTime() : Date.parse(input);
  if (Number.isNaN(ms)) {
    throw new Error(`Invalid measuredAt timestamp: ${String(input)}`);
  }
  return ms;
}

export function generatePassPayload(options: GeneratePassOptions): DevicePassUploadInput {
  const sampleCount = options.sampleCount ?? 45;
  const windowSize = options.windowSize ?? 20;
  const sampleIntervalMs = options.sampleIntervalMs ?? 100;
  const firstSampleNo = options.firstSampleNo ?? 1;

  if (sampleCount < 1) {
    throw new Error('sampleCount must be >= 1');
  }
  if (windowSize < 1 || windowSize > sampleCount) {
    throw new Error('windowSize must be between 1 and sampleCount');
  }

  const lastSampleNo = firstSampleNo + sampleCount - 1;
  const windowEndNo = lastSampleNo;
  const windowStartNo = windowEndNo - windowSize + 1;

  const measuredAtMs = normalizeMeasuredAtMs(options.measuredAt);
  const baseMs = measuredAtMs - (sampleCount - 1) * sampleIntervalMs;
  const measuredAtIso = new Date(measuredAtMs).toISOString();
  const baseIso = new Date(baseMs).toISOString();

  const passId = options.passId ?? crypto.randomUUID();
  const seed = options.jitterSeed ?? 1;

  const samples: WeighingSampleInput[] = [];
  const compactSamples: CompactSampleTuple[] = [];

  for (let i = 0; i < sampleCount; i += 1) {
    const sampleNo = firstSampleNo + i;
    const offsetMs = i * sampleIntervalMs;
    const inStableWindow = sampleNo >= windowStartNo;

    let rawValue: number;
    if (!inStableWindow) {
      // Simulate sheep stepping onto platform and initial settling oscillation.
      const progress = i / Math.max(1, windowStartNo - firstSampleNo);
      const ramp = Math.min(1, progress * 1.15);
      const swing = Math.sin(i * 0.7) * (1 - progress) * 2.5;
      const noise = deterministicNoise(i, seed) * 0.6 * (1 - progress * 0.7);
      rawValue = roundTo2(Math.max(0.5, options.weightKg * (0.65 + 0.35 * ramp) + swing + noise));
    } else {
      // Tight stable window around target local_weight_kg (sd < 0.15 kg).
      const noise = deterministicNoise(i, seed) * 0.08;
      rawValue = roundTo2(options.weightKg + noise);
    }

    if (options.compact) {
      compactSamples.push([sampleNo, offsetMs, rawValue]);
    } else {
      samples.push({
        sample_no: sampleNo,
        sampled_at: new Date(baseMs + offsetMs).toISOString(),
        raw_value: rawValue,
      });
    }
  }

  const basePayload = {
    contract_version: options.contractVersion ?? DEFAULT_CONTRACT_VERSION,
    pass_id: passId,
    ...(options.batchId !== undefined ? { batch_id: options.batchId } : {}),
    ...(options.batchOpenedAt !== undefined ? { batch_opened_at: options.batchOpenedAt } : {}),
    original_tag: options.tagCode,
    measured_at: measuredAtIso,
    clock_status: options.clockStatus ?? 'trusted',
    first_sample_no: firstSampleNo,
    last_sample_no: lastSampleNo,
    window_start_no: windowStartNo,
    window_end_no: windowEndNo,
    local_weight_kg: roundTo2(options.weightKg),
    rule_version: options.ruleVersion ?? DEFAULT_RULE_VERSION,
    raw_unit: options.rawUnit ?? DEFAULT_RAW_UNIT,
  };

  if (options.compact) {
    return {
      ...basePayload,
      sample_base_at: baseIso,
      samples_compact: compactSamples,
    };
  }

  return {
    ...basePayload,
    samples,
  };
}

export function toCompactVariant(pass: DevicePassUploadInput): DevicePassUploadInput {
  if (pass.samples_compact && pass.sample_base_at) {
    return pass;
  }
  if (!pass.samples || pass.samples.length === 0) {
    throw new Error('Cannot convert pass without samples to compact format');
  }
  const baseMs = Date.parse(pass.samples[0].sampled_at);
  const baseIso = new Date(baseMs).toISOString();
  const compact: CompactSampleTuple[] = pass.samples.map((s) => [
    s.sample_no,
    Date.parse(s.sampled_at) - baseMs,
    s.raw_value,
  ]);
  const { samples: _removed, ...rest } = pass;
  return {
    ...rest,
    sample_base_at: baseIso,
    samples_compact: compact,
  };
}

export function toStandardVariant(pass: DevicePassUploadInput): DevicePassUploadInput {
  if (pass.samples) {
    return pass;
  }
  if (!pass.samples_compact || !pass.sample_base_at) {
    throw new Error('Cannot convert pass without samples_compact to standard format');
  }
  const baseMs = Date.parse(pass.sample_base_at);
  const samples: WeighingSampleInput[] = pass.samples_compact.map(
    ([sampleNo, offsetMs, rawValue]) => ({
      sample_no: sampleNo,
      sampled_at: new Date(baseMs + offsetMs).toISOString(),
      raw_value: rawValue,
    })
  );
  const { samples_compact: _c, sample_base_at: _b, ...rest } = pass;
  return {
    ...rest,
    samples,
  };
}

export type MalformedVariant =
  | 'missing-sample'
  | 'bad-window-bounds'
  | 'non-monotonic-ts'
  | 'mismatched-measured-at';

export function createMalformedPassPayload(
  variant: MalformedVariant,
  base: DevicePassUploadInput
): Record<string, unknown> {
  const standard = toStandardVariant(base);
  const samples = (standard.samples ?? []).map((s) => ({ ...s }));

  if (variant === 'missing-sample') {
    const dropIndex = Math.floor(samples.length / 2);
    samples.splice(dropIndex, 1);
    return { ...standard, samples };
  }

  if (variant === 'bad-window-bounds') {
    return {
      ...standard,
      samples,
      window_end_no: standard.last_sample_no + 5,
    };
  }

  if (variant === 'non-monotonic-ts') {
    if (samples.length >= 4) {
      const tmp = samples[2].sampled_at;
      samples[2].sampled_at = samples[3].sampled_at;
      samples[3].sampled_at = tmp;
    }
    return { ...standard, samples };
  }

  // mismatched-measured-at
  const shiftedMs = Date.parse(standard.measured_at) + 500;
  return {
    ...standard,
    samples,
    measured_at: new Date(shiftedMs).toISOString(),
  };
}
