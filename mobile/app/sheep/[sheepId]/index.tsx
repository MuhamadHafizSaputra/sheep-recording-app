import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronRightIcon, CloseIcon, PlusIcon, TagIcon } from '@/components/Icons';
import {
  Badge,
  Banner,
  Card,
  Chip,
  EmptyState,
  ErrorState,
  LoadingState,
  PrimaryButton,
  ScreenHeader,
} from '@/components/Ui';
import { WeightChart } from '@/components/WeightChart';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { showAlert, showConfirm } from '@/lib/dialog';
import {
  ageAssessmentReason,
  birthPrecisionLabel,
  categoryLabel,
  formatChangePct,
  formatDailyGainG,
  formatDecimalId,
  formatFarmDate,
  formatFarmDateTime,
  formatWeightKg,
  healthKindLabel,
  pregnancyResultLabel,
  reproductionKindLabel,
  sexLabel,
  statusLabel,
} from '@/lib/format';
import type {
  HealthRecordKind,
  MaintenanceRecordDto,
  RecordCategory,
  ReproductionKind,
} from '@/lib/types';
import { theme } from '@/theme';

const RECORD_FILTERS: Array<{ value: RecordCategory | 'all'; label: string }> = [
  { value: 'all', label: 'Semua' },
  { value: 'health', label: 'Kesehatan' },
  { value: 'feed', label: 'Pakan' },
  { value: 'reproduction', label: 'Reproduksi' },
];

function summarizeRecord(rec: MaintenanceRecordDto): string {
  if (rec.category === 'health') {
    const kindText = rec.kind ? healthKindLabel(rec.kind as HealthRecordKind) : 'Kesehatan';
    const detailText = rec.detail || rec.title;
    return `${kindText}: ${detailText}`;
  }
  if (rec.category === 'feed') {
    const name = rec.feed_name || rec.title;
    if (rec.amount !== null && rec.unit) {
      return `${name}, ${formatDecimalId(rec.amount, rec.amount % 1 === 0 ? 0 : 1)} ${rec.unit} diberikan`;
    }
    return `${name} (jumlah per ekor tidak dicatat)`;
  }
  const kind = rec.kind as ReproductionKind | null;
  if (kind === 'birth') {
    const total = rec.total_born ?? 0;
    const alivePart =
      rec.born_alive !== null && rec.born_alive !== undefined
        ? ` (${rec.born_alive} lahir hidup)`
        : '';
    return `Lahir ${total} anak${alivePart}`;
  }
  if (kind === 'pregnancy_check' && rec.pregnancy_result) {
    return `Cek kebuntingan: ${pregnancyResultLabel(rec.pregnancy_result)}`;
  }
  if (kind === 'mating') {
    return rec.mating_method ? `Perkawinan (${rec.mating_method})` : 'Perkawinan';
  }
  return rec.title;
}

