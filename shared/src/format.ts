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

/**
 * Formats a number using Indonesian decimal comma (e.g. 30.0 -> "30,0").
 */
export function formatDecimalId(value: number, fractionDigits = 1): string {
  return value.toFixed(fractionDigits).replace('.', ',');
}

/**
 * Formats weight in kilograms using Indonesian style (e.g. 30 -> "30,0 kg").
 */
export function formatWeightKg(value: number | null | undefined, fractionDigits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '-';
  }
  return `${formatDecimalId(value, fractionDigits)} kg`;
}

/**
 * Formats percentage change with explicit sign (e.g. 4.7 -> "+4,7%", -4 -> "-4,0%").
 */
export function formatChangePct(value: number | null | undefined, fractionDigits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '-';
  }
  const sign = value > 0 ? '+' : '';
  return `${sign}${formatDecimalId(value, fractionDigits)}%`;
}

/**
 * Formats average daily gain (PBBH) in g/hari (e.g. 100 -> "+100 g/hari", -86 -> "-86 g/hari").
 */
export function formatDailyGainG(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '-';
  }
  const rounded = Math.round(value);
  const sign = rounded > 0 ? '+' : '';
  return `${sign}${rounded} g/hari`;
}

/**
 * Formats an ISO timestamp or Date as a short Indonesian calendar date in the farm timezone
 * (e.g. "15 Nov 2026").
 */
export function formatFarmDate(
  isoOrDate: string | Date | null | undefined,
  timeZone: string = DEFAULT_TIME_ZONE
): string {
  if (!isoOrDate) return '-';

  // Plain YYYY-MM-DD date string (no timezone shift)
  if (typeof isoOrDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(isoOrDate)) {
    const [year, month, day] = isoOrDate.split('-').map(Number);
    return `${day} ${ID_MONTHS_SHORT[month - 1]} ${year}`;
  }

  const date = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(date.getTime())) return '-';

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
}

/**
 * Formats an ISO timestamp as date + HH:mm in the farm timezone
 * (e.g. "15 Nov 2026, 09:05").
 */
export function formatFarmDateTime(
  isoOrDate: string | Date | null | undefined,
  timeZone: string = DEFAULT_TIME_ZONE
): string {
  if (!isoOrDate) return '-';
  const date = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(date.getTime())) return '-';

  const dateText = formatFarmDate(date, timeZone);
  const timeText = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);

  return `${dateText}, ${timeText}`;
}
