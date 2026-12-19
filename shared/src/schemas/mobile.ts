import { z } from 'zod';
import { isoTimestampSchema, uuidSchema } from './device';

export const dateOnlySchema = z
  .string()
  .trim()
  .refine(
    (value) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        return false;
      }
      const [y, m, d] = value.split('-').map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d));
      return (
        dt.getUTCFullYear() === y &&
        dt.getUTCMonth() === m - 1 &&
        dt.getUTCDate() === d
      );
    },
    { message: 'Tanggal harus berformat YYYY-MM-DD yang valid.' }
  );

export const sheepSexSchema = z.enum(['female', 'male']);
export type SheepSex = z.infer<typeof sheepSexSchema>;

export const birthPrecisionSchema = z.enum(['unknown', 'estimated', 'exact']);
export type BirthPrecision = z.infer<typeof birthPrecisionSchema>;

export const sheepStatusSchema = z.enum(['active', 'sold', 'deceased']);
export type SheepStatus = z.infer<typeof sheepStatusSchema>;

export const sheepListQuerySchema = z.object({
  q: z.string().trim().optional(),
  status: z.enum(['active', 'sold', 'deceased', 'all']).default('active'),
});
export type SheepListQuery = z.infer<typeof sheepListQuerySchema>;

export const createSheepSchema = z
  .object({
    display_name: z.string().trim().min(1, 'Nama domba wajib diisi.'),
    identifying_marks: z.string().trim().nullable().optional(),
    breed: z.string().trim().nullable().optional(),
    sex: sheepSexSchema.nullable().optional(),
    birth_date: dateOnlySchema.nullable().optional(),
    birth_precision: birthPrecisionSchema.default('unknown'),
    dam_id: uuidSchema.nullable().optional(),
    sire_id: uuidSchema.nullable().optional(),
  })
  .superRefine((data, ctx) => {
    const hasBirthDate = data.birth_date !== null && data.birth_date !== undefined;
    if (hasBirthDate !== (data.birth_precision !== 'unknown')) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['birth_precision'],
        message: 'Tanggal lahir dan tingkat kepastian tanggal lahir harus konsisten.',
      });
    }
    if (data.dam_id && data.sire_id && data.dam_id === data.sire_id) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['sire_id'],
        message: 'Induk betina (dam_id) dan pejantan (sire_id) tidak boleh sama.',
      });
    }
  });
export type CreateSheepInput = z.infer<typeof createSheepSchema>;

export const updateSheepSchema = z
  .object({
    display_name: z.string().trim().min(1).optional(),
    identifying_marks: z.string().trim().nullable().optional(),
    breed: z.string().trim().nullable().optional(),
    sex: sheepSexSchema.nullable().optional(),
    birth_date: dateOnlySchema.nullable().optional(),
    birth_precision: birthPrecisionSchema.optional(),
    status: sheepStatusSchema.optional(),
    dam_id: uuidSchema.nullable().optional(),
    sire_id: uuidSchema.nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.birth_date !== undefined && data.birth_precision !== undefined) {
      const hasBirthDate = data.birth_date !== null;
      if (hasBirthDate !== (data.birth_precision !== 'unknown')) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['birth_precision'],
          message: 'Tanggal lahir dan tingkat kepastian tanggal lahir harus konsisten.',
        });
      }
    }
    if (data.dam_id && data.sire_id && data.dam_id === data.sire_id) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['sire_id'],
        message: 'Induk betina (dam_id) dan pejantan (sire_id) tidak boleh sama.',
      });
    }
  });
export type UpdateSheepInput = z.infer<typeof updateSheepSchema>;

// ============================================================
// Maintenance records (health, feed, reproduction)
// ============================================================

export const recordCategorySchema = z.enum(['health', 'feed', 'reproduction']);
export type RecordCategory = z.infer<typeof recordCategorySchema>;

export const healthRecordKindSchema = z.enum([
  'observation',
  'vaccination',
  'medication',
  'care',
]);
export type HealthRecordKind = z.infer<typeof healthRecordKindSchema>;

