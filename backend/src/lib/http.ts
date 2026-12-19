import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { uuidSchema, type ApiErrorBody, type ApiErrorEnvelope } from '@sheep/shared';

export class AppError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly field?: string;
  public readonly details?: Record<string, unknown>;

  constructor(
    status: number,
    code: string,
    message: string,
    options?: { field?: string; details?: Record<string, unknown> }
  ) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.field = options?.field;
    this.details = options?.details;
  }
}

export function jsonOk<T>(body: T, status = 200): NextResponse {
  return NextResponse.json(body, { status });
}

export function jsonCreated<T>(body: T): NextResponse {
  return NextResponse.json(body, { status: 201 });
}

export function jsonError(
  status: number,
  code: string,
  message: string,
  options?: { field?: string; details?: Record<string, unknown> }
): NextResponse {
  const error: ApiErrorBody = { code, message };
  if (options?.field !== undefined) {
    error.field = options.field;
  }
  if (options?.details !== undefined) {
    error.details = options.details;
  }
  const envelope: ApiErrorEnvelope = { error };
  return NextResponse.json(envelope, { status });
}

export function formatZodError(err: ZodError): NextResponse {
  const first = err.issues[0];
  const field = first && first.path.length > 0 ? first.path.map(String).join('.') : undefined;
  const message = first?.message ?? 'Payload permintaan tidak valid.';
  return jsonError(400, 'VALIDATION_ERROR', message, {
    field,
    details: {
      issues: err.issues.map((issue) => ({
        path: issue.path.map(String).join('.'),
        message: issue.message,
      })),
    },
  });
}

export async function parseJsonBody(request: Request): Promise<unknown> {
  let text: string;
  try {
    text = await request.text();
  } catch {
    throw new AppError(400, 'INVALID_JSON', 'Body permintaan tidak dapat dibaca.');
  }

  if (!text.trim()) {
    throw new AppError(400, 'INVALID_JSON', 'Body JSON tidak boleh kosong.');
  }

  try {
    return JSON.parse(text);
  } catch {
    throw new AppError(400, 'INVALID_JSON', 'Format JSON tidak valid.');
  }
}

export function parseUuidParam(value: string, paramName: string): string {
  const parsed = uuidSchema.safeParse(value);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', `Parameter ${paramName} harus berformat UUID yang valid.`, {
      field: paramName,
    });
  }
  return parsed.data;
}

interface PgLikeError {
  code?: string;
  constraint?: string;
  message?: string;
  detail?: string;
}

function isPgError(err: unknown): err is PgLikeError {
  return typeof err === 'object' && err !== null && 'code' in err && typeof (err as PgLikeError).code === 'string';
}

export function mapPgError(err: PgLikeError): NextResponse | null {
  switch (err.code) {
    case '23P01':
      return jsonError(
        409,
        'TAG_INTERVAL_OVERLAP',
        'Rentang penugasan tag bertumpuk dengan penugasan lain pada peternakan atau domba yang sama.',
        { details: err.constraint ? { constraint: err.constraint } : undefined }
      );
    case '23505':
      if (err.constraint === 'uq_scan_requests_active_scale') {
        return jsonError(
          409,
          'SCALE_SCAN_IN_PROGRESS',
          'Timbangan ini sedang memiliki permintaan pemindaian RFID yang aktif.'
        );
      }
      return jsonError(409, 'UNIQUE_CONFLICT', err.detail ?? 'Data sudah ada (konflik keunikan).', {
        details: err.constraint ? { constraint: err.constraint } : undefined,
      });
    case '23503':
      return jsonError(
        400,
        'REFERENCE_ERROR',
        'Referensi data tidak ditemukan atau berada di peternakan berbeda.',
        { details: err.constraint ? { constraint: err.constraint } : undefined }
      );
    case '23514':
      return jsonError(400, 'VALIDATION_ERROR', err.message ?? 'Data melanggar batasan validasi.', {
        details: err.constraint ? { constraint: err.constraint } : undefined,
      });
    case '22P02':
      return jsonError(400, 'VALIDATION_ERROR', 'Format nilai atau tipe data tidak valid.');
    case '22003':
      return jsonError(400, 'VALIDATION_ERROR', 'Nilai angka berada di luar batas yang didukung.');
    case 'P0001':
      return jsonError(400, 'VALIDATION_ERROR', err.message ?? 'Validasi aturan domain gagal.');
    default:
      return null;
  }
}

export function handleRouteError(err: unknown): NextResponse {
  if (err instanceof AppError) {
    return jsonError(err.status, err.code, err.message, {
      field: err.field,
      details: err.details,
    });
  }

  if (err instanceof ZodError) {
    return formatZodError(err);
  }

  if (isPgError(err)) {
    const mapped = mapPgError(err);
    if (mapped) {
      return mapped;
    }
  }

  console.error('Unhandled API error:', err instanceof Error ? err.message : 'Unknown error');
  return jsonError(500, 'INTERNAL_ERROR', 'Terjadi kesalahan internal pada server.');
}
