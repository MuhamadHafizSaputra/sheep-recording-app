import { useQuery } from '@tanstack/react-query';
import React, { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Banner, Card, Chip, LabeledInput, PrimaryButton } from '@/components/Ui';
import { api } from '@/lib/api';
import { isValidDateOnly } from '@/lib/format';
import type {
  BirthPrecision,
  CreateSheepPayload,
  SheepDetailDto,
  SheepSex,
  SheepStatus,
  UpdateSheepPayload,
} from '@/lib/types';
import { theme } from '@/theme';

interface SheepFormProps {
  mode: 'create' | 'edit';
  initial?: SheepDetailDto;
  submitting: boolean;
  serverError: string | null;
  onSubmit: (payload: CreateSheepPayload | UpdateSheepPayload) => void;
}

const SEX_OPTIONS: Array<{ value: SheepSex | null; label: string }> = [
  { value: 'female', label: 'Betina' },
  { value: 'male', label: 'Jantan' },
  { value: null, label: 'Belum diisi' },
];

const PRECISION_OPTIONS: Array<{ value: BirthPrecision; label: string }> = [
  { value: 'unknown', label: 'Belum diketahui' },
  { value: 'estimated', label: 'Perkiraan' },
  { value: 'exact', label: 'Pasti' },
];

const STATUS_OPTIONS: Array<{ value: SheepStatus; label: string }> = [
  { value: 'active', label: 'Aktif' },
  { value: 'sold', label: 'Terjual' },
  { value: 'deceased', label: 'Mati' },
];

