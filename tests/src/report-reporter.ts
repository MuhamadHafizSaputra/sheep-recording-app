import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { File, Reporter, Task } from 'vitest';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPORT_PATH = path.resolve(__dirname, '..', 'last-run-report.md');

const SRS_CRITERIA: Array<{ id: string; title: string; automated: boolean }> = [
  { id: 'U-01', title: 'Profil dan tiga jenis catatan pemeliharaan', automated: true },
  { id: 'U-02', title: 'Pemasangan tag RFID pertama', automated: true },
  { id: 'U-03', title: 'Pindai sibuk, batal, kedaluwarsa, dan penggantian tag', automated: true },
  { id: 'U-04', title: 'Konflik konkurensi saat menyimpan penugasan tag', automated: true },
  { id: 'U-05', title: 'Timbang normal dan sesi stabil resmi', automated: true },
  { id: 'U-06', title: 'Integrasi gerbang fisik dan timbangan acuan (lapangan)', automated: false },
  { id: 'U-07', title: 'Pelepasan, pemakaian kembali tag, dan sesi tertunda', automated: true },
  { id: 'U-08', title: 'Validasi satu rekaman unggahan lengkap', automated: true },
  { id: 'U-09', title: 'Respons hilang, pengiriman bersamaan, dan varian format', automated: true },
  { id: 'U-10', title: 'Konflik isi payload dan karantina antrean FIFO', automated: true },
  { id: 'U-11', title: 'Kelayakan gagal (clock/unassigned) dan eksklusi GiST', automated: true },
  { id: 'U-12', title: 'Akses tanpa izin (perangkat & lintas peternakan)', automated: true },
  { id: 'U-13', title: 'Ketahanan antrean microSD lintas mulai ulang proses', automated: true },
  { id: 'U-14', title: 'Penggantian tag saat antrean belum selesai (uji utama)', automated: true },
  { id: 'U-15', title: 'Pergantian akun, idempotensi entry_id, dan kontrol akses', automated: true },
  { id: 'U-16', title: 'Riwayat bobot setelah penggantian tag dan sesi ditahan', automated: true },
  { id: 'U-17', title: 'Perhitungan perubahan bobot (%) dan PBBH (g/hari)', automated: true },
  { id: 'U-18', title: 'Penanda bobot menurut umur (Opsional / Fase 2)', automated: true },
];

interface CollectedTest {
  fullName: string;
  state: 'pass' | 'fail' | 'skip' | 'other';
  durationMs: number;
  srsIds: string[];
  errorMessage?: string;
}

function collectTasks(tasks: Task[], parentTitles: string[], out: CollectedTest[]): void {
  for (const task of tasks) {
    const chain = [...parentTitles, task.name];
    if (task.type === 'suite') {
      collectTasks(task.tasks, chain, out);
      continue;
    }
    const fullName = chain.join(' > ');
    const ids = Array.from(new Set(fullName.match(/\bU-(?:0[1-9]|1[0-8])\b/g) ?? []));
    const rawState = task.result?.state;
    const state: CollectedTest['state'] =
      rawState === 'pass'
        ? 'pass'
        : rawState === 'fail'
          ? 'fail'
          : rawState === 'skip'
            ? 'skip'
            : 'other';
    const firstErr = task.result?.errors?.[0]?.message;
    out.push({
      fullName,
      state,
      durationMs: task.result?.duration ?? 0,
      srsIds: ids,
      errorMessage: firstErr ? firstErr.split(/\r?\n/)[0] : undefined,
    });
  }
}

export default class AcceptanceReportReporter implements Reporter {
  private startTime = Date.now();

  onInit(): void {
    this.startTime = Date.now();
  }

  onFinished(files: File[] = []): void {
    const tests: CollectedTest[] = [];
    for (const file of files) {
      collectTasks(file.tasks, [path.basename(file.filepath)], tests);
    }

    const totalPass = tests.filter((t) => t.state === 'pass').length;
    const totalFail = tests.filter((t) => t.state === 'fail').length;
    const totalSkip = tests.filter((t) => t.state === 'skip').length;
    const elapsedSec = ((Date.now() - this.startTime) / 1000).toFixed(2);
    const generatedAt = new Date().toISOString();

    const lines: string[] = [
      '# Acceptance Test Run Report (SRS `U-01`–`U-18`)',
      '',
      `- **Generated at (UTC):** ${generatedAt}`,
      `- **API Base URL:** ${process.env.API_BASE_URL ?? 'unknown'}`,
      `- **Total duration:** ${elapsedSec} s`,
      `- **Summary:** ${totalPass} passed · ${totalFail} failed · ${totalSkip} skipped (${tests.length} total)`,
      '',
      '## SRS Acceptance Matrix',
      '',
      '| SRS ID | Kriteria | Pass | Fail | Skip | Status |',
      '|---|---|---:|---:|---:|---|',
    ];

    for (const criterion of SRS_CRITERIA) {
      if (!criterion.automated) {
        lines.push(
          `| ${criterion.id} | ${criterion.title} | - | - | - | MANUAL (field test) |`
        );
        continue;
      }
      const matched = tests.filter((t) => t.srsIds.includes(criterion.id));
      const p = matched.filter((t) => t.state === 'pass').length;
      const f = matched.filter((t) => t.state === 'fail').length;
      const s = matched.filter((t) => t.state === 'skip').length;
      let status = 'NOT RUN';
      if (f > 0) status = 'FAIL';
      else if (p > 0) status = 'PASS';
      else if (s > 0) status = 'SKIP';
      lines.push(`| ${criterion.id} | ${criterion.title} | ${p} | ${f} | ${s} | ${status} |`);
    }

    lines.push('', '## Detailed Test Evidence', '', '| Test | Status | Duration (ms) |', '|---|---|---:|');
    for (const t of tests) {
      const escaped = t.fullName.replace(/\|/g, '\\|');
      lines.push(`| ${escaped} | ${t.state.toUpperCase()} | ${Math.round(t.durationMs)} |`);
    }

    const failures = tests.filter((t) => t.state === 'fail');
    if (failures.length > 0) {
      lines.push('', '## Failures', '');
      for (const f of failures) {
        lines.push(`- **${f.fullName}**: \`${f.errorMessage ?? 'unknown error'}\``);
      }
    }

    lines.push('');
    fs.writeFileSync(REPORT_PATH, lines.join('\n'), 'utf8');
  }
}
