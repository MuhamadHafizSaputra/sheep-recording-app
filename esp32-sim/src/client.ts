import type {
  DevicePassStoredResponseDto,
  DevicePollResponseDto,
  DeviceScanAckResponseDto,
  DeviceScanResultResponseDto,
} from '@sheep/shared';
import type { QueuePayload, SdQueue } from './sd-queue';

export interface Esp32ClientConfig {
  apiUrl: string;
  deviceCode: string;
  deviceSecret: string;
  firmwareVersion?: string;
  timeoutMs?: number;
}

export interface HttpCallResult<T = unknown> {
  status: number;
  ok: boolean;
  body: T | null;
  rawText: string;
  networkError?: string;
}

export type FlushItemAction =
  | 'deleted'
  | 'quarantined'
  | 'retained_dropped_receipt'
  | 'retained_invalid_receipt'
  | 'retained_auth_error'
  | 'retained_transient';

export interface FlushItemResult {
  filename: string;
  passId: string;
  httpStatus: number;
  action: FlushItemAction;
  receiptId?: string | null;
  outcome?: string | null;
  assignmentActiveAtDecision?: boolean | null;
  errorCode?: string | null;
  quarantinePath?: string;
  networkError?: string;
}

export interface FlushOptions {
  /** Simulates a dropped HTTP receipt after the server commits the first queued item. */
  dropFirstReceipt?: boolean;
  /** Skip heartbeat poll calls before/after flushing. */
  skipPoll?: boolean;
  /** Stop after processing at most N queued items. */
  maxItems?: number;
}

export interface FlushReport {
  initialQueueCount: number;
  finalQueueCount: number;
  quarantineCount: number;
  stoppedReason: 'empty' | 'auth_error' | 'transient_error' | 'dropped_receipt' | 'max_items' | null;
  results: FlushItemResult[];
}

function normalizeBaseUrl(url: string): string {
  return url.replace(/\/+$/, '');
}

function extractErrorCode(body: unknown): string | null {
  if (!body || typeof body !== 'object') return null;
  const err = (body as { error?: { code?: unknown } }).error;
  if (err && typeof err.code === 'string') return err.code;
  return null;
}

