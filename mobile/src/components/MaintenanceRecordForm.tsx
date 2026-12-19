/**
 * Formulir dinamis catatan pemeliharaan (Kesehatan, Pemberian pakan, Reproduksi).
 * - Mempertahankan seluruh isian saat gagal jaringan/validasi (AP-02).
 * - Menggunakan kembali UUID v4 entry_id yang sama pada percobaan ulang untuk penyimpanan baru.
 */
import { useQuery } from '@tanstack/react-query';
import * as Crypto from 'expo-crypto';
import React, { useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Banner, Card, Chip, LabeledInput, PrimaryButton } from '@/components/Ui';
import { api } from '@/lib/api';
import {
  categoryLabel,
  healthKindLabel,
  isValidDateOnly,
  parseDecimalInput,
  pregnancyResultLabel,
  reproductionKindLabel,
  todayDateOnly,
} from '@/lib/format';
import type {
  CreateFeedRecordPayload,
  CreateHealthRecordPayload,
  CreateReproductionRecordPayload,
  FeedUnit,
  HealthRecordKind,
  MaintenanceRecordDto,
  PregnancyResult,
  RecordCategory,
  ReproductionKind,
} from '@/lib/types';
import { theme } from '@/theme';

const CATEGORIES: RecordCategory[] = ['health', 'feed', 'reproduction'];
const HEALTH_KINDS: HealthRecordKind[] = ['observation', 'vaccination', 'medication', 'care'];
const FEED_UNITS: FeedUnit[] = ['kg', 'g', 'liter', 'porsi'];
const REPRO_KINDS: ReproductionKind[] = ['mating', 'pregnancy_check', 'birth'];
const PREGNANCY_RESULTS: PregnancyResult[] = ['positive', 'negative', 'uncertain'];

interface MaintenanceRecordFormProps {
  mode: 'create' | 'edit';
  sheepId: string;
  timeZone: string;
  initial?: MaintenanceRecordDto;
  submitting: boolean;
  serverError: string | null;
  onCreate?: (
    category: RecordCategory,
    payload:
      | CreateHealthRecordPayload
      | CreateFeedRecordPayload
      | CreateReproductionRecordPayload
  ) => void;
  onUpdate?: (category: RecordCategory, payload: Record<string, unknown>) => void;
}

