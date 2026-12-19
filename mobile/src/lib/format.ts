/**
 * Utilitas pemformatan Bahasa Indonesia (koma desimal, satuan SI berspasi, zona waktu peternakan).
 * Selaras dengan shared/src/format.ts.
 */
import type {
  AgeAssessmentCode,
  BirthPrecision,
  HealthRecordKind,
  MemberRole,
  PassDecisionOutcome,
  PregnancyResult,
  RecordCategory,
  ReproductionKind,
  SheepSex,
  SheepStatus,
} from './types';

const DEFAULT_TIME_ZONE = 'Asia/Jakarta';

const ID_MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
] as const;

export function formatDecimalId(value: number, fractionDigits = 1): string {
  return value.toFixed(fractionDigits).replace('.', ',');
}

export function formatWeightKg(value: number | null | undefined, fractionDigits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '-';
  }
  return `${formatDecimalId(value, fractionDigits)} kg`;
}

export function formatChangePct(value: number | null | undefined, fractionDigits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '-';
  }
  const sign = value > 0 ? '+' : '';
  return `${sign}${formatDecimalId(value, fractionDigits)}%`;
}

export function formatDailyGainG(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '-';
  }
  const rounded = Math.round(value);
  const sign = rounded > 0 ? '+' : '';
  return `${sign}${rounded} g/hari`;
}

export function formatFarmDate(
  isoOrDate: string | Date | null | undefined,
  timeZone: string = DEFAULT_TIME_ZONE
): string {
  if (!isoOrDate) return '-';

  if (typeof isoOrDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(isoOrDate)) {
    const [year, month, day] = isoOrDate.split('-').map(Number);
    if (!year || !month || !day || month < 1 || month > 12) return isoOrDate;
    return `${day} ${ID_MONTHS_SHORT[month - 1]} ${year}`;
  }

  const date = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(date.getTime())) return '-';

  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const year = parts.find((p) => p.type === 'year')?.value;
    const month = Number(parts.find((p) => p.type === 'month')?.value);
    const day = Number(parts.find((p) => p.type === 'day')?.value);
    if (!year || !month || !day) return '-';
    return `${day} ${ID_MONTHS_SHORT[month - 1]} ${year}`;
  } catch {
    return `${date.getDate()} ${ID_MONTHS_SHORT[date.getMonth()]} ${date.getFullYear()}`;
  }
}

export function formatFarmShortDate(
  isoOrDate: string | Date | null | undefined,
  timeZone: string = DEFAULT_TIME_ZONE
): string {
  const full = formatFarmDate(isoOrDate, timeZone);
  if (full === '-') return full;
  const parts = full.split(' ');
  return parts.length >= 2 ? `${parts[0]} ${parts[1]}` : full;
}

export function formatFarmDateTime(
  isoOrDate: string | Date | null | undefined,
  timeZone: string = DEFAULT_TIME_ZONE
): string {
  if (!isoOrDate) return '-';
  const date = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(date.getTime())) return '-';

  const dateText = formatFarmDate(date, timeZone);
  try {
    const timeText = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(date);
    return `${dateText}, ${timeText}`;
  } catch {
    const hh = String(date.getHours()).padStart(2, '0');
    const mm = String(date.getMinutes()).padStart(2, '0');
    return `${dateText}, ${hh}:${mm}`;
  }
}

export function todayDateOnly(timeZone: string = DEFAULT_TIME_ZONE): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // Fallback UTC local date
  }
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isValidDateOnly(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function parseDecimalInput(raw: string): number | null {
  const normalized = raw.trim().replace(',', '.');
  if (!normalized) return null;
  const num = Number(normalized);
  return Number.isFinite(num) ? num : NaN;
}

export function statusLabel(status: SheepStatus): string {
  switch (status) {
    case 'active':
      return 'Aktif';
    case 'sold':
      return 'Terjual';
    case 'deceased':
      return 'Mati';
  }
}

export function sexLabel(sex: SheepSex | null | undefined): string {
  if (sex === 'female') return 'Betina';
  if (sex === 'male') return 'Jantan';
  return 'Belum diisi';
}

export function birthPrecisionLabel(precision: BirthPrecision): string {
  switch (precision) {
    case 'exact':
      return 'Pasti';
    case 'estimated':
      return 'Perkiraan';
    case 'unknown':
      return 'Belum diketahui';
  }
}

export function roleLabel(role: MemberRole): string {
  switch (role) {
    case 'farmer':
      return 'Peternak';
    case 'tester':
      return 'Penguji';
    case 'admin':
      return 'Admin';
  }
}

export function categoryLabel(category: RecordCategory): string {
  switch (category) {
    case 'health':
      return 'Kesehatan';
    case 'feed':
      return 'Pemberian pakan';
    case 'reproduction':
      return 'Reproduksi';
  }
}

export function healthKindLabel(kind: HealthRecordKind): string {
  switch (kind) {
    case 'observation':
      return 'Pengamatan kondisi';
    case 'vaccination':
      return 'Vaksinasi';
    case 'medication':
      return 'Pemberian obat';
    case 'care':
      return 'Perawatan lain';
  }
}

export function reproductionKindLabel(kind: ReproductionKind): string {
  switch (kind) {
    case 'mating':
      return 'Perkawinan';
    case 'pregnancy_check':
      return 'Pemeriksaan kebuntingan';
    case 'birth':
      return 'Kelahiran';
  }
}

export function pregnancyResultLabel(result: PregnancyResult): string {
  switch (result) {
    case 'positive':
      return 'Bunting';
    case 'negative':
      return 'Tidak bunting';
    case 'uncertain':
      return 'Belum dapat dipastikan';
  }
}

export function outcomeLabel(outcome: PassDecisionOutcome): string {
  switch (outcome) {
    case 'official':
      return 'Resmi (official)';
    case 'no_assignment':
      return 'Tanpa penugasan';
    case 'ambiguous_assignment':
      return 'Penugasan ambigu';
    case 'untrusted_clock':
      return 'Jam tidak tepercaya';
  }
}

export function ageAssessmentReason(code: AgeAssessmentCode): string {
  switch (code) {
    case 'no_official_weight':
      return 'Belum ada bobot resmi pada profil ini.';
    case 'birth_date_uncertain':
      return 'Tanggal lahir belum diketahui pasti atau masih berupa perkiraan.';
    case 'measurement_before_birth':
      return 'Waktu pengukuran lebih awal daripada tanggal lahir.';
    case 'no_reviewed_reference':
      return 'Belum tersedia acuan bobot umur yang ditinjau untuk kelompok domba ini.';
    case 'ambiguous_reference':
      return 'Terdapat lebih dari satu acuan yang cocok sehingga penilaian ditahan.';
    case 'below_reference':
      return 'Bobot resmi terakhir berada di bawah batas bawah acuan umur.';
    case 'at_or_above_reference':
      return 'Bobot resmi terakhir berada pada atau di atas batas bawah acuan umur.';
  }
}

export function getInitials(name: string | null | undefined): string {
  if (!name) return 'P';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'P';
  if (parts.length === 1) return parts[0].slice(0, 1).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}
