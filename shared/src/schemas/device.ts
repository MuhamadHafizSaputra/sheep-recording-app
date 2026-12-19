import { z } from 'zod';

export const uuidSchema = z.string().uuid();

export const isoTimestampSchema = z
  .string()
  .trim()
  .refine(
    (value) => {
      if (
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(
          value
        )
      ) {
        return false;
      }
      return !Number.isNaN(Date.parse(value));
    },
    { message: 'Timestamp harus berformat ISO-8601 yang valid (mis. 2026-12-18T08:15:30.200Z)' }
  );

export const clockStatusSchema = z.enum(['trusted', 'uncertain', 'unknown']);
export type ClockStatus = z.infer<typeof clockStatusSchema>;

export const weighingSampleSchema = z.object({
  sample_no: z.number().int().min(0),
  sampled_at: isoTimestampSchema,
  raw_value: z.number().finite(),
});
export type WeighingSampleInput = z.infer<typeof weighingSampleSchema>;

/**
 * Compact wire format tuple: [sample_no, offset_ms_from_base, raw_value]
 */
export const compactSampleTupleSchema = z.tuple([
  z.number().int().min(0),
  z.number().int().min(0),
  z.number().finite(),
]);
export type CompactSampleTuple = z.infer<typeof compactSampleTupleSchema>;

const basePassFieldsSchema = z.object({
  contract_version: z.string().trim().min(1),
  pass_id: uuidSchema,
  batch_id: uuidSchema.nullable().optional(),
  batch_opened_at: isoTimestampSchema.nullable().optional(),
  original_tag: z.string().trim().min(1),
  measured_at: isoTimestampSchema,
  clock_status: clockStatusSchema,
  first_sample_no: z.number().int().min(0),
  last_sample_no: z.number().int().min(0),
  window_start_no: z.number().int().min(0),
  window_end_no: z.number().int().min(0),
  local_weight_kg: z.number().finite().positive(),
  rule_version: z.string().trim().min(1),
  raw_unit: z.string().trim().min(1),
});

export const devicePassUploadSchema = basePassFieldsSchema
  .extend({
    samples: z.array(weighingSampleSchema).min(1).optional(),
    sample_base_at: isoTimestampSchema.optional(),
    samples_compact: z.array(compactSampleTupleSchema).min(1).optional(),
  })
  .superRefine((data, ctx) => {
    const hasSamples = data.samples !== undefined;
    const hasCompact = data.samples_compact !== undefined;
    const hasBase = data.sample_base_at !== undefined;

    if (hasSamples && (hasCompact || hasBase)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['samples_compact'],
        message: 'Gunakan salah satu format saja: samples atau sample_base_at + samples_compact.',
      });
    } else if (!hasSamples && !hasCompact) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['samples'],
        message: 'samples atau samples_compact wajib diisi dan tidak boleh kosong.',
      });
    } else if (hasCompact && !hasBase) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['sample_base_at'],
        message: 'sample_base_at wajib diisi saat menggunakan samples_compact.',
      });
    } else if (hasBase && !hasCompact) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['samples_compact'],
        message: 'samples_compact wajib diisi saat menggunakan sample_base_at.',
      });
    }

    if (data.last_sample_no < data.first_sample_no) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['last_sample_no'],
        message: 'last_sample_no tidak boleh lebih kecil dari first_sample_no.',
      });
    }
    if (data.window_start_no < data.first_sample_no || data.window_start_no > data.last_sample_no) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['window_start_no'],
        message: 'window_start_no harus berada di antara first_sample_no dan last_sample_no.',
      });
    }
    if (data.window_end_no < data.window_start_no || data.window_end_no > data.last_sample_no) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['window_end_no'],
        message: 'window_end_no harus berada di antara window_start_no dan last_sample_no.',
      });
    }
  });

export type DevicePassUploadInput = z.infer<typeof devicePassUploadSchema>;

export interface ExpandedWeighingPassPayload {
  contract_version: string;
  pass_id: string;
  batch_id: string | null;
  batch_opened_at: string | null;
  original_tag: string;
  measured_at: string;
  clock_status: ClockStatus;
  first_sample_no: number;
  last_sample_no: number;
  window_start_no: number;
  window_end_no: number;
  local_weight_kg: number;
  rule_version: string;
  raw_unit: string;
  samples: WeighingSampleInput[];
}

/**
 * Expands a validated DevicePassUploadInput into the canonical standard JSON
 * shape expected by sheep_recording.store_pass(scale_id, evidence).
 */
export function expandCompactSamples(
  input: DevicePassUploadInput
): ExpandedWeighingPassPayload {
  let samples: WeighingSampleInput[];

  if (input.samples_compact && input.sample_base_at) {
    const baseMs = Date.parse(input.sample_base_at);
    samples = input.samples_compact.map(([sampleNo, offsetMs, rawValue]) => ({
      sample_no: sampleNo,
      sampled_at: new Date(baseMs + offsetMs).toISOString(),
      raw_value: rawValue,
    }));
  } else if (input.samples) {
    samples = input.samples.map((sample) => ({
      sample_no: sample.sample_no,
      sampled_at: sample.sampled_at,
      raw_value: sample.raw_value,
    }));
  } else {
    throw new Error('Pass payload must contain either samples or sample_base_at + samples_compact.');
  }

  return {
    contract_version: input.contract_version,
    pass_id: input.pass_id,
    batch_id: input.batch_id ?? null,
    batch_opened_at: input.batch_opened_at ?? null,
    original_tag: input.original_tag,
    measured_at: input.measured_at,
    clock_status: input.clock_status,
    first_sample_no: input.first_sample_no,
    last_sample_no: input.last_sample_no,
    window_start_no: input.window_start_no,
    window_end_no: input.window_end_no,
    local_weight_kg: input.local_weight_kg,
    rule_version: input.rule_version,
    raw_unit: input.raw_unit,
    samples,
  };
}

export const devicePollRequestSchema = z.object({
  firmware_version: z.string().trim().min(1).optional(),
  scale_state: z.enum(['idle', 'weighing', 'scanning', 'syncing', 'error']).optional(),
  queued_pass_count: z.number().int().min(0).nullable().optional(),
  device_time: isoTimestampSchema.optional(),
});
export type DevicePollRequestInput = z.infer<typeof devicePollRequestSchema>;

export const deviceScanAckRequestSchema = z.object({
  status: z.enum(['ready', 'busy']),
});
export type DeviceScanAckRequestInput = z.infer<typeof deviceScanAckRequestSchema>;

export const deviceScanResultRequestSchema = z.object({
  scanned_tag: z.string().trim().min(1),
});
export type DeviceScanResultRequestInput = z.infer<typeof deviceScanResultRequestSchema>;