export const createHealthRecordSchema = z
  .object({
    entry_id: uuidSchema,
    event_date: dateOnlySchema,
    kind: healthRecordKindSchema,
    detail: z.string().trim().min(1, 'Detail catatan kesehatan wajib diisi.'),
    amount: z.number().finite().positive().nullable().optional(),
    unit: z.string().trim().min(1).nullable().optional(),
    lot_number: z.string().trim().nullable().optional(),
    practitioner: z.string().trim().nullable().optional(),
    reason_or_result: z.string().trim().nullable().optional(),
    notes: z.string().trim().nullable().optional(),
  })
  .superRefine((data, ctx) => {
    const hasAmount = data.amount !== null && data.amount !== undefined;
    const hasUnit = data.unit !== null && data.unit !== undefined;
    if (hasAmount !== hasUnit) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: hasAmount ? ['unit'] : ['amount'],
        message: 'Jumlah (amount) dan satuan (unit) harus diisi berpasangan.',
      });
    }
    if (hasAmount && data.kind !== 'vaccination' && data.kind !== 'medication') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['amount'],
        message: 'Dosis hanya berlaku untuk jenis vaksinasi atau pengobatan.',
      });
    }
  });
export type CreateHealthRecordInput = z.infer<typeof createHealthRecordSchema>;

export const updateHealthRecordSchema = z
  .object({
    event_date: dateOnlySchema.optional(),
    kind: healthRecordKindSchema.optional(),
    detail: z.string().trim().min(1).optional(),
    amount: z.number().finite().positive().nullable().optional(),
    unit: z.string().trim().min(1).nullable().optional(),
    lot_number: z.string().trim().nullable().optional(),
    practitioner: z.string().trim().nullable().optional(),
    reason_or_result: z.string().trim().nullable().optional(),
    notes: z.string().trim().nullable().optional(),
  })
  .superRefine((data, ctx) => {
    const amountProvided = data.amount !== undefined;
    const unitProvided = data.unit !== undefined;
    if (amountProvided && unitProvided) {
      const hasAmount = data.amount !== null;
      const hasUnit = data.unit !== null;
      if (hasAmount !== hasUnit) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: hasAmount ? ['unit'] : ['amount'],
          message: 'Jumlah (amount) dan satuan (unit) harus diisi berpasangan.',
        });
      }
    }
  });
export type UpdateHealthRecordInput = z.infer<typeof updateHealthRecordSchema>;

export const feedUnitSchema = z.enum(['kg', 'g', 'liter', 'porsi']);
export type FeedUnit = z.infer<typeof feedUnitSchema>;

export const createFeedRecordSchema = z
  .object({
    entry_id: uuidSchema,
    event_date: dateOnlySchema,
    feed_name: z.string().trim().min(1, 'Nama pakan wajib diisi.'),
    amount: z.number().finite().positive().nullable().optional(),
    unit: feedUnitSchema.nullable().optional(),
    notes: z.string().trim().nullable().optional(),
  })
  .superRefine((data, ctx) => {
    const hasAmount = data.amount !== null && data.amount !== undefined;
    const hasUnit = data.unit !== null && data.unit !== undefined;
    if (hasAmount !== hasUnit) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: hasAmount ? ['unit'] : ['amount'],
        message: 'Jumlah pakan (amount) dan satuan (unit) harus diisi berpasangan.',
      });
    }
  });
export type CreateFeedRecordInput = z.infer<typeof createFeedRecordSchema>;

export const updateFeedRecordSchema = z
  .object({
    event_date: dateOnlySchema.optional(),
    feed_name: z.string().trim().min(1).optional(),
    amount: z.number().finite().positive().nullable().optional(),
    unit: feedUnitSchema.nullable().optional(),
    notes: z.string().trim().nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.amount !== undefined && data.unit !== undefined) {
      const hasAmount = data.amount !== null;
      const hasUnit = data.unit !== null;
      if (hasAmount !== hasUnit) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: hasAmount ? ['unit'] : ['amount'],
          message: 'Jumlah pakan (amount) dan satuan (unit) harus diisi berpasangan.',
        });
      }
    }
  });
export type UpdateFeedRecordInput = z.infer<typeof updateFeedRecordSchema>;

export const reproductionKindSchema = z.enum(['mating', 'pregnancy_check', 'birth']);
export type ReproductionKind = z.infer<typeof reproductionKindSchema>;

export const pregnancyResultSchema = z.enum(['positive', 'negative', 'uncertain']);
export type PregnancyResult = z.infer<typeof pregnancyResultSchema>;