export function MaintenanceRecordForm({
  mode,
  sheepId,
  timeZone,
  initial,
  submitting,
  serverError,
  onCreate,
  onUpdate,
}: MaintenanceRecordFormProps) {
  // UUID v4 stabil per sesi pembukaan formulir tambah (AP-02, U-15)
  const entryIdRef = useRef<string>(initial?.entry_id ?? Crypto.randomUUID());

  const [category, setCategory] = useState<RecordCategory>(initial?.category ?? 'health');
  const [eventDate, setEventDate] = useState(
    initial?.event_date ?? todayDateOnly(timeZone)
  );

  // Kesehatan (PR-02)
  const [healthKind, setHealthKind] = useState<HealthRecordKind>(
    initial?.category === 'health' && initial.kind
      ? (initial.kind as HealthRecordKind)
      : 'observation'
  );
  const [healthDetail, setHealthDetail] = useState(initial?.detail ?? '');
  const [healthAmount, setHealthAmount] = useState(
    initial?.category === 'health' && initial.amount !== null ? String(initial.amount) : ''
  );
  const [healthUnit, setHealthUnit] = useState(
    initial?.category === 'health' && initial.unit ? String(initial.unit) : ''
  );
  const [lotNumber, setLotNumber] = useState(initial?.lot_number ?? '');
  const [practitioner, setPractitioner] = useState(initial?.practitioner ?? '');
  const [reasonOrResult, setReasonOrResult] = useState(initial?.reason_or_result ?? '');

  // Pemberian pakan (PR-03)
  const [feedName, setFeedName] = useState(initial?.feed_name ?? '');
  const [feedAmount, setFeedAmount] = useState(
    initial?.category === 'feed' && initial.amount !== null ? String(initial.amount) : ''
  );
  const [feedUnit, setFeedUnit] = useState<FeedUnit | null>(
    initial?.category === 'feed' && initial.unit
      ? (initial.unit as FeedUnit)
      : null
  );

  // Reproduksi (PR-04)
  const [reproKind, setReproKind] = useState<ReproductionKind>(
    initial?.category === 'reproduction' && initial.kind
      ? (initial.kind as ReproductionKind)
      : 'mating'
  );
  const [sireId, setSireId] = useState<string | null>(initial?.sire_id ?? null);
  const [matingMethod, setMatingMethod] = useState(initial?.mating_method ?? '');
  const [pregnancyResult, setPregnancyResult] = useState<PregnancyResult | null>(
    initial?.pregnancy_result ?? 'positive'
  );
  const [totalBorn, setTotalBorn] = useState(
    initial?.total_born !== null && initial?.total_born !== undefined
      ? String(initial.total_born)
      : ''
  );
  const [bornAlive, setBornAlive] = useState(
    initial?.born_alive !== null && initial?.born_alive !== undefined
      ? String(initial.born_alive)
      : ''
  );

  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [validationError, setValidationError] = useState<string | null>(null);

  const siresQuery = useQuery({
    queryKey: ['sheep', { q: '', status: 'all' }],
    queryFn: () => api.listSheep({ status: 'all' }),
    enabled: category === 'reproduction' && reproKind === 'mating',
  });
  const sireOptions = (siresQuery.data?.items ?? []).filter(
    (item) => item.sheep_id !== sheepId && item.sex !== 'female'
  );

  const handleSubmit = () => {
    setValidationError(null);
    const trimmedDate = eventDate.trim();
    if (!isValidDateOnly(trimmedDate)) {
      setValidationError('Tanggal kejadian wajib diisi dengan format YYYY-MM-DD yang valid.');
      return;
    }

    if (category === 'health') {
      const trimmedDetail = healthDetail.trim();
      if (!trimmedDetail) {
        setValidationError('Uraian atau nama vaksin/obat wajib diisi.');
        return;
      }

      const supportsDose = healthKind === 'vaccination' || healthKind === 'medication';
      const parsedAmount = supportsDose ? parseDecimalInput(healthAmount) : null;
      const trimmedUnit = supportsDose ? healthUnit.trim() : '';

      if (supportsDose) {
        if (parsedAmount !== null && (Number.isNaN(parsedAmount) || parsedAmount <= 0)) {
          setValidationError('Jumlah dosis harus berupa angka positif.');
          return;
        }
        const hasAmount = parsedAmount !== null;
        const hasUnit = trimmedUnit.length > 0;
        if (hasAmount !== hasUnit) {
          setValidationError('Jumlah dosis dan satuan harus diisi berpasangan.');
          return;
        }
      }

      const base = {
        event_date: trimmedDate,
        kind: healthKind,
        detail: trimmedDetail,
        amount: supportsDose && parsedAmount !== null ? parsedAmount : null,
        unit: supportsDose && trimmedUnit ? trimmedUnit : null,
        lot_number: lotNumber.trim() || null,
        practitioner: practitioner.trim() || null,
        reason_or_result: reasonOrResult.trim() || null,
        notes: notes.trim() || null,
      };

      if (mode === 'create' && onCreate) {
        onCreate('health', { entry_id: entryIdRef.current, ...base });
      } else if (onUpdate) {
        onUpdate('health', base);
      }
      return;
    }

    if (category === 'feed') {
      const trimmedFeed = feedName.trim();
      if (!trimmedFeed) {
        setValidationError('Jenis pakan wajib diisi.');
        return;
      }
      const parsedAmount = parseDecimalInput(feedAmount);
      if (parsedAmount !== null && (Number.isNaN(parsedAmount) || parsedAmount <= 0)) {
        setValidationError('Jumlah pakan harus berupa angka positif.');
        return;
      }
      const hasAmount = parsedAmount !== null;
      const hasUnit = feedUnit !== null;
      if (hasAmount !== hasUnit) {
        setValidationError(
          'Jumlah pakan dan satuan harus diisi berpasangan, atau kosongkan keduanya.'
        );
        return;
      }

      const base = {
        event_date: trimmedDate,
        feed_name: trimmedFeed,
        amount: parsedAmount,
        unit: feedUnit,
        notes: notes.trim() || null,
      };

      if (mode === 'create' && onCreate) {
        onCreate('feed', { entry_id: entryIdRef.current, ...base });
      } else if (onUpdate) {
        onUpdate('feed', base);
      }
      return;
    }

    // Reproduksi (PR-04)
    if (reproKind === 'mating') {
      if (sireId && sireId === sheepId) {
        setValidationError('Pejantan tidak boleh sama dengan profil induk.');
        return;
      }
      const base = {
        event_date: trimmedDate,
        kind: 'mating' as const,
        sire_id: sireId,
        mating_method: matingMethod.trim() || null,
        pregnancy_result: null,
        total_born: null,
        born_alive: null,
        notes: notes.trim() || null,
      };
      if (mode === 'create' && onCreate) {
        onCreate('reproduction', { entry_id: entryIdRef.current, ...base });
      } else if (onUpdate) {
        onUpdate('reproduction', base);
      }
      return;
    }

    if (reproKind === 'pregnancy_check') {
      if (!pregnancyResult) {
        setValidationError('Pilih hasil pemeriksaan kebuntingan.');
        return;
      }
      const base = {
        event_date: trimmedDate,
        kind: 'pregnancy_check' as const,
        sire_id: null,
        mating_method: null,
        pregnancy_result: pregnancyResult,
        total_born: null,
        born_alive: null,
        notes: notes.trim() || null,
      };
      if (mode === 'create' && onCreate) {
        onCreate('reproduction', { entry_id: entryIdRef.current, ...base });
      } else if (onUpdate) {
        onUpdate('reproduction', base);
      }
      return;
    }

    // birth
    const parsedTotal = Number(totalBorn.trim());
    if (!totalBorn.trim() || !Number.isInteger(parsedTotal) || parsedTotal < 1) {
      setValidationError('Jumlah seluruh anak lahir wajib bilangan bulat minimal 1.');
      return;
    }

    let parsedAlive: number | null = null;
    if (bornAlive.trim()) {
      const candidate = Number(bornAlive.trim());
      if (!Number.isInteger(candidate) || candidate < 0) {
        setValidationError('Jumlah lahir hidup harus bilangan bulat nol atau lebih.');
        return;
      }
      if (candidate > parsedTotal) {
        setValidationError(
          'Jumlah lahir hidup tidak boleh melebihi jumlah seluruh anak lahir.'
        );
        return;
      }
      parsedAlive = candidate;
    }

    const base = {
      event_date: trimmedDate,
      kind: 'birth' as const,
      sire_id: null,
      mating_method: null,
      pregnancy_result: null,
      total_born: parsedTotal,
      born_alive: parsedAlive,
      notes: notes.trim() || null,
    };

    if (mode === 'create' && onCreate) {
      onCreate('reproduction', { entry_id: entryIdRef.current, ...base });
    } else if (onUpdate) {
      onUpdate('reproduction', base);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        {validationError ? (
          <Banner
            tone="alert"
            title="Periksa Isian"
            message={validationError}
            style={{ marginBottom: theme.spacing.md }}
          />
        ) : null}

        {serverError ? (
          <Banner
            tone="alert"
            title="Gagal Menyimpan — Isian Dipertahankan"
            message={`${serverError} Tekan simpan ulang untuk mencoba kembali tanpa membuat duplikat.`}
            style={{ marginBottom: theme.spacing.md }}
          />
        ) : null}

        {mode === 'create' ? (
          <Card style={styles.card}>
            <Text style={styles.groupLabel}>Kategori Catatan Pemeliharaan</Text>
            <View style={styles.chipRow}>
              {CATEGORIES.map((cat) => (
                <Chip
                  key={cat}
                  label={categoryLabel(cat)}
                  selected={category === cat}
                  onPress={() => {
                    setCategory(cat);
                    setValidationError(null);
                  }}
                />
              ))}
            </View>
          </Card>
        ) : null}

        <Card style={styles.card}>
          <LabeledInput
            label="Tanggal Kejadian (YYYY-MM-DD)"
            required
            value={eventDate}
            onChangeText={setEventDate}
            placeholder="2026-11-05"
            autoCapitalize="none"
          />

          {category === 'health' ? (
            <>
              <Text style={styles.groupLabel}>Jenis Kejadian Kesehatan</Text>
              <View style={styles.chipRow}>
                {HEALTH_KINDS.map((kind) => (
                  <Chip
                    key={kind}
                    label={healthKindLabel(kind)}
                    selected={healthKind === kind}
                    onPress={() => setHealthKind(kind)}
                  />
                ))}
              </View>

              <LabeledInput
                label={
                  healthKind === 'vaccination'
                    ? 'Nama / Jenis Vaksin'
                    : healthKind === 'medication'
                      ? 'Nama Obat'
                      : 'Uraian Kejadian / Tindakan'
                }
                required
                value={healthDetail}
                onChangeText={setHealthDetail}
                placeholder={
                  healthKind === 'observation'
                    ? 'Misalnya: kaki kiri depan pincang'
                    : healthKind === 'vaccination'
                      ? 'Misalnya: Vaksin PMK'
                      : healthKind === 'medication'
                        ? 'Misalnya: Obat cacing Albendazole'
                        : 'Misalnya: Pemotongan kuku'
                }
                multiline={healthKind === 'observation' || healthKind === 'care'}
              />

              {healthKind === 'vaccination' || healthKind === 'medication' ? (
                <View style={styles.pairRow}>
                  <View style={styles.pairCol}>
                    <LabeledInput
                      label="Jumlah (opsional)"
                      value={healthAmount}
                      onChangeText={setHealthAmount}
                      keyboardType="decimal-pad"
                      placeholder="Mis. 2"
                    />
                  </View>
                  <View style={styles.pairCol}>
                    <LabeledInput
                      label="Satuan (berpasangan)"
                      value={healthUnit}
                      onChangeText={setHealthUnit}
                      placeholder="Mis. mL, tablet"
                    />
                  </View>
                </View>
              ) : null}

              {healthKind === 'vaccination' ? (
                <LabeledInput
                  label="Nomor Bets (opsional)"
                  value={lotNumber}
                  onChangeText={setLotNumber}
                  placeholder="Misalnya: LOT-2026-A"
                />
              ) : null}

              {healthKind !== 'observation' ? (
                <>
                  <LabeledInput
                    label="Pelaksana / Pemeriksa (opsional)"
                    value={practitioner}
                    onChangeText={setPractitioner}
                    placeholder="Nama petugas atau peternak"
                  />
                  <LabeledInput
                    label={
                      healthKind === 'medication'
                        ? 'Alasan Pemberian (opsional)'
                        : 'Hasil Pemeriksaan (opsional)'
                    }
                    value={reasonOrResult}
                    onChangeText={setReasonOrResult}
                    placeholder="Kosongkan jika belum diketahui"
                  />
                </>
              ) : null}
            </>
          ) : null}

          {category === 'feed' ? (
            <>
              <LabeledInput
                label="Jenis Pakan"
                required
                value={feedName}
                onChangeText={setFeedName}
                placeholder="Misalnya: Konsentrat atau rumput gajah"
              />
              <LabeledInput
                label="Jumlah Diberikan (opsional)"
                value={feedAmount}
                onChangeText={setFeedAmount}
                keyboardType="decimal-pad"
                placeholder="Kosongkan bila palung bersama"
                helper="Jika jumlah diisi, pilih satuannya di bawah."
              />
              <Text style={styles.groupLabel}>Satuan Pakan</Text>
              <View style={styles.chipRow}>
                <Chip
                  label="Tidak diisi"
                  selected={feedUnit === null}
                  onPress={() => setFeedUnit(null)}
                />
                {FEED_UNITS.map((unit) => (
                  <Chip
                    key={unit}
                    label={unit}
                    selected={feedUnit === unit}
                    onPress={() => setFeedUnit(unit)}
                  />
                ))}
              </View>
            </>
          ) : null}

          {category === 'reproduction' ? (
            <>
              <Text style={styles.groupLabel}>Peristiwa Reproduksi</Text>
              <View style={styles.chipRow}>
                {REPRO_KINDS.map((kind) => (
                  <Chip
                    key={kind}
                    label={reproductionKindLabel(kind)}
                    selected={reproKind === kind}
                    onPress={() => setReproKind(kind)}
                  />
                ))}
              </View>

              {reproKind === 'mating' ? (
                <>
                  <Text style={styles.groupLabel}>Pejantan (opsional)</Text>
                  <View style={styles.chipRow}>
                    <Chip
                      label="Tidak diketahui"
                      selected={sireId === null}
                      onPress={() => setSireId(null)}
                    />
                    {sireOptions.map((s) => (
                      <Chip
                        key={s.sheep_id}
                        label={s.display_name}
                        selected={sireId === s.sheep_id}
                        onPress={() => setSireId(s.sheep_id)}
                      />
                    ))}
                  </View>
                  <LabeledInput
                    label="Metode Perkawinan (opsional)"
                    value={matingMethod}
                    onChangeText={setMatingMethod}
                    placeholder="Misalnya: Alami"
                  />
                </>
              ) : null}

              {reproKind === 'pregnancy_check' ? (
                <>
                  <Text style={styles.groupLabel}>Hasil Pemeriksaan Kebuntingan *</Text>
                  <View style={styles.chipRow}>
                    {PREGNANCY_RESULTS.map((res) => (
                      <Chip
                        key={res}
                        label={pregnancyResultLabel(res)}
                        selected={pregnancyResult === res}
                        onPress={() => setPregnancyResult(res)}
                      />
                    ))}
                  </View>
                </>
              ) : null}

              {reproKind === 'birth' ? (
                <View style={styles.pairRow}>
                  <View style={styles.pairCol}>
                    <LabeledInput
                      label="Total Lahir"
                      required
                      value={totalBorn}
                      onChangeText={setTotalBorn}
                      keyboardType="number-pad"
                      placeholder="Mis. 2"
                    />
                  </View>
                  <View style={styles.pairCol}>
                    <LabeledInput
                      label="Lahir Hidup (opsional)"
                      value={bornAlive}
                      onChangeText={setBornAlive}
                      keyboardType="number-pad"
                      placeholder="0 s.d. total"
                    />
                  </View>
                </View>
              ) : null}
            </>
          ) : null}

          <LabeledInput
            label="Catatan Tambahan (opsional)"
            value={notes}
            onChangeText={setNotes}
            placeholder="Keterangan singkat di kandang"
            multiline
          />
        </Card>

        {mode === 'create' ? (
          <Text style={styles.idHint}>
            ID entri (aman untuk kirim ulang AP-02): {entryIdRef.current}
          </Text>
        ) : null}

        <PrimaryButton
          title={
            mode === 'create'
              ? serverError
                ? 'Coba Simpan Lagi'
                : 'Simpan Catatan'
              : 'Simpan Perubahan'
          }
          onPress={handleSubmit}
          loading={submitting}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  content: {
    padding: theme.spacing.lg,
    paddingBottom: 40,
  },
  card: {
    marginBottom: theme.spacing.md,
  },
  groupLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.text,
    marginBottom: 8,
    marginTop: 4,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: theme.spacing.md,
  },
  pairRow: {
    flexDirection: 'row',
    gap: 12,
  },
  pairCol: {
    flex: 1,
  },
  idHint: {
    fontSize: 11,
    color: theme.colors.muted,
    marginBottom: theme.spacing.md,
    textAlign: 'center',
  },
});