export function SheepForm({
  mode,
  initial,
  submitting,
  serverError,
  onSubmit,
}: SheepFormProps) {
  const [displayName, setDisplayName] = useState(initial?.display_name ?? '');
  const [identifyingMarks, setIdentifyingMarks] = useState(
    initial?.identifying_marks ?? ''
  );
  const [breed, setBreed] = useState(initial?.breed ?? '');
  const [sex, setSex] = useState<SheepSex | null>(initial?.sex ?? null);
  const [birthPrecision, setBirthPrecision] = useState<BirthPrecision>(
    initial?.birth_precision ?? 'unknown'
  );
  const [birthDate, setBirthDate] = useState(initial?.birth_date ?? '');
  const [status, setStatus] = useState<SheepStatus>(initial?.status ?? 'active');
  const [damId, setDamId] = useState<string | null>(initial?.dam_id ?? null);
  const [sireId, setSireId] = useState<string | null>(initial?.sire_id ?? null);
  const [validationError, setValidationError] = useState<string | null>(null);

  const candidatesQuery = useQuery({
    queryKey: ['sheep', { q: '', status: 'all' }],
    queryFn: () => api.listSheep({ status: 'all' }),
  });

  const parentOptions = (candidatesQuery.data?.items ?? []).filter(
    (item) => item.sheep_id !== initial?.sheep_id
  );
  const damOptions = parentOptions.filter((p) => p.sex !== 'male');
  const sireOptions = parentOptions.filter((p) => p.sex !== 'female');

  const handlePressSubmit = () => {
    setValidationError(null);
    const trimmedName = displayName.trim();
    if (!trimmedName) {
      setValidationError('Nama atau nomor domba wajib diisi.');
      return;
    }

    const trimmedDate = birthDate.trim();
    if (birthPrecision === 'unknown') {
      if (trimmedDate.length > 0) {
        setValidationError(
          'Pilih kepastian tanggal lahir "Perkiraan" atau "Pasti" jika mengisi tanggal lahir.'
        );
        return;
      }
    } else {
      if (!trimmedDate || !isValidDateOnly(trimmedDate)) {
        setValidationError('Tanggal lahir wajib berformat YYYY-MM-DD yang valid.');
        return;
      }
    }

    if (damId && sireId && damId === sireId) {
      setValidationError('Induk betina dan pejantan tidak boleh merujuk pada domba yang sama.');
      return;
    }

    const base = {
      display_name: trimmedName,
      identifying_marks: identifyingMarks.trim() || null,
      breed: breed.trim() || null,
      sex,
      birth_date: birthPrecision === 'unknown' ? null : trimmedDate,
      birth_precision: birthPrecision,
      dam_id: damId,
      sire_id: sireId,
    };

    if (mode === 'edit') {
      onSubmit({ ...base, status } satisfies UpdateSheepPayload);
    } else {
      onSubmit(base satisfies CreateSheepPayload);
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
        {mode === 'create' ? (
          <Banner
            tone="info"
            message="Tag RFID belum wajib saat membuat profil baru. Identitas tetap profil akan langsung dibuat dan tag dapat dipasang kapan saja."
            style={{ marginBottom: theme.spacing.md }}
          />
        ) : null}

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
            title="Gagal Menyimpan"
            message={serverError}
            style={{ marginBottom: theme.spacing.md }}
          />
        ) : null}

        <Card style={styles.card}>
          <LabeledInput
            label="Nama / Nomor Domba"
            required
            value={displayName}
            onChangeText={setDisplayName}
            placeholder="Misalnya: D1 atau Si Belang"
          />
          <LabeledInput
            label="Ciri Pengenal"
            value={identifyingMarks}
            onChangeText={setIdentifyingMarks}
            placeholder="Misalnya: Bercak hitam telinga kiri"
            multiline
          />
          <LabeledInput
            label="Rumpun"
            value={breed}
            onChangeText={setBreed}
            placeholder="Misalnya: Garut, Dorper, Persilangan"
          />

          <Text style={styles.groupLabel}>Jenis Kelamin</Text>
          <View style={styles.chipRow}>
            {SEX_OPTIONS.map((opt) => (
              <Chip
                key={String(opt.value)}
                label={opt.label}
                selected={sex === opt.value}
                onPress={() => setSex(opt.value)}
              />
            ))}
          </View>

          <Text style={styles.groupLabel}>Kepastian Tanggal Lahir</Text>
          <View style={styles.chipRow}>
            {PRECISION_OPTIONS.map((opt) => (
              <Chip
                key={opt.value}
                label={opt.label}
                selected={birthPrecision === opt.value}
                onPress={() => {
                  setBirthPrecision(opt.value);
                  if (opt.value === 'unknown') {
                    setBirthDate('');
                  }
                }}
              />
            ))}
          </View>

          {birthPrecision !== 'unknown' ? (
            <LabeledInput
              label="Tanggal Lahir (YYYY-MM-DD)"
              required
              value={birthDate}
              onChangeText={setBirthDate}
              placeholder="2026-01-15"
              autoCapitalize="none"
              helper="Dipasangkan dengan tingkat kepastian untuk penilaian umur (PR-09)."
            />
          ) : null}

          {mode === 'edit' ? (
            <>
              <Text style={styles.groupLabel}>Status Domba (PR-01)</Text>
              <View style={styles.chipRow}>
                {STATUS_OPTIONS.map((opt) => (
                  <Chip
                    key={opt.value}
                    label={opt.label}
                    selected={status === opt.value}
                    onPress={() => setStatus(opt.value)}
                  />
                ))}
              </View>
            </>
          ) : null}
        </Card>

        {parentOptions.length > 0 ? (
          <Card style={styles.card}>
            <Text style={styles.sectionTitle}>Silsilah Opsional</Text>
            <Text style={styles.groupLabel}>Induk Betina (dam_id)</Text>
            <View style={styles.chipRow}>
              <Chip
                label="Tidak diisi"
                selected={damId === null}
                onPress={() => setDamId(null)}
              />
              {damOptions.map((item) => (
                <Pressable key={`dam-${item.sheep_id}`}>
                  <Chip
                    label={item.display_name}
                    selected={damId === item.sheep_id}
                    onPress={() => setDamId(item.sheep_id)}
                  />
                </Pressable>
              ))}
            </View>

            <Text style={styles.groupLabel}>Pejantan (sire_id)</Text>
            <View style={styles.chipRow}>
              <Chip
                label="Tidak diisi"
                selected={sireId === null}
                onPress={() => setSireId(null)}
              />
              {sireOptions.map((item) => (
                <Chip
                  key={`sire-${item.sheep_id}`}
                  label={item.display_name}
                  selected={sireId === item.sheep_id}
                  onPress={() => setSireId(item.sheep_id)}
                />
              ))}
            </View>
          </Card>
        ) : null}

        <PrimaryButton
          title={mode === 'create' ? 'Simpan Profil Domba' : 'Simpan Perubahan'}
          onPress={handlePressSubmit}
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
    marginBottom: theme.spacing.lg,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: theme.colors.text,
    marginBottom: theme.spacing.xs,
  },
  groupLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.text,
    marginTop: theme.spacing.sm,
    marginBottom: 8,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: theme.spacing.sm,
  },
});