export const createReproductionRecordSchema = z
  .object({
    entry_id: uuidSchema,
    event_date: dateOnlySchema,
    kind: reproductionKindSchema,
    dam_id: uuidSchema.optional(),
    sire_id: uuidSchema.nullable().optional(),
    mating_method: z.string().trim().nullable().optional(),
    pregnancy_result: pregnancyResultSchema.nullable().optional(),
    total_born: z.number().int().min(1).nullable().optional(),
    born_alive: z.number().int().min(0).nullable().optional(),
    notes: z.string().trim().nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.dam_id && data.sire_id && data.sire_id === data.dam_id) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['sire_id'],
        message: 'Pejantan (sire_id) tidak boleh sama dengan induk (dam_id).',
      });
    }
    if (data.kind !== 'mating') {
      if (data.sire_id !== null && data.sire_id !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['sire_id'],
          message: 'sire_id hanya boleh diisi pada catatan perkawinan.',
        });
      }
      if (data.mating_method !== null && data.mating_method !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['mating_method'],
          message: 'mating_method hanya boleh diisi pada catatan perkawinan.',
        });
      }
    }
    const hasPregnancyResult =
      data.pregnancy_result !== null && data.pregnancy_result !== undefined;
    if ((data.kind === 'pregnancy_check') !== hasPregnancyResult) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['pregnancy_result'],
        message: 'pregnancy_result wajib diisi hanya untuk pemeriksaan kebuntingan.',
      });
    }
    const hasTotalBorn = data.total_born !== null && data.total_born !== undefined;
    if ((data.kind === 'birth') !== hasTotalBorn) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['total_born'],
        message: 'total_born wajib diisi hanya untuk catatan kelahiran.',
      });
    }
    const hasBornAlive = data.born_alive !== null && data.born_alive !== undefined;
    if (data.kind !== 'birth' && hasBornAlive) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['born_alive'],
        message: 'born_alive hanya boleh diisi untuk catatan kelahiran.',
      });
    }
    if (hasBornAlive && hasTotalBorn && data.born_alive! > data.total_born!) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['born_alive'],
        message: 'Jumlah lahir hidup (born_alive) tidak boleh melebihi total lahir (total_born).',
      });
    }
  });
export type CreateReproductionRecordInput = z.infer<typeof createReproductionRecordSchema>;

export const updateReproductionRecordSchema = z
  .object({
    event_date: dateOnlySchema.optional(),
    kind: reproductionKindSchema.optional(),
    sire_id: uuidSchema.nullable().optional(),
    mating_method: z.string().trim().nullable().optional(),
    pregnancy_result: pregnancyResultSchema.nullable().optional(),
    total_born: z.number().int().min(1).nullable().optional(),
    born_alive: z.number().int().min(0).nullable().optional(),
    notes: z.string().trim().nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (
      data.born_alive !== null &&
      data.born_alive !== undefined &&
      data.total_born !== null &&
      data.total_born !== undefined &&
      data.born_alive > data.total_born
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['born_alive'],
        message: 'Jumlah lahir hidup (born_alive) tidak boleh melebihi total lahir (total_born).',
      });
    }
  });
export type UpdateReproductionRecordInput = z.infer<typeof updateReproductionRecordSchema>;

// ============================================================
// Scan requests & RFID tag management
// ============================================================

export const createScanRequestSchema = z.object({
  sheep_id: uuidSchema,
  scale_id: uuidSchema,
  expected_assignment_id: uuidSchema.nullable(),
});
export type CreateScanRequestInput = z.infer<typeof createScanRequestSchema>;

export const commitScanRequestSchema = z.object({
  expected_assignment_id: uuidSchema.nullable(),
});
export type CommitScanRequestInput = z.infer<typeof commitScanRequestSchema>;

export const removeTagSchema = z.object({
  expected_assignment_id: uuidSchema,
});
export type RemoveTagInput = z.infer<typeof removeTagSchema>;

// ============================================================
// Trial observations & dev auth
// ============================================================

export const localOutcomeSchema = z.enum([
  'accepted',
  'rejected',
  'timeout',
  'storage_failure',
]);
export type LocalOutcome = z.infer<typeof localOutcomeSchema>;

export const createTrialObservationSchema = z.object({
  scale_id: uuidSchema,
  pass_id: uuidSchema.nullable().optional(),
  observed_at: isoTimestampSchema,
  local_attempt_ref: z.string().trim().nullable().optional(),
  local_outcome: localOutcomeSchema,
  fully_on_platform: z.boolean().nullable().optional(),
  warning_count: z.number().int().min(0).nullable().optional(),
  reference_kg: z.number().finite().positive().nullable().optional(),
  evidence_ref: z.string().trim().nullable().optional(),
  notes: z.string().trim().nullable().optional(),
});
export type CreateTrialObservationInput = z.infer<typeof createTrialObservationSchema>;

export const devLoginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1).optional(),
});
export type DevLoginInput = z.infer<typeof devLoginSchema>;
