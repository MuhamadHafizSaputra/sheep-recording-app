/**
 * Klien HTTP API Next.js (/api/v1) dengan penanganan amplop error standar,
 * timeout, URL dasar dinamis (LAN / AWS HTTPS), dan hook 401 untuk AP-01.
 */
import { Platform } from 'react-native';
import type {
  ApiErrorEnvelope,
  AuditPassListResponseDto,
  CommitScanResponseDto,
  CreateFeedRecordPayload,
  CreateHealthRecordPayload,
  CreateReproductionRecordPayload,
  CreateSheepPayload,
  DevLoginResponseDto,
  MaintenanceRecordDto,
  MaintenanceRecordsResponseDto,
  MeResponseDto,
  PassDecisionOutcome,
  RecordCategory,
  RemoveTagResponseDto,
  ScanRequestDto,
  SheepDetailDto,
  SheepListResponseDto,
  SheepStatus,
  SheepTagsResponseDto,
  SheepWeightsResponseDto,
  UpdateSheepPayload,
} from './types';

export const DEFAULT_API_BASE_URL =
  process.env.EXPO_PUBLIC_API_BASE_URL ||
  (Platform.OS === 'web'
    ? 'http://localhost:3000/api/v1'
    : 'http://10.0.2.2:3000/api/v1');

export function normalizeApiBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return DEFAULT_API_BASE_URL;
  return trimmed;
}

export class ApiError extends Error {
  status: number;
  code: string;
  field?: string;
  details?: Record<string, unknown>;

  constructor(
    status: number,
    code: string,
    message: string,
    field?: string,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.field = field;
    this.details = details;
  }
}

interface ApiConfig {
  getBaseUrl: () => string;
  getToken: () => string | null;
  onUnauthorized: () => void | Promise<void>;
}

let apiConfig: ApiConfig = {
  getBaseUrl: () => DEFAULT_API_BASE_URL,
  getToken: () => null,
  onUnauthorized: () => {},
};

export function configureApiClient(nextConfig: ApiConfig): void {
  apiConfig = nextConfig;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  skipAuth?: boolean;
  skipUnauthorizedHandler?: boolean;
  timeoutMs?: number;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const baseUrl = normalizeApiBaseUrl(apiConfig.getBaseUrl());
  const url = `${baseUrl}${path.startsWith('/') ? path : `/${path}`}`;
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json; charset=utf-8';
  }

  if (!options.skipAuth) {
    const token = apiConfig.getToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  }

  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? 12000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let response: Response;
  try {
    response = await fetch(url, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    if (err instanceof Error && err.name === 'AbortError') {
      throw new ApiError(
        0,
        'TIMEOUT',
        'Permintaan melebihi batas waktu. Periksa koneksi jaringan dan alamat server API.'
      );
    }
    throw new ApiError(
      0,
      'NETWORK_ERROR',
      'Tidak dapat terhubung ke server API. Periksa jaringan Wi-Fi/4G dan URL server.'
    );
  } finally {
    clearTimeout(timer);
  }

  let json: unknown = null;
  const text = await response.text();
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }

  if (!response.ok) {
    const envelope = json as Partial<ApiErrorEnvelope> | null;
    const code = envelope?.error?.code ?? `HTTP_${response.status}`;
    const message =
      envelope?.error?.message ??
      (response.status === 401
        ? 'Sesi berakhir. Silakan masuk kembali.'
        : response.status === 403
          ? 'Anda tidak memiliki izin untuk mengakses data ini.'
          : response.status === 404
            ? 'Data tidak ditemukan.'
            : `Terjadi kesalahan pada server (${response.status}).`);

    if (response.status === 401 && !options.skipUnauthorizedHandler) {
      await apiConfig.onUnauthorized();
    }

    throw new ApiError(
      response.status,
      code,
      message,
      envelope?.error?.field,
      envelope?.error?.details
    );
  }

  return json as T;
}

