/**
 * Layar Audit Sesi Penimbangan (MT-04) — hanya dapat dibuka peran tester / admin.
 */
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import {
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SearchIcon } from '@/components/Icons';
import {
  Badge,
  Banner,
  Card,
  Chip,
  EmptyState,
  ErrorState,
  LoadingState,
  ScreenHeader,
} from '@/components/Ui';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatFarmDateTime, formatWeightKg, outcomeLabel } from '@/lib/format';
import type { AuditPassSummaryDto, PassDecisionOutcome } from '@/lib/types';
import { theme } from '@/theme';

const OUTCOME_FILTERS: Array<{ value: PassDecisionOutcome | 'all'; label: string }> = [
  { value: 'all', label: 'Semua' },
  { value: 'official', label: 'Resmi' },
  { value: 'no_assignment', label: 'Tanpa Tag' },
  { value: 'untrusted_clock', label: 'Jam Ragu' },
  { value: 'ambiguous_assignment', label: 'Ambigu' },
];

export default function AuditPassesScreen() {
  const router = useRouter();
  const { me } = useAuth();
  const [search, setSearch] = useState('');
  const [outcome, setOutcome] = useState<PassDecisionOutcome | 'all'>('all');

  const canAudit = me?.role === 'tester' || me?.role === 'admin';
  const timeZone = me?.farm.time_zone ?? 'Asia/Jakarta';

  const auditQuery = useQuery({
    queryKey: ['audit-passes', { q: search.trim(), outcome }],
    queryFn: () => api.listAuditPasses({ q: search.trim() || undefined, outcome }),
    enabled: canAudit,
  });

  if (!canAudit) {
    return (
      <View style={styles.container}>
        <ScreenHeader title="Audit Sesi" onBack={() => router.back()} />
        <View style={{ padding: theme.spacing.lg }}>
          <Banner
            tone="alert"
            title="Akses Dibatasi"
            message="Halaman audit sesi penimbangan hanya tersedia untuk akun dengan peran Penguji atau Admin."
          />
        </View>
      </View>
    );
  }

  const renderItem = ({ item }: { item: AuditPassSummaryDto }) => {
    const tone =
      item.outcome === 'official'
        ? 'mint'
        : item.outcome === 'untrusted_clock'
          ? 'warning'
          : 'alert';

    return (
      <Card style={styles.passCard}>
        <View style={styles.passHeader}>
          <Text style={styles.weightText}>{formatWeightKg(item.local_weight_kg)}</Text>
          <Badge label={outcomeLabel(item.outcome)} tone={tone} />
        </View>
        <View style={styles.row}>
          <Text style={styles.label}>Pass ID</Text>
          <Text style={styles.monoValue} numberOfLines={1}>
            {item.pass_id}
          </Text>
        </View>
        <View style={styles.row}>
          <Text style={styles.label}>Tag asli</Text>
          <Text style={styles.value}>{item.original_tag}</Text>
        </View>
        <View style={styles.row}>
          <Text style={styles.label}>Skala</Text>
          <Text style={styles.value}>
            {item.device_code} ({item.sample_count} sampel)
          </Text>
        </View>
        <View style={styles.row}>
          <Text style={styles.label}>Waktu ukur (measured_at)</Text>
          <Text style={styles.value}>{formatFarmDateTime(item.measured_at, timeZone)}</Text>
        </View>
        <View style={styles.row}>
          <Text style={styles.label}>Waktu terima (received_at)</Text>
          <Text style={styles.value}>{formatFarmDateTime(item.received_at, timeZone)}</Text>
        </View>
        <View style={styles.row}>
          <Text style={styles.label}>assignment_active_at_decision</Text>
          <Text style={styles.value}>
            {item.assignment_active_at_decision === null
              ? '—'
              : item.assignment_active_at_decision
                ? 'true (aktif)'
                : 'false (tertunda)'}
          </Text>
        </View>
        {item.conflict_count > 0 ? (
          <View style={styles.conflictTag}>
            <Text style={styles.conflictTagText}>
              {item.conflict_count} konflik unggahan tercatat
            </Text>
          </View>
        ) : null}
      </Card>
    );
  };

  return (
    <View style={styles.container}>
      <ScreenHeader
        title="Audit Sesi Penimbangan"
        subtitle="Penelusuran MT-04 (Tester / Admin)"
        onBack={() => router.back()}
      />

      <View style={styles.filterArea}>
        <View style={styles.searchBar}>
          <SearchIcon size={17} color={theme.colors.muted} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Cari pass_id (UUID) atau tag asli"
            placeholderTextColor={theme.colors.placeholder}
            style={styles.searchInput}
            autoCapitalize="none"
            autoCorrect={false}
          />
        </View>
        <View style={styles.chipRow}>
          {OUTCOME_FILTERS.map((f) => (
            <Chip
              key={f.value}
              label={f.label}
              selected={outcome === f.value}
              onPress={() => setOutcome(f.value)}
            />
          ))}
        </View>
      </View>

      <FlatList
        data={auditQuery.data?.items ?? []}
        keyExtractor={(item) => item.pass_id}
        renderItem={renderItem}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl
            refreshing={auditQuery.isRefetching}
            onRefresh={() => auditQuery.refetch()}
            colors={[theme.colors.primary]}
          />
        }
        ListEmptyComponent={
          auditQuery.isLoading ? (
            <LoadingState message="Memuat sesi audit..." />
          ) : auditQuery.isError ? (
            <ErrorState
              message={
                auditQuery.error instanceof ApiError
                  ? auditQuery.error.message
                  : 'Gagal memuat data audit.'
              }
              onRetry={() => auditQuery.refetch()}
            />
          ) : (
            <EmptyState
              icon={<SearchIcon size={24} color={theme.colors.primary} />}
              title="Tidak ada sesi ditemukan"
              message="Belum ada sesi penimbangan yang cocok dengan filter saat ini."
            />
          )
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.colors.surface,
  },
  filterArea: {
    backgroundColor: theme.colors.white,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surface,
    paddingHorizontal: 12,
    height: 42,
    marginBottom: theme.spacing.sm,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: theme.colors.text,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  listContent: {
    padding: theme.spacing.lg,
    paddingBottom: 40,
    gap: 10,
  },
  passCard: {
    gap: 5,
  },
  passHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  weightText: {
    fontSize: 19,
    fontWeight: '800',
    color: theme.colors.primary,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 10,
  },
  label: {
    fontSize: 12,
    color: theme.colors.muted,
  },
  value: {
    fontSize: 12,
    fontWeight: '600',
    color: theme.colors.text,
    flexShrink: 1,
    textAlign: 'right',
  },
  monoValue: {
    fontSize: 11,
    fontWeight: '600',
    color: theme.colors.textSecondary,
    flex: 1,
    textAlign: 'right',
  },
  conflictTag: {
    marginTop: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: theme.radius.sm,
    backgroundColor: theme.colors.alertBg,
    borderWidth: 1,
    borderColor: theme.colors.alertBorder,
    alignSelf: 'flex-start',
  },
  conflictTagText: {
    fontSize: 11,
    fontWeight: '700',
    color: theme.colors.alert,
  },
});
