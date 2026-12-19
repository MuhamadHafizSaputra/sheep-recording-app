/**
 * Layar Kelola Tag RFID (Slide 12, TG-01..TG-06, MT-05).
 * Melakukan polling status scan-requests setiap 1 detik dan membedakan seluruh 6 keadaan MT-05.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  Badge,
  Banner,
  Card,
  Chip,
  ErrorState,
  LoadingState,
  PrimaryButton,
  ScreenHeader,
} from '@/components/Ui';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { showConfirm } from '@/lib/dialog';
import { formatFarmDateTime } from '@/lib/format';
import type { ScanRequestDto } from '@/lib/types';
import { theme } from '@/theme';

export default function ManageRfidScreen() {
  const { sheepId } = useLocalSearchParams<{ sheepId: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { me } = useAuth();
  const timeZone = me?.farm.time_zone ?? 'Asia/Jakarta';

  const [selectedScaleId, setSelectedScaleId] = useState<string | null>(
    me?.scales[0]?.scale_id ?? null
  );
  const [activeRequestId, setActiveRequestId] = useState<string | null>(null);
  const [expectedAssignmentSnapshot, setExpectedAssignmentSnapshot] = useState<string | null>(
    null
  );
  const [conflictMessage, setConflictMessage] = useState<string | null>(null);
  const [savedTagMessage, setSavedTagMessage] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const sheepQuery = useQuery({
    queryKey: ['sheep-detail', sheepId],
    queryFn: () => api.getSheep(sheepId!),
    enabled: Boolean(sheepId),
  });

  const tagsQuery = useQuery({
    queryKey: ['sheep-tags', sheepId],
    queryFn: () => api.getSheepTags(sheepId!),
    enabled: Boolean(sheepId),
  });

  const scales = me?.scales ?? [];
  useEffect(() => {
    if (!selectedScaleId && scales.length > 0) {
      setSelectedScaleId(scales[0].scale_id);
    }
  }, [scales, selectedScaleId]);

  const scanQuery = useQuery({
    queryKey: ['scan-request', activeRequestId],
    queryFn: () => api.getScanRequest(activeRequestId!),
    enabled: Boolean(activeRequestId),
    refetchInterval: (query) => {
      const state = query.state.data?.state;
      if (state === 'waiting' || state === 'ready') {
        return 1000;
      }
      return false;
    },
  });

  const scanReq: ScanRequestDto | undefined = scanQuery.data;

  // Hitung mundur batas waktu dua tahap (ready_expires_at / scan_expires_at)
  useEffect(() => {
    if (!scanReq || (scanReq.state !== 'waiting' && scanReq.state !== 'ready')) {
      return;
    }
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [scanReq?.state, scanReq?.request_id]);

  const remainingSeconds = useMemo(() => {
    if (!scanReq) return null;
    const deadlineIso =
      scanReq.state === 'waiting'
        ? scanReq.ready_expires_at
        : scanReq.state === 'ready'
          ? scanReq.scan_expires_at
          : null;
    if (!deadlineIso) return null;
    return Math.max(0, Math.ceil((Date.parse(deadlineIso) - nowMs) / 1000));
  }, [scanReq, nowMs]);

  const invalidateTagViews = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['sheep'] }),
      queryClient.invalidateQueries({ queryKey: ['sheep-detail', sheepId] }),
      queryClient.invalidateQueries({ queryKey: ['sheep-tags', sheepId] }),
    ]);
  };

  const startScanMutation = useMutation({
    mutationFn: async () => {
      const currentAssignmentId = tagsQuery.data?.active_assignment?.assignment_id ?? null;
      setExpectedAssignmentSnapshot(currentAssignmentId);
      setConflictMessage(null);
      setSavedTagMessage(null);
      if (!selectedScaleId) {
        throw new Error('Pilih timbangan terlebih dahulu.');
      }
      return api.createScanRequest({
        sheep_id: sheepId!,
        scale_id: selectedScaleId,
        expected_assignment_id: currentAssignmentId,
      });
    },
    onSuccess: (created) => {
      setActiveRequestId(created.request_id);
      queryClient.setQueryData(['scan-request', created.request_id], created);
    },
    onError: (err) => {
      setConflictMessage(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Gagal memulai permintaan pindai RFID.'
      );
    },
  });

  const cancelScanMutation = useMutation({
    mutationFn: (requestId: string) => api.cancelScanRequest(requestId),
    onSuccess: (updated) => {
      queryClient.setQueryData(['scan-request', updated.request_id], updated);
      setActiveRequestId(null);
    },
    onError: () => {
      setActiveRequestId(null);
    },
  });

  const commitScanMutation = useMutation({
    mutationFn: (requestId: string) =>
      api.commitScanRequest(requestId, expectedAssignmentSnapshot),
    onSuccess: async (res) => {
      setSavedTagMessage(`Tag ${res.assignment.tag_code} tersimpan pada profil.`);
      setConflictMessage(null);
      setActiveRequestId(null);
      await invalidateTagViews();
    },
    onError: async (err) => {
      if (err instanceof ApiError && err.status === 409) {
        setConflictMessage(
          err.message ||
            'Penugasan tag telah berubah atau tag sudah dipakai domba lain. Muat ulang profil dan coba lagi.'
        );
      } else {
        setConflictMessage(
          err instanceof ApiError ? err.message : 'Gagal menyimpan penugasan tag.'
        );
      }
      await invalidateTagViews();
    },
  });

  const removeTagMutation = useMutation({
    mutationFn: (assignmentId: string) => api.removeTag(sheepId!, assignmentId),
    onSuccess: async () => {
      setSavedTagMessage('Tag aktif telah dilepas. Riwayat penugasan tetap tersimpan.');
      setConflictMessage(null);
      await invalidateTagViews();
    },
    onError: async (err) => {
      setConflictMessage(
        err instanceof ApiError ? err.message : 'Gagal melepas tag RFID.'
      );
      await invalidateTagViews();
    },
  });

  const activeAssignment = tagsQuery.data?.active_assignment ?? null;
  const tagHistory = tagsQuery.data?.items ?? [];

  const handleConfirmRemove = () => {
    if (!activeAssignment) return;
    showConfirm({
      title: 'Lepas tag RFID?',
      message: `Tag ${activeAssignment.tag_code} akan ditutup dari profil ini dan kembali tersedia untuk domba lain (TG-06). Bobot resmi sebelumnya tetap utuh.`,
      confirmLabel: 'Lepas tag',
      destructive: true,
      onConfirm: () => removeTagMutation.mutate(activeAssignment.assignment_id),
    });
  };

  // Status UI eksplisit MT-05
  const renderScanStateCard = () => {
    if (savedTagMessage && !activeRequestId) {
      return (
        <Banner
          tone="success"
          title="Tersimpan"
          message={savedTagMessage}
          style={{ marginBottom: theme.spacing.md }}
        />
      );
    }

    if (conflictMessage && !activeRequestId) {
      return (
        <Banner
          tone="alert"
          title="Konflik / Gagal"
          message={conflictMessage}
          actionLabel="Muat ulang profil"
          onAction={() => {
            setConflictMessage(null);
            void invalidateTagViews();
          }}
          style={{ marginBottom: theme.spacing.md }}
        />
      );
    }

    if (!activeRequestId || !scanReq) {
      return null;
    }

    if (scanReq.state === 'waiting') {
      return (
        <Card style={styles.stateCard}>
          <Banner
            tone="info"
            title="Memeriksa koneksi timbangan"
            message={
              remainingSeconds !== null
                ? `Menunggu respons siap dari timbangan (${remainingSeconds} dtk)...`
                : 'Menunggu respons siap dari timbangan...'
            }
          />
          <PrimaryButton
            title="Batal"
            variant="dangerOutline"
            loading={cancelScanMutation.isPending}
            onPress={() => cancelScanMutation.mutate(scanReq.request_id)}
            style={{ marginTop: theme.spacing.md }}
          />
        </Card>
      );
    }

    if (scanReq.state === 'ready') {
      return (
        <Card style={styles.stateCard}>
          <Banner
            tone="success"
            title="Timbangan terhubung — tempelkan tag baru pada pembaca RFID"
            message={
              remainingSeconds !== null
                ? `Sisa waktu pemindaian: ${remainingSeconds} dtk. Pemindaian ini tidak membuat sesi penimbangan.`
                : 'Tempelkan tag RFID pada pembaca timbangan.'
            }
          />
          <PrimaryButton
            title="Batal"
            variant="dangerOutline"
            loading={cancelScanMutation.isPending}
            onPress={() => cancelScanMutation.mutate(scanReq.request_id)}
            style={{ marginTop: theme.spacing.md }}
          />
        </Card>
      );
    }

    if (scanReq.state === 'busy') {
      return (
        <Card style={styles.stateCard}>
          <Banner
            tone="warning"
            title="Timbangan sedang dipakai menimbang"
            message="Tunggu hingga penimbangan selesai, lalu coba pindai kembali."
          />
          <PrimaryButton
            title="Coba lagi"
            onPress={() => startScanMutation.mutate()}
            loading={startScanMutation.isPending}
            style={{ marginTop: theme.spacing.md }}
          />
        </Card>
      );
    }

    if (scanReq.state === 'expired') {
      return (
        <Card style={styles.stateCard}>
          <Banner
            tone="warning"
            title="Timbangan belum merespons"
            message="Batas waktu pemindaian berakhir tanpa mengubah profil domba. Pastikan timbangan terhubung lalu coba lagi."
          />
          <PrimaryButton
            title="Coba lagi"
            onPress={() => startScanMutation.mutate()}
            loading={startScanMutation.isPending}
            style={{ marginTop: theme.spacing.md }}
          />
        </Card>
      );
    }

    if (scanReq.state === 'scanned') {
      return (
        <Card style={styles.stateCard}>
          <Text style={styles.scannedLabel}>Tag terbaca</Text>
          <Text style={styles.scannedCode}>{scanReq.scanned_tag ?? '-'}</Text>
          <Text style={styles.scannedHelper}>
            Periksa kode tag di atas sebelum menyimpan ke profil {sheepQuery.data?.display_name ?? ''}.
          </Text>
          {conflictMessage ? (
            <Banner
              tone="alert"
              title="Konflik"
              message={conflictMessage}
              style={{ marginBottom: theme.spacing.md }}
            />
          ) : null}
          <View style={styles.actionPair}>
            <PrimaryButton
              title="Simpan"
              style={{ flex: 1 }}
              loading={commitScanMutation.isPending}
              onPress={() => commitScanMutation.mutate(scanReq.request_id)}
            />
            <PrimaryButton
              title="Batal"
              variant="dangerOutline"
              style={{ flex: 1 }}
              disabled={commitScanMutation.isPending}
              loading={cancelScanMutation.isPending}
              onPress={() => cancelScanMutation.mutate(scanReq.request_id)}
            />
          </View>
        </Card>
      );
    }

    if (scanReq.state === 'saved') {
      return (
        <Banner
          tone="success"
          title="Tersimpan"
          message={`Tag ${scanReq.scanned_tag ?? ''} berhasil disimpan pada profil.`}
          style={{ marginBottom: theme.spacing.md }}
        />
      );
    }

    return null;
  };

  return (
    <View style={styles.container}>
      <ScreenHeader
        title={sheepQuery.data?.display_name ?? 'Kelola Tag RFID'}
        subtitle="Kelola Tag RFID"
        onBack={() => router.back()}
      />

      {tagsQuery.isLoading || sheepQuery.isLoading ? (
        <LoadingState message="Memuat status tag RFID..." />
      ) : tagsQuery.isError ? (
        <View style={{ padding: theme.spacing.lg }}>
          <ErrorState
            message={
              tagsQuery.error instanceof ApiError
                ? tagsQuery.error.message
                : 'Gagal memuat riwayat tag.'
            }
            onRetry={() => tagsQuery.refetch()}
          />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
          refreshControl={
            <RefreshControl
              refreshing={tagsQuery.isRefetching}
              onRefresh={() => invalidateTagViews()}
              colors={[theme.colors.primary]}
            />
          }
        >
          {/* Kartu tag aktif saat ini (sesuai Slide 12) */}
          <Card style={styles.sectionCard}>
            <View style={styles.activeTagRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.fieldLabel}>Tag aktif saat ini</Text>
                <Text style={styles.activeTagCode}>
                  {activeAssignment ? activeAssignment.tag_code : 'Belum ada tag'}
                </Text>
                {activeAssignment ? (
                  <Text style={styles.metaText}>
                    Dipasang: {formatFarmDateTime(activeAssignment.starts_at, timeZone)}
                  </Text>
                ) : null}
              </View>
              {activeAssignment ? (
                <PrimaryButton
                  title="Lepas tag"
                  variant="dangerOutline"
                  loading={removeTagMutation.isPending}
                  onPress={handleConfirmRemove}
                  style={styles.removeBtn}
                />
              ) : null}
            </View>
          </Card>

          {/* Pilih timbangan & tombol pindai */}
          <Card style={styles.sectionCard}>
            <Text style={styles.sectionTitle}>Timbangan Pembaca RFID</Text>
            {scales.length === 0 ? (
              <Banner
                tone="warning"
                message="Belum ada timbangan terdaftar pada peternakan ini."
              />
            ) : (
              <>
                <View style={styles.scaleChips}>
                  {scales.map((scale) => (
                    <Chip
                      key={scale.scale_id}
                      label={`${scale.display_name} (${scale.device_code})`}
                      selected={selectedScaleId === scale.scale_id}
                      onPress={() => setSelectedScaleId(scale.scale_id)}
                    />
                  ))}
                </View>

                {!activeRequestId ||
                scanReq?.state === 'cancelled' ||
                scanReq?.state === 'saved' ? (
                  <PrimaryButton
                    title={activeAssignment ? 'Ganti tag RFID' : 'Pasang tag pertama'}
                    loading={startScanMutation.isPending}
                    disabled={!selectedScaleId}
                    onPress={() => startScanMutation.mutate()}
                  />
                ) : null}
              </>
            )}
          </Card>

          {/* Status pemindaian MT-05 */}
          {renderScanStateCard()}

          {/* Riwayat penugasan tag */}
          <Card style={styles.sectionCard}>
            <Text style={styles.sectionTitle}>Riwayat Penugasan Tag</Text>
            {tagHistory.length === 0 ? (
              <Text style={styles.metaText}>Belum ada riwayat penugasan tag RFID.</Text>
            ) : (
              <View style={styles.historyList}>
                {tagHistory.map((item) => {
                  const isActive = item.ends_at === null;
                  return (
                    <View key={item.assignment_id} style={styles.historyItem}>
                      <View style={styles.historyHeader}>
                        <Text style={styles.historyCode}>{item.tag_code}</Text>
                        <Badge
                          label={isActive ? 'Aktif' : 'Selesai'}
                          tone={isActive ? 'mint' : 'neutral'}
                        />
                      </View>
                      <Text style={styles.metaText}>
                        Mulai: {formatFarmDateTime(item.starts_at, timeZone)}
                        {item.assigned_by_name ? ` • ${item.assigned_by_name}` : ''}
                      </Text>
                      {item.ends_at ? (
                        <Text style={styles.metaText}>
                          Akhir: {formatFarmDateTime(item.ends_at, timeZone)}
                          {item.removed_by_name ? ` • ${item.removed_by_name}` : ''}
                        </Text>
                      ) : null}
                    </View>
                  );
                })}
              </View>
            )}
          </Card>
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.colors.surface,
  },
  content: {
    padding: theme.spacing.lg,
    paddingBottom: 40,
  },
  sectionCard: {
    marginBottom: theme.spacing.md,
  },
  stateCard: {
    marginBottom: theme.spacing.md,
    borderColor: theme.colors.mintStrong,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: theme.colors.text,
    marginBottom: theme.spacing.sm,
  },
  activeTagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  fieldLabel: {
    fontSize: 12,
    color: theme.colors.muted,
    fontWeight: '600',
  },
  activeTagCode: {
    fontSize: 20,
    fontWeight: '800',
    color: theme.colors.primary,
    marginTop: 2,
  },
  removeBtn: {
    minHeight: 40,
    paddingHorizontal: 14,
  },
  scaleChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: theme.spacing.md,
  },
  scannedLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.muted,
    textAlign: 'center',
  },
  scannedCode: {
    fontSize: 24,
    fontWeight: '800',
    color: theme.colors.primary,
    textAlign: 'center',
    marginVertical: 6,
  },
  scannedHelper: {
    fontSize: 13,
    color: theme.colors.textSecondary,
    textAlign: 'center',
    marginBottom: theme.spacing.md,
    lineHeight: 19,
  },
  actionPair: {
    flexDirection: 'row',
    gap: 10,
  },
  historyList: {
    gap: 10,
  },
  historyItem: {
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  historyHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  historyCode: {
    fontSize: 15,
    fontWeight: '800',
    color: theme.colors.text,
  },
  metaText: {
    fontSize: 12,
    color: theme.colors.muted,
    marginTop: 1,
  },
});
