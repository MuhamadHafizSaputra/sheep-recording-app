import fs from 'node:fs';
import path from 'node:path';

export type QueuePayload = Record<string, unknown> & { pass_id?: string };

export interface QueuedPassEntry {
  filename: string;
  filePath: string;
  seq: number;
  passId: string;
  payload: QueuePayload;
}

export interface QuarantinedPassEntry {
  filename: string;
  filePath: string;
  passId: string;
  quarantinedAt: string;
  httpStatus: number;
  errorCode: string | null;
  errorBody: unknown;
  queueFilename: string;
  payload: QueuePayload;
}

interface QueueState {
  next_seq: number;
}

function atomicWriteJson(filePath: string, data: unknown): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function parseSeqFromFilename(filename: string): number {
  const match = /^(\d+)_/.exec(filename);
  return match ? Number(match[1]) : Number.MAX_SAFE_INTEGER;
}

function parsePassIdFromFilename(filename: string): string {
  const match = /^\d+_(.+)\.json$/.exec(filename);
  return match ? match[1] : filename.replace(/\.json$/, '');
}

/**
 * Disk-backed microSD simulation enforcing strict FIFO ordering (/queue/)
 * and permanent-rejection quarantine (/quarantine/) per SRS TB-06 and api-contract.md.
 */
export class SdQueue {
  readonly sdDir: string;
  readonly queueDir: string;
  readonly quarantineDir: string;
  private readonly statePath: string;

  constructor(sdDir: string) {
    this.sdDir = path.resolve(sdDir);
    this.queueDir = path.join(this.sdDir, 'queue');
    this.quarantineDir = path.join(this.sdDir, 'quarantine');
    this.statePath = path.join(this.sdDir, 'state.json');
    this.ensureDirs();
  }

  ensureDirs(): void {
    fs.mkdirSync(this.queueDir, { recursive: true });
    fs.mkdirSync(this.quarantineDir, { recursive: true });
  }

  private allocateSeq(): number {
    this.ensureDirs();
    let nextSeq = 1;
    if (fs.existsSync(this.statePath)) {
      try {
        const state = JSON.parse(fs.readFileSync(this.statePath, 'utf8')) as QueueState;
        if (Number.isInteger(state.next_seq) && state.next_seq > 0) {
          nextSeq = state.next_seq;
        }
      } catch {
        nextSeq = 1;
      }
    }

    // Ensure sequence never collides with existing files on disk after manual edits or crashes.
    const existing = fs
      .readdirSync(this.queueDir)
      .filter((f) => f.endsWith('.json'))
      .map(parseSeqFromFilename)
      .filter((n) => Number.isFinite(n) && n < Number.MAX_SAFE_INTEGER);
    if (existing.length > 0) {
      const maxExisting = Math.max(...existing);
      if (maxExisting >= nextSeq) {
        nextSeq = maxExisting + 1;
      }
    }

    atomicWriteJson(this.statePath, { next_seq: nextSeq + 1 });
    return nextSeq;
  }

  enqueue(payload: QueuePayload): QueuedPassEntry {
    const seq = this.allocateSeq();
    const passId =
      typeof payload.pass_id === 'string' && payload.pass_id.trim().length > 0
        ? payload.pass_id.trim()
        : `unknown-${seq}`;
    const filename = `${String(seq).padStart(6, '0')}_${passId}.json`;
    const filePath = path.join(this.queueDir, filename);
    atomicWriteJson(filePath, payload);
    return { filename, filePath, seq, passId, payload };
  }

  listQueue(): QueuedPassEntry[] {
    this.ensureDirs();
    const files = fs
      .readdirSync(this.queueDir)
      .filter((f) => f.endsWith('.json') && !f.endsWith('.tmp'))
      .sort((a, b) => a.localeCompare(b));

    return files.map((filename) => {
      const filePath = path.join(this.queueDir, filename);
      const raw = fs.readFileSync(filePath, 'utf8');
      const payload = JSON.parse(raw) as QueuePayload;
      const passId =
        typeof payload.pass_id === 'string' && payload.pass_id.trim().length > 0
          ? payload.pass_id.trim()
          : parsePassIdFromFilename(filename);
      return {
        filename,
        filePath,
        seq: parseSeqFromFilename(filename),
        passId,
        payload,
      };
    });
  }

  getQueueCount(): number {
    this.ensureDirs();
    return fs
      .readdirSync(this.queueDir)
      .filter((f) => f.endsWith('.json') && !f.endsWith('.tmp')).length;
  }

  removeQueued(filename: string): void {
    const filePath = path.join(this.queueDir, filename);
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  }

  quarantine(
    entry: QueuedPassEntry,
    info: { httpStatus: number; errorCode: string | null; errorBody: unknown }
  ): string {
    this.ensureDirs();
    const baseName = `${entry.passId}.err.json`;
    let targetPath = path.join(this.quarantineDir, baseName);
    if (fs.existsSync(targetPath)) {
      targetPath = path.join(this.quarantineDir, `${entry.passId}_${Date.now()}.err.json`);
    }

    const record = {
      quarantined_at: new Date().toISOString(),
      http_status: info.httpStatus,
      error_code: info.errorCode,
      error_body: info.errorBody,
      queue_filename: entry.filename,
      payload: entry.payload,
    };
    atomicWriteJson(targetPath, record);
    this.removeQueued(entry.filename);
    return targetPath;
  }

  listQuarantine(): QuarantinedPassEntry[] {
    this.ensureDirs();
    const files = fs
      .readdirSync(this.quarantineDir)
      .filter((f) => f.endsWith('.json') && !f.endsWith('.tmp'))
      .sort((a, b) => a.localeCompare(b));

    return files.map((filename) => {
      const filePath = path.join(this.quarantineDir, filename);
      const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as {
        quarantined_at: string;
        http_status: number;
        error_code: string | null;
        error_body: unknown;
        queue_filename: string;
        payload: QueuePayload;
      };
      const passId =
        typeof raw.payload?.pass_id === 'string'
          ? raw.payload.pass_id
          : filename.replace(/\.err\.json$/, '');
      return {
        filename,
        filePath,
        passId,
        quarantinedAt: raw.quarantined_at,
        httpStatus: raw.http_status,
        errorCode: raw.error_code ?? null,
        errorBody: raw.error_body,
        queueFilename: raw.queue_filename,
        payload: raw.payload,
      };
    });
  }

  clear(): void {
    if (fs.existsSync(this.sdDir)) {
      fs.rmSync(this.sdDir, { recursive: true, force: true });
    }
    this.ensureDirs();
  }
}