function parseJsonSafe<T>(text: string): T | null {
  if (!text) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

export class Esp32ApiClient {
  readonly apiUrl: string;
  readonly deviceCode: string;
  private readonly deviceSecret: string;
  readonly firmwareVersion: string;
  readonly timeoutMs: number;

  constructor(config: Esp32ClientConfig) {
    this.apiUrl = normalizeBaseUrl(config.apiUrl);
    this.deviceCode = config.deviceCode;
    this.deviceSecret = config.deviceSecret;
    this.firmwareVersion = config.firmwareVersion ?? '0.1.0-sim';
    this.timeoutMs = config.timeoutMs ?? 15_000;
  }

  private async postJson<T>(routePath: string, payload: unknown): Promise<HttpCallResult<T>> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const res = await fetch(`${this.apiUrl}${routePath}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Device-Code': this.deviceCode,
          // Never log Authorization header or deviceSecret (SRS MT-02).
          Authorization: `Bearer ${this.deviceSecret}`,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      const rawText = await res.text();
      return {
        status: res.status,
        ok: res.ok,
        body: parseJsonSafe<T>(rawText),
        rawText,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        status: 0,
        ok: false,
        body: null,
        rawText: '',
        networkError: message,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async poll(params: {
    scaleState?: 'idle' | 'weighing' | 'scanning' | 'syncing' | 'error';
    queuedPassCount?: number;
    deviceTime?: string;
  }): Promise<HttpCallResult<DevicePollResponseDto>> {
    return this.postJson<DevicePollResponseDto>('/api/v1/device/poll', {
      firmware_version: this.firmwareVersion,
      scale_state: params.scaleState ?? 'idle',
      queued_pass_count: params.queuedPassCount ?? 0,
      device_time: params.deviceTime ?? new Date().toISOString(),
    });
  }

  async ackScanRequest(
    requestId: string,
    status: 'ready' | 'busy'
  ): Promise<HttpCallResult<DeviceScanAckResponseDto>> {
    return this.postJson<DeviceScanAckResponseDto>(
      `/api/v1/device/scan-requests/${encodeURIComponent(requestId)}/ack`,
      { status }
    );
  }

  async submitScanResult(
    requestId: string,
    scannedTag: string
  ): Promise<HttpCallResult<DeviceScanResultResponseDto>> {
    return this.postJson<DeviceScanResultResponseDto>(
      `/api/v1/device/scan-requests/${encodeURIComponent(requestId)}/result`,
      { scanned_tag: scannedTag }
    );
  }

  async uploadPass(
    payload: QueuePayload
  ): Promise<HttpCallResult<DevicePassStoredResponseDto>> {
    return this.postJson<DevicePassStoredResponseDto>('/api/v1/device/passes', payload);
  }

  /**
   * Strict FIFO uploader implementing api-contract.md Section 2.3 & SRS TB-06:
   * - Delete from /queue/ ONLY on HTTP 200/201 with matching pass_id, storage_state='stored', non-empty receipt_id.
   * - Move to /quarantine/ on HTTP 409 (conflict) or 400/422 (validation error) and continue flushing.
   * - Retain in /queue/ and pause on 401/403 (auth error) or 429/5xx/timeout/network error.
   */
  async flushQueue(queue: SdQueue, opts: FlushOptions = {}): Promise<FlushReport> {
    const entries = queue.listQueue();
    const initialQueueCount = entries.length;
    const results: FlushItemResult[] = [];
    let stoppedReason: FlushReport['stoppedReason'] = 'empty';

    if (!opts.skipPoll) {
      await this.poll({
        scaleState: initialQueueCount > 0 ? 'syncing' : 'idle',
        queuedPassCount: initialQueueCount,
      });
    }

    let processed = 0;
    for (const entry of entries) {
      if (opts.maxItems !== undefined && processed >= opts.maxItems) {
        stoppedReason = 'max_items';
        break;
      }
      processed += 1;

      const res = await this.uploadPass(entry.payload);

      if (res.status === 0 || res.status === 429 || res.status >= 500) {
        results.push({
          filename: entry.filename,
          passId: entry.passId,
          httpStatus: res.status,
          action: 'retained_transient',
          errorCode: extractErrorCode(res.body),
          networkError: res.networkError,
        });
        stoppedReason = 'transient_error';
        break;
      }

      if (res.status === 401 || res.status === 403) {
        results.push({
          filename: entry.filename,
          passId: entry.passId,
          httpStatus: res.status,
          action: 'retained_auth_error',
          errorCode: extractErrorCode(res.body),
        });
        stoppedReason = 'auth_error';
        break;
      }

      if (res.status === 409 || res.status === 400 || res.status === 422) {
        const errorCode = extractErrorCode(res.body);
        const quarantinePath = queue.quarantine(entry, {
          httpStatus: res.status,
          errorCode,
          errorBody: res.body ?? res.rawText,
        });
        results.push({
          filename: entry.filename,
          passId: entry.passId,
          httpStatus: res.status,
          action: 'quarantined',
          errorCode,
          quarantinePath,
        });
        continue;
      }

      if (res.status === 200 || res.status === 201) {
        const body = res.body as Partial<DevicePassStoredResponseDto> | null;
        const receiptId = typeof body?.receipt_id === 'string' ? body.receipt_id.trim() : '';
        const storageState = body?.storage_state;
        const returnedPassId = body?.pass_id;
        const validReceipt =
          storageState === 'stored' &&
          receiptId.length > 0 &&
          returnedPassId === entry.passId;

        if (opts.dropFirstReceipt && processed === 1) {
          // Intentionally keep file in /queue/ as if response was dropped on wire after commit.
          results.push({
            filename: entry.filename,
            passId: entry.passId,
            httpStatus: res.status,
            action: 'retained_dropped_receipt',
            receiptId: receiptId || null,
            outcome: body?.decision?.outcome ?? null,
            assignmentActiveAtDecision: body?.decision?.assignment_active_at_decision ?? null,
          });
          stoppedReason = 'dropped_receipt';
          break;
        }

        if (validReceipt) {
          queue.removeQueued(entry.filename);
          results.push({
            filename: entry.filename,
            passId: entry.passId,
            httpStatus: res.status,
            action: 'deleted',
            receiptId,
            outcome: body?.decision?.outcome ?? null,
            assignmentActiveAtDecision: body?.decision?.assignment_active_at_decision ?? null,
          });
          continue;
        }

        results.push({
          filename: entry.filename,
          passId: entry.passId,
          httpStatus: res.status,
          action: 'retained_invalid_receipt',
          receiptId: receiptId || null,
          errorCode: 'INVALID_RECEIPT',
        });
        stoppedReason = 'transient_error';
        break;
      }

      // Any unexpected status: fail safe by keeping in queue.
      results.push({
        filename: entry.filename,
        passId: entry.passId,
        httpStatus: res.status,
        action: 'retained_transient',
        errorCode: extractErrorCode(res.body),
      });
      stoppedReason = 'transient_error';
      break;
    }

    const finalQueueCount = queue.getQueueCount();
    if (
      !opts.skipPoll &&
      stoppedReason !== 'auth_error' &&
      stoppedReason !== 'transient_error'
    ) {
      await this.poll({
        scaleState: finalQueueCount > 0 ? 'syncing' : 'idle',
        queuedPassCount: finalQueueCount,
      });
    }

    return {
      initialQueueCount,
      finalQueueCount,
      quarantineCount: queue.listQuarantine().length,
      stoppedReason: finalQueueCount === 0 ? 'empty' : stoppedReason,
      results,
    };
  }
}