export default function SheepProfileScreen() {
  const { sheepId } = useLocalSearchParams<{ sheepId: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const { me } = useAuth();

  const [weightMode, setWeightMode] = useState<'list' | 'chart'>('list');
  const [recordFilter, setRecordFilter] = useState<RecordCategory | 'all'>('all');
  const [selectedRecord, setSelectedRecord] = useState<MaintenanceRecordDto | null>(null);
  const [showAgeModal, setShowAgeModal] = useState(false);

  const timeZone = me?.farm.time_zone ?? 'Asia/Jakarta';

  const detailQuery = useQuery({
    queryKey: ['sheep-detail', sheepId],
    queryFn: () => api.getSheep(sheepId!),
    enabled: Boolean(sheepId),
  });

  const weightsQuery = useQuery({
    queryKey: ['sheep-weights', sheepId],
    queryFn: () => api.getSheepWeights(sheepId!),
    enabled: Boolean(sheepId),
  });

  const recordsQuery = useQuery({
    queryKey: ['sheep-records', sheepId, recordFilter],
    queryFn: () => api.listRecords(sheepId!, recordFilter),
    enabled: Boolean(sheepId),
  });

  const deleteMutation = useMutation({
    mutationFn: (rec: MaintenanceRecordDto) =>
      api.deleteRecord(sheepId!, rec.category, rec.entry_id),
    onSuccess: async () => {
      setSelectedRecord(null);
      await queryClient.invalidateQueries({ queryKey: ['sheep-records', sheepId] });
    },
    onError: (err) => {
      showAlert(
        'Gagal menghapus catatan',
        err instanceof ApiError ? err.message : 'Terjadi gangguan jaringan.'
      );
    },
  });

  const sheep = detailQuery.data;
  const weightsData = weightsQuery.data;
  const weightsDesc = useMemo(
    () =>
      [...(weightsData?.weights ?? [])].sort(
        (a, b) => Date.parse(b.measured_at) - Date.parse(a.measured_at)
      ),
    [weightsData?.weights]
  );

  const trend = weightsData?.trend ?? sheep?.trend;
  const ageAssessment = weightsData?.age_assessment ?? sheep?.age_assessment;
  const queuedPasses = useMemo(
    () =>
      (weightsData?.scale_sync_status ?? me?.scales ?? []).reduce(
        (sum, s) => sum + (s.reported_queue_count ?? 0),
        0
      ),
    [weightsData?.scale_sync_status, me?.scales]
  );

  const handleRefresh = async () => {
    await Promise.all([
      detailQuery.refetch(),
      weightsQuery.refetch(),
      recordsQuery.refetch(),
    ]);
  };

  const confirmDeleteRecord = (rec: MaintenanceRecordDto) => {
    showConfirm({
      title: 'Hapus catatan pemeliharaan?',
      message:
        'Catatan akan disembunyikan dari riwayat aktif (hapus lunak) dengan jejak audit tetap tersimpan.',
      confirmLabel: 'Hapus',
      destructive: true,
      onConfirm: () => deleteMutation.mutate(rec),
    });
  };

  if (detailQuery.isLoading) {
    return (
      <View style={styles.container}>
        <ScreenHeader title="Profil Domba" onBack={() => router.back()} />
        <LoadingState message="Memuat profil domba..." />
      </View>
    );
  }

  if (detailQuery.isError || !sheep) {
    return (
      <View style={styles.container}>
        <ScreenHeader title="Profil Domba" onBack={() => router.back()} />
        <View style={{ padding: theme.spacing.lg }}>
          <ErrorState
            message={
              detailQuery.error instanceof ApiError
                ? detailQuery.error.message
                : 'Profil domba tidak dapat dibuka.'
            }
            onRetry={() => detailQuery.refetch()}
          />
        </View>
      </View>
    );
  }

  const activeTag = sheep.active_assignment?.tag_code ?? null;

  return (
    <View style={styles.container}>
      <ScreenHeader
        title={sheep.display_name}
        subtitle={`Profil domba • ${sheep.breed || 'Rumpun belum diisi'} • ${sexLabel(sheep.sex)}`}
        onBack={() => router.back()}
        right={
          <Pressable
            onPress={() => router.push(`/sheep/${sheep.sheep_id}/edit`)}
            style={({ pressed }) => [styles.headerEditBtn, pressed && styles.pressed]}
          >
            <Text style={styles.headerEditText}>Ubah</Text>
          </Pressable>
        }
      />

      <ScrollView
        contentContainerStyle={[styles.scrollContent, { paddingBottom: 110 + insets.bottom }]}
        refreshControl={
          <RefreshControl
            refreshing={
              detailQuery.isRefetching || weightsQuery.isRefetching || recordsQuery.isRefetching
            }
            onRefresh={handleRefresh}
            colors={[theme.colors.primary]}
          />
        }
      >
        {/* Ringkasan identitas tetap profil */}
        <Card style={styles.sectionCard}>
          <View style={styles.badgeRow}>
            <Badge
              label={`Status: ${statusLabel(sheep.status)}`}
              tone={
                sheep.status === 'active'
                  ? 'mint'
                  : sheep.status === 'sold'
                    ? 'info'
                    : 'neutral'
              }
            />
            <Badge
              label={activeTag ? `Tag aktif: ${activeTag}` : 'Belum ada tag RFID'}
              tone={activeTag ? 'primary' : 'neutral'}
            />
          </View>
          {sheep.identifying_marks ? (
            <Text style={styles.marksText}>{sheep.identifying_marks}</Text>
          ) : null}
          <View style={styles.metaGrid}>
            <Text style={styles.metaText}>
              Lahir:{' '}
              {sheep.birth_date
                ? `${formatFarmDate(sheep.birth_date, timeZone)} (${birthPrecisionLabel(sheep.birth_precision)})`
                : 'Belum diketahui'}
            </Text>
            {sheep.dam || sheep.sire ? (
              <Text style={styles.metaText}>
                Induk: {sheep.dam?.display_name ?? '-'} • Pejantan: {sheep.sire?.display_name ?? '-'}
              </Text>
            ) : null}
          </View>
        </Card>

        {/* Banner antrean timbangan belum diunggah (UP-01) */}
        {queuedPasses > 0 ? (
          <Banner
            tone="warning"
            title="Unggahan timbangan tertunda"
            message={`${queuedPasses} sesi pada timbangan belum selesai diunggah. Bobot terbaru dapat muncul setelah sinkronisasi.`}
            style={{ marginBottom: theme.spacing.md }}
          />
        ) : null}

        {/* Penanda bobot menurut umur (PR-09, opsional / Fase 2) */}
        {ageAssessment?.enabled && ageAssessment.assessment === 'below_reference' ? (
          <Pressable onPress={() => setShowAgeModal(true)} style={{ marginBottom: theme.spacing.md }}>
            <Banner
              tone="warning"
              title="Bobot di bawah acuan umur"
              message="Ketuk untuk melihat umur saat ditimbang, batas bawah kg, dan sumber acuan (PR-09)."
            />
          </Pressable>
        ) : null}

        {/* === RIWAYAT BOBOT (Slide 12, PR-06, PR-07, PR-08) === */}
        <Card style={styles.sectionCard}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionTitle}>Riwayat bobot</Text>
            <View style={styles.toggleWrap}>
              <Pressable
                onPress={() => setWeightMode('list')}
                style={[styles.toggleBtn, weightMode === 'list' && styles.toggleBtnActive]}
              >
                <Text style={[styles.toggleText, weightMode === 'list' && styles.toggleTextActive]}>
                  Daftar
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setWeightMode('chart')}
                style={[styles.toggleBtn, weightMode === 'chart' && styles.toggleBtnActive]}
              >
                <Text
                  style={[styles.toggleText, weightMode === 'chart' && styles.toggleTextActive]}
                >
                  Grafik
                </Text>
              </Pressable>
            </View>
          </View>

          {weightsQuery.isLoading ? (
            <LoadingState message="Memuat riwayat bobot..." />
          ) : weightsQuery.isError ? (
            <ErrorState
              message={
                weightsQuery.error instanceof ApiError
                  ? weightsQuery.error.message
                  : 'Gagal memuat riwayat bobot.'
              }
              onRetry={() => weightsQuery.refetch()}
            />
          ) : (
            <>
              {/* Kartu tren perubahan bobot & PBBH (PR-08) */}
              {trend && weightsDesc.length > 0 ? (
                <View style={styles.trendBox}>
                  {trend.status === 'ok' ? (
                    <>
                      <View style={styles.trendMetricsRow}>
                        <View style={styles.trendMetric}>
                          <Text style={styles.trendLabel}>Perubahan</Text>
                          <Text
                            style={[
                              styles.trendValue,
                              (trend.change_pct ?? 0) < 0 && { color: theme.colors.alert },
                            ]}
                          >
                            {formatChangePct(trend.change_pct)}
                          </Text>
                        </View>
                        <View style={styles.trendDivider} />
                        <View style={styles.trendMetric}>
                          <Text style={styles.trendLabel}>PBBH</Text>
                          <Text
                            style={[
                              styles.trendValue,
                              (trend.daily_gain_g ?? 0) < 0 && { color: theme.colors.alert },
                            ]}
                          >
                            {formatDailyGainG(trend.daily_gain_g)}
                          </Text>
                        </View>
                      </View>
                      <Text style={styles.trendDates}>
                        {formatFarmDate(trend.previous_at, timeZone)} ({formatWeightKg(trend.previous_kg)})
                        {'  →  '}
                        {formatFarmDate(trend.latest_at, timeZone)} ({formatWeightKg(trend.latest_kg)})
                      </Text>
                    </>
                  ) : trend.status === 'same_day' ? (
                    <>
                      <View style={styles.trendMetricsRow}>
                        <View style={styles.trendMetric}>
                          <Text style={styles.trendLabel}>Perubahan</Text>
                          <Text
                            style={[
                              styles.trendValue,
                              (trend.change_pct ?? 0) < 0 && { color: theme.colors.alert },
                            ]}
                          >
                            {formatChangePct(trend.change_pct)}
                          </Text>
                        </View>
                        <View style={styles.trendDivider} />
                        <View style={styles.trendMetric}>
                          <Text style={styles.trendLabel}>PBBH</Text>
                          <Text style={styles.trendValueMuted}>—</Text>
                        </View>
                      </View>
                      <Text style={styles.trendNote}>
                        PBBH memerlukan dua tanggal ukur berbeda (d = 0).
                      </Text>
                      <Text style={styles.trendDates}>
                        {formatFarmDateTime(trend.previous_at, timeZone)} ({formatWeightKg(trend.previous_kg)})
                        {'  →  '}
                        {formatFarmDateTime(trend.latest_at, timeZone)} ({formatWeightKg(trend.latest_kg)})
                      </Text>
                    </>
                  ) : trend.status === 'invalid_baseline' ? (
                    <Text style={styles.trendNote}>
                      Persentase perubahan tidak dapat dihitung karena bobot pembanding tidak lebih dari 0 kg.
                    </Text>
                  ) : (
                    <Text style={styles.trendNote}>Data pembanding belum cukup</Text>
                  )}
                </View>
              ) : null}

              {/* Status penilaian PR-09 bila diaktifkan tapi belum dapat dinilai */}
              {ageAssessment?.enabled &&
              ageAssessment.assessment !== 'below_reference' &&
              ageAssessment.assessment !== 'at_or_above_reference' &&
              weightsDesc.length > 0 ? (
                <Pressable onPress={() => setShowAgeModal(true)} style={styles.ageHintRow}>
                  <Text style={styles.ageHintText}>
                    Penanda umur: Belum dapat dinilai • Ketuk untuk alasan
                  </Text>
                </Pressable>
              ) : null}

              {weightMode === 'chart' ? (
                <WeightChart weights={weightsData?.weights ?? []} timeZone={timeZone} />
              ) : weightsDesc.length === 0 ? (
                <View style={styles.inlineEmpty}>
                  <Text style={styles.inlineEmptyTitle}>Belum ada bobot resmi</Text>
                  <Text style={styles.inlineEmptySubtitle}>
                    Hasil timbang resmi dari timbangan IoT akan muncul otomatis di sini.
                  </Text>
                </View>
              ) : (
                <View style={styles.weightList}>
                  {weightsDesc.map((item) => (
                    <View key={item.pass_id} style={styles.weightRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.weightRowDate}>
                          {formatFarmDateTime(item.measured_at, timeZone)}
                        </Text>
                        {!item.assignment_active_at_decision ? (
                          <Text style={styles.delayedBadge}>
                            Direkonsiliasi dari unggahan tertunda
                          </Text>
                        ) : null}
                      </View>
                      <Text style={styles.weightRowValue}>{formatWeightKg(item.weight_kg)}</Text>
                    </View>
                  ))}
                </View>
              )}
            </>
          )}
        </Card>

        {/* === RIWAYAT PEMELIHARAAN (Slide 12, PR-05) === */}
        <Card style={styles.sectionCard}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionTitle}>Riwayat pemeliharaan</Text>
            <Pressable
              onPress={() => router.push(`/sheep/${sheep.sheep_id}/records/new`)}
              style={({ pressed }) => [styles.addRecordBtn, pressed && styles.pressed]}
            >
              <PlusIcon size={15} color={theme.colors.white} />
              <Text style={styles.addRecordText}>Tambah catatan</Text>
            </Pressable>
          </View>

          <View style={styles.filterRow}>
            {RECORD_FILTERS.map((f) => (
              <Chip
                key={f.value}
                label={f.label}
                selected={recordFilter === f.value}
                onPress={() => setRecordFilter(f.value)}
              />
            ))}
          </View>

          {recordsQuery.isLoading ? (
            <LoadingState message="Memuat riwayat pemeliharaan..." />
          ) : recordsQuery.isError ? (
            <ErrorState
              message={
                recordsQuery.error instanceof ApiError
                  ? recordsQuery.error.message
                  : 'Gagal memuat riwayat pemeliharaan.'
              }
              onRetry={() => recordsQuery.refetch()}
            />
          ) : (recordsQuery.data?.items.length ?? 0) === 0 ? (
            <EmptyState
              icon={<TagIcon size={24} color={theme.colors.primary} />}
              title="Belum ada catatan pemeliharaan"
              message="Catat kegiatan kesehatan, pemberian pakan, atau reproduksi untuk profil ini."
              actionLabel="Tambah catatan"
              onAction={() => router.push(`/sheep/${sheep.sheep_id}/records/new`)}
            />
          ) : (
            <View style={styles.recordList}>
              {recordsQuery.data?.items.map((rec) => (
                <Pressable
                  key={`${rec.category}-${rec.entry_id}`}
                  onPress={() => setSelectedRecord(rec)}
                  style={({ pressed }) => [styles.recordRow, pressed && styles.pressed]}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={styles.recordMeta}>
                      {formatFarmDate(rec.event_date, timeZone)} • {categoryLabel(rec.category)}
                    </Text>
                    <Text style={styles.recordSummary} numberOfLines={2}>
                      {summarizeRecord(rec)}
                    </Text>
                  </View>
                  <ChevronRightIcon size={18} color={theme.colors.muted} />
                </Pressable>
              ))}
            </View>
          )}
        </Card>
      </ScrollView>

      {/* Bilah bawah tetap sesuai Slide 12 */}
      <View style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, 12) }]}>
        <View style={styles.bottomTagWrap}>
          <Text style={styles.bottomTagLabel}>Tag aktif</Text>
          <Text style={styles.bottomTagCode} numberOfLines={1}>
            {activeTag ?? 'Belum ada tag'}
          </Text>
        </View>
        <PrimaryButton
          title="Kelola Tag RFID"
          onPress={() => router.push(`/sheep/${sheep.sheep_id}/rfid`)}
          style={styles.manageRfidBtn}
        />
      </View>

      {/* Modal Detail Catatan Pemeliharaan */}
      <Modal
        visible={Boolean(selectedRecord)}
        transparent
        animationType="slide"
        onRequestClose={() => setSelectedRecord(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            {selectedRecord ? (
              <>
                <View style={styles.modalHeader}>
                  <View style={{ flex: 1 }}>
                    <Badge label={categoryLabel(selectedRecord.category)} tone="mint" />
                    <Text style={styles.modalTitle}>
                      {formatFarmDate(selectedRecord.event_date, timeZone)}
                    </Text>
                  </View>
                  <Pressable onPress={() => setSelectedRecord(null)} style={styles.closeBtn}>
                    <CloseIcon size={20} color={theme.colors.text} />
                  </Pressable>
                </View>

                <Text style={styles.modalHighlight}>{summarizeRecord(selectedRecord)}</Text>

                <View style={styles.modalDetails}>
                  {selectedRecord.lot_number ? (
                    <DetailRow label="Nomor bets" value={selectedRecord.lot_number} />
                  ) : null}
                  {selectedRecord.practitioner ? (
                    <DetailRow label="Pelaksana" value={selectedRecord.practitioner} />
                  ) : null}
                  {selectedRecord.reason_or_result ? (
                    <DetailRow label="Alasan / Hasil" value={selectedRecord.reason_or_result} />
                  ) : null}
                  {selectedRecord.notes ? (
                    <DetailRow label="Catatan" value={selectedRecord.notes} />
                  ) : null}
                  <DetailRow label="Dicatat oleh" value={selectedRecord.recorded_by_name} />
                  <DetailRow
                    label="Waktu pencatatan"
                    value={formatFarmDateTime(selectedRecord.recorded_at, timeZone)}
                  />
                  {selectedRecord.updated_at ? (
                    <DetailRow
                      label="Disunting terakhir"
                      value={formatFarmDateTime(selectedRecord.updated_at, timeZone)}
                    />
                  ) : null}
                </View>

                <View style={styles.modalActions}>
                  <PrimaryButton
                    title="Sunting"
                    variant="secondary"
                    style={{ flex: 1 }}
                    onPress={() => {
                      const rec = selectedRecord;
                      setSelectedRecord(null);
                      router.push(
                        `/sheep/${sheep.sheep_id}/records/${rec.category}/${rec.entry_id}`
                      );
                    }}
                  />
                  <PrimaryButton
                    title="Hapus"
                    variant="dangerOutline"
                    loading={deleteMutation.isPending}
                    style={{ flex: 1 }}
                    onPress={() => confirmDeleteRecord(selectedRecord)}
                  />
                </View>
              </>
            ) : null}
          </View>
        </View>
      </Modal>

      {/* Modal Rincian PR-09 */}
      <Modal
        visible={showAgeModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowAgeModal(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Penilaian Bobot Menurut Umur</Text>
              <Pressable onPress={() => setShowAgeModal(false)} style={styles.closeBtn}>
                <CloseIcon size={20} color={theme.colors.text} />
              </Pressable>
            </View>
            {ageAssessment ? (
              <View style={styles.modalDetails}>
                <Text style={styles.modalHighlight}>
                  {ageAssessmentReason(ageAssessment.assessment)}
                </Text>
                {ageAssessment.age_days !== undefined && ageAssessment.age_days !== null ? (
                  <DetailRow label="Umur saat ditimbang" value={`${ageAssessment.age_days} hari`} />
                ) : null}
                {ageAssessment.lower_kg !== undefined && ageAssessment.lower_kg !== null ? (
                  <DetailRow label="Batas bawah acuan" value={formatWeightKg(ageAssessment.lower_kg)} />
                ) : null}
                {ageAssessment.source ? (
                  <DetailRow label="Sumber acuan" value={ageAssessment.source} />
                ) : null}
                {ageAssessment.version ? (
                  <DetailRow label="Versi acuan" value={ageAssessment.version} />
                ) : null}
                <Text style={styles.pr09Footnote}>
                  Label ini menyampaikan posisi bobot terhadap acuan (PR-09). Tinjau riwayat pemeliharaan atau timbang ulang bila hasil tampak tidak biasa.
                </Text>
              </View>
            ) : null}
            <PrimaryButton title="Tutup" onPress={() => setShowAgeModal(false)} />
          </View>
        </View>
      </Modal>
    </View>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.detailRow}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={styles.detailValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.colors.surface,
  },
  scrollContent: {
    padding: theme.spacing.lg,
  },
  headerEditBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: theme.radius.pill,
    backgroundColor: 'rgba(255,255,255,0.18)',
  },
  headerEditText: {
    color: theme.colors.white,
    fontSize: 13,
    fontWeight: '700',
  },
  sectionCard: {
    marginBottom: theme.spacing.md,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  marksText: {
    marginTop: theme.spacing.sm,
    fontSize: 14,
    color: theme.colors.text,
    fontWeight: '600',
  },
  metaGrid: {
    marginTop: 6,
    gap: 2,
  },
  metaText: {
    fontSize: 12,
    color: theme.colors.muted,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: theme.spacing.md,
  },
  sectionTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: theme.colors.text,
  },
  toggleWrap: {
    flexDirection: 'row',
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.pill,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 2,
  },
  toggleBtn: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: theme.radius.pill,
  },
  toggleBtnActive: {
    backgroundColor: theme.colors.primary,
  },
  toggleText: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.muted,
  },
  toggleTextActive: {
    color: theme.colors.white,
  },
  trendBox: {
    backgroundColor: theme.colors.mint,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.mintStrong,
    padding: theme.spacing.md,
    marginBottom: theme.spacing.md,
  },
  trendMetricsRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  trendMetric: {
    flex: 1,
    alignItems: 'center',
  },
  trendDivider: {
    width: 1,
    height: 34,
    backgroundColor: theme.colors.mintStrong,
  },
  trendLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: theme.colors.muted,
  },
  trendValue: {
    fontSize: 20,
    fontWeight: '800',
    color: theme.colors.primary,
    marginTop: 2,
  },
  trendValueMuted: {
    fontSize: 20,
    fontWeight: '800',
    color: theme.colors.muted,
    marginTop: 2,
  },
  trendDates: {
    marginTop: 8,
    fontSize: 12,
    color: theme.colors.textSecondary,
    textAlign: 'center',
  },
  trendNote: {
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.primary,
    textAlign: 'center',
    marginTop: 4,
  },
  ageHintRow: {
    marginBottom: theme.spacing.sm,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: theme.radius.sm,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  ageHintText: {
    fontSize: 12,
    color: theme.colors.muted,
    fontWeight: '600',
  },
  inlineEmpty: {
    paddingVertical: 24,
    alignItems: 'center',
  },
  inlineEmptyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: theme.colors.text,
  },
  inlineEmptySubtitle: {
    fontSize: 13,
    color: theme.colors.muted,
    textAlign: 'center',
    marginTop: 4,
  },
  weightList: {
    gap: 8,
  },
  weightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  weightRowDate: {
    fontSize: 14,
    color: theme.colors.text,
    fontWeight: '600',
  },
  delayedBadge: {
    fontSize: 11,
    color: theme.colors.warning,
    marginTop: 2,
    fontWeight: '600',
  },
  weightRowValue: {
    fontSize: 17,
    fontWeight: '800',
    color: theme.colors.primary,
  },
  addRecordBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: theme.colors.primary,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: theme.radius.pill,
  },
  addRecordText: {
    color: theme.colors.white,
    fontSize: 12,
    fontWeight: '700',
  },
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: theme.spacing.md,
  },
  recordList: {
    gap: 8,
  },
  recordRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 12,
  },
  recordMeta: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.primary,
    marginBottom: 2,
  },
  recordSummary: {
    fontSize: 14,
    color: theme.colors.text,
    lineHeight: 20,
  },
  bottomBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    backgroundColor: theme.colors.white,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
    paddingHorizontal: theme.spacing.lg,
    paddingTop: 12,
    elevation: 6,
  },
  bottomTagWrap: {
    flex: 1,
  },
  bottomTagLabel: {
    fontSize: 11,
    color: theme.colors.muted,
    fontWeight: '600',
  },
  bottomTagCode: {
    fontSize: 15,
    color: theme.colors.text,
    fontWeight: '800',
  },
  manageRfidBtn: {
    minHeight: 44,
    paddingHorizontal: 18,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(16, 35, 27, 0.5)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: theme.colors.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: theme.spacing.xl,
    paddingBottom: 28,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: theme.spacing.md,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: theme.colors.text,
    marginTop: 6,
  },
  closeBtn: {
    padding: 6,
  },
  modalHighlight: {
    fontSize: 15,
    fontWeight: '600',
    color: theme.colors.text,
    lineHeight: 22,
    marginBottom: theme.spacing.md,
  },
  modalDetails: {
    gap: 8,
    marginBottom: theme.spacing.lg,
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
  },
  detailLabel: {
    fontSize: 13,
    color: theme.colors.muted,
  },
  detailValue: {
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.text,
    flexShrink: 1,
    textAlign: 'right',
  },
  modalActions: {
    flexDirection: 'row',
    gap: 10,
  },
  pr09Footnote: {
    fontSize: 12,
    color: theme.colors.muted,
    marginTop: 8,
    lineHeight: 18,
  },
  pressed: {
    opacity: 0.78,
  },
});