export const api = {
  devLogin: (email: string, password?: string) =>
    request<DevLoginResponseDto>('/auth/dev-login', {
      method: 'POST',
      body: password ? { email, password } : { email },
      skipAuth: true,
      skipUnauthorizedHandler: true,
    }),

  getMe: () => request<MeResponseDto>('/me'),

  listSheep: (params: { q?: string; status?: SheepStatus | 'all' } = {}) => {
    const search = new URLSearchParams();
    if (params.q && params.q.trim()) search.set('q', params.q.trim());
    if (params.status) search.set('status', params.status);
    const qs = search.toString();
    return request<SheepListResponseDto>(`/sheep${qs ? `?${qs}` : ''}`);
  },

  createSheep: (payload: CreateSheepPayload) =>
    request<SheepDetailDto>('/sheep', {
      method: 'POST',
      body: payload,
    }),

  getSheep: (sheepId: string) => request<SheepDetailDto>(`/sheep/${sheepId}`),

  updateSheep: (sheepId: string, payload: UpdateSheepPayload) =>
    request<SheepDetailDto>(`/sheep/${sheepId}`, {
      method: 'PATCH',
      body: payload,
    }),

  getSheepWeights: (sheepId: string) =>
    request<SheepWeightsResponseDto>(`/sheep/${sheepId}/weights`),

  listRecords: (sheepId: string, category: RecordCategory | 'all' = 'all') =>
    request<MaintenanceRecordsResponseDto>(
      `/sheep/${sheepId}/records?category=${encodeURIComponent(category)}`
    ),

  createHealthRecord: (sheepId: string, payload: CreateHealthRecordPayload) =>
    request<MaintenanceRecordDto>(`/sheep/${sheepId}/records/health`, {
      method: 'POST',
      body: payload,
    }),

  createFeedRecord: (sheepId: string, payload: CreateFeedRecordPayload) =>
    request<MaintenanceRecordDto>(`/sheep/${sheepId}/records/feed`, {
      method: 'POST',
      body: payload,
    }),

  createReproductionRecord: (sheepId: string, payload: CreateReproductionRecordPayload) =>
    request<MaintenanceRecordDto>(`/sheep/${sheepId}/records/reproduction`, {
      method: 'POST',
      body: payload,
    }),

  updateRecord: (
    sheepId: string,
    category: RecordCategory,
    entryId: string,
    payload: Record<string, unknown>
  ) =>
    request<MaintenanceRecordDto>(`/sheep/${sheepId}/records/${category}/${entryId}`, {
      method: 'PATCH',
      body: payload,
    }),

  deleteRecord: (sheepId: string, category: RecordCategory, entryId: string) =>
    request<{ entry_id: string; category: RecordCategory; deleted_at: string }>(
      `/sheep/${sheepId}/records/${category}/${entryId}`,
      { method: 'DELETE' }
    ),

  getSheepTags: (sheepId: string) =>
    request<SheepTagsResponseDto>(`/sheep/${sheepId}/tags`),

  createScanRequest: (payload: {
    sheep_id: string;
    scale_id: string;
    expected_assignment_id: string | null;
  }) =>
    request<ScanRequestDto>('/scan-requests', {
      method: 'POST',
      body: payload,
    }),

  getScanRequest: (requestId: string) =>
    request<ScanRequestDto>(`/scan-requests/${requestId}`),

  cancelScanRequest: (requestId: string) =>
    request<ScanRequestDto>(`/scan-requests/${requestId}/cancel`, {
      method: 'POST',
    }),

  commitScanRequest: (requestId: string, expectedAssignmentId: string | null) =>
    request<CommitScanResponseDto>(`/scan-requests/${requestId}/commit`, {
      method: 'POST',
      body: { expected_assignment_id: expectedAssignmentId },
    }),

  removeTag: (sheepId: string, expectedAssignmentId: string) =>
    request<RemoveTagResponseDto>(`/sheep/${sheepId}/tags/remove`, {
      method: 'POST',
      body: { expected_assignment_id: expectedAssignmentId },
    }),

  listAuditPasses: (params: { q?: string; outcome?: PassDecisionOutcome | 'all' } = {}) => {
    const search = new URLSearchParams();
    if (params.outcome && params.outcome !== 'all') {
      search.set('outcome', params.outcome);
    }
    if (params.q && params.q.trim()) {
      const term = params.q.trim();
      const isUuid =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(term);
      if (isUuid) {
        search.set('pass_id', term);
      } else {
        search.set('original_tag', term);
      }
    }
    const qs = search.toString();
    return request<AuditPassListResponseDto>(`/audit/passes${qs ? `?${qs}` : ''}`);
  },
};
