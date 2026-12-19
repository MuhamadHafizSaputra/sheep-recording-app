import fs from 'node:fs';
import path from 'node:path';
import { Client } from 'pg';
import { DATABASE_DIR, getDatabaseUrl } from './env';

interface ObservationRow {
  observation_id: string;
  observed_at: Date;
  device_code: string;
  local_attempt_ref: string | null;
  local_outcome: string;
  fully_on_platform: boolean | null;
  warning_count: number | null;
  pass_id: string | null;
  original_tag: string | null;
  measured_at: Date | null;
  decision_outcome: string | null;
  assignment_active_at_decision: boolean | null;
  local_weight_kg: string | null;
  reference_kg: string | null;
  abs_error_kg: string | null;
  evidence_ref: string | null;
  notes: string | null;
}

function escapeCsv(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function formatMdValue(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined || value === '') return '-';
  return String(value).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function toIso(d: Date | null): string {
  return d ? d.toISOString() : '';
}

async function run(): Promise<void> {
  const databaseUrl = getDatabaseUrl();
  const exportDir = path.join(DATABASE_DIR, 'exports');
  fs.mkdirSync(exportDir, { recursive: true });

  const client = new Client({ connectionString: databaseUrl });
  await client.connect();

  try {
    const res = await client.query<ObservationRow>(`
      SELECT
        o.observation_id,
        o.observed_at,
        s.device_code,
        o.local_attempt_ref,
        o.local_outcome,
        o.fully_on_platform,
        o.warning_count,
        o.pass_id,
        p.original_tag,
        p.measured_at,
        d.outcome AS decision_outcome,
        d.assignment_active_at_decision,
        p.local_weight_kg,
        o.reference_kg,
        CASE
          WHEN p.local_weight_kg IS NOT NULL AND o.reference_kg IS NOT NULL
            THEN abs(p.local_weight_kg - o.reference_kg)
          ELSE NULL
        END AS abs_error_kg,
        o.evidence_ref,
        o.notes
      FROM sheep_recording.trial_observations o
      JOIN sheep_recording.scales s ON s.scale_id = o.scale_id
      LEFT JOIN sheep_recording.weighing_passes p ON p.pass_id = o.pass_id
      LEFT JOIN sheep_recording.pass_decisions d ON d.pass_id = o.pass_id
      ORDER BY o.observed_at ASC, o.observation_id ASC
    `);

    const rows = res.rows;
    const errors = rows
      .map((r) => (r.abs_error_kg !== null ? Number(r.abs_error_kg) : null))
      .filter((v): v is number => v !== null && Number.isFinite(v));

    const mae =
      errors.length > 0 ? errors.reduce((acc, v) => acc + v, 0) / errors.length : null;
    const maxErr = errors.length > 0 ? Math.max(...errors) : null;
    const minErr = errors.length > 0 ? Math.min(...errors) : null;

    const csvHeaders = [
      'observation_id',
      'observed_at',
      'device_code',
      'local_attempt_ref',
      'local_outcome',
      'fully_on_platform',
      'warning_count',
      'pass_id',
      'original_tag',
      'measured_at',
      'decision_outcome',
      'assignment_active_at_decision',
      'local_weight_kg',
      'reference_kg',
      'abs_error_kg',
      'evidence_ref',
      'notes',
    ];

    const csvLines = [csvHeaders.join(',')];
    for (const r of rows) {
      csvLines.push(
        [
          r.observation_id,
          toIso(r.observed_at),
          r.device_code,
          r.local_attempt_ref,
          r.local_outcome,
          r.fully_on_platform,
          r.warning_count,
          r.pass_id,
          r.original_tag,
          toIso(r.measured_at),
          r.decision_outcome,
          r.assignment_active_at_decision,
          r.local_weight_kg,
          r.reference_kg,
          r.abs_error_kg,
          r.evidence_ref,
          r.notes,
        ]
          .map(escapeCsv)
          .join(',')
      );
    }
    const csvContent = `${csvLines.join('\n')}\n`;

    const generatedAt = new Date().toISOString();
    const mdLines = [
      '# Ekspor Observasi Uji Lapangan (`trial_observations`)',
      '',
      `- Waktu ekspor: \`${generatedAt}\``,
      `- Total observasi: **${rows.length}**`,
      `- Observasi berpasangan (punya \`local_weight_kg\` & \`reference_kg\`): **${errors.length}**`,
      mae !== null
        ? `- MAE (\`|local_weight_kg - reference_kg|\`): **${mae.toFixed(3).replace('.', ',')} kg** (min: ${minErr!.toFixed(3).replace('.', ',')} kg, maks: ${maxErr!.toFixed(3).replace('.', ',')} kg)`
        : '- MAE: _belum tersedia (belum ada observasi berpasangan)_',
      '',
    ];

    if (rows.length === 0) {
      mdLines.push('_Belum ada data observasi lapangan._');
    } else {
      mdLines.push(
        '| Waktu | Alat | Hasil Lokal | Tag Asli | Outcome Server | Aktif Saat Putusan | Lokal (kg) | Acuan (kg) | Galat Absolut (kg) | Bukti |'
      );
      mdLines.push('|---|---|---|---|---|---|---:|---:|---:|---|');
      for (const r of rows) {
        const localKg =
          r.local_weight_kg !== null ? Number(r.local_weight_kg).toFixed(2).replace('.', ',') : '-';
        const refKg =
          r.reference_kg !== null ? Number(r.reference_kg).toFixed(2).replace('.', ',') : '-';
        const errKg =
          r.abs_error_kg !== null ? Number(r.abs_error_kg).toFixed(3).replace('.', ',') : '-';
        mdLines.push(
          `| ${formatMdValue(toIso(r.observed_at))} | ${formatMdValue(r.device_code)} | ${formatMdValue(r.local_outcome)} | ${formatMdValue(r.original_tag)} | ${formatMdValue(r.decision_outcome)} | ${formatMdValue(r.assignment_active_at_decision)} | ${localKg} | ${refKg} | ${errKg} | ${formatMdValue(r.evidence_ref)} |`
        );
      }
    }
    const mdContent = `${mdLines.join('\n')}\n`;

    const stamp = generatedAt.replace(/[:.]/g, '-');
    const csvDated = path.join(exportDir, `observations-${stamp}.csv`);
    const mdDated = path.join(exportDir, `observations-${stamp}.md`);
    const csvLatest = path.join(exportDir, 'latest.csv');
    const mdLatest = path.join(exportDir, 'latest.md');

    fs.writeFileSync(csvDated, csvContent, 'utf8');
    fs.writeFileSync(mdDated, mdContent, 'utf8');
    fs.writeFileSync(csvLatest, csvContent, 'utf8');
    fs.writeFileSync(mdLatest, mdContent, 'utf8');

    console.log(`[export] Exported ${rows.length} observation(s) (${errors.length} paired).`);
    console.log(`[export] CSV: ${csvLatest}`);
    console.log(`[export] MD : ${mdLatest}`);
    if (mae !== null) {
      console.log(`[export] MAE: ${mae.toFixed(3)} kg`);
    }
  } finally {
    await client.end();
  }
}

run().catch((err) => {
  console.error('[export] Failed:', err);
  process.exit(1);
});
