import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import {
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ChevronRightIcon,
  PlusIcon,
  SearchIcon,
  SheepIcon,
  TagIcon,
} from '@/components/Icons';
import {
  Badge,
  Banner,
  Chip,
  EmptyState,
  ErrorState,
  LoadingState,
} from '@/components/Ui';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import {
  formatFarmShortDate,
  formatWeightKg,
  getInitials,
  statusLabel,
} from '@/lib/format';
import type { SheepStatus, SheepSummaryDto } from '@/lib/types';
import { theme } from '@/theme';

const STATUS_FILTERS: Array<{ value: SheepStatus | 'all'; label: string }> = [
  { value: 'active', label: 'Aktif' },
  { value: 'sold', label: 'Terjual' },
  { value: 'deceased', label: 'Mati' },
  { value: 'all', label: 'Semua' },
];

export default function SheepListScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { me, refreshMe } = useAuth();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<SheepStatus | 'all'>('active');

  const timeZone = me?.farm.time_zone ?? 'Asia/Jakarta';

  const sheepQuery = useQuery({
    queryKey: ['sheep', { q: search.trim(), status: statusFilter }],
    queryFn: () => api.listSheep({ q: search.trim() || undefined, status: statusFilter }),
    enabled: Boolean(me),
  });

  const meQuery = useQuery({
    queryKey: ['me-telemetry'],
    queryFn: async () => {
      const fresh = await refreshMe();
      return fresh;
    },
    enabled: Boolean(me),
    refetchInterval: 20_000,
  });

  const scales = meQuery.data?.scales ?? me?.scales ?? [];
  const totalQueuedPasses = useMemo(
    () =>
      scales.reduce((sum, s) => sum + (s.reported_queue_count ?? 0), 0),
    [scales]
  );

  const items = sheepQuery.data?.items ?? [];

  const handleRefresh = async () => {
    await Promise.all([sheepQuery.refetch(), meQuery.refetch()]);
  };

  const renderSheepCard = ({ item }: { item: SheepSummaryDto }) => {
    const statusTone =
      item.status === 'active'
        ? 'mint'
        : item.status === 'sold'
          ? 'info'
          : 'neutral';

    return (
      <Pressable
        onPress={() => router.push(`/sheep/${item.sheep_id}`)}
        style={({ pressed }) => [styles.sheepCard, pressed && styles.pressed]}
      >
        <View style={styles.sheepCardTop}>
          <View style={styles.sheepInfo}>
            <View style={styles.sheepTitleRow}>
              <Text style={styles.sheepName} numberOfLines={1}>
                {item.display_name}
              </Text>
              {statusFilter === 'all' || item.status !== 'active' ? (
                <Badge label={statusLabel(item.status)} tone={statusTone} />
              ) : null}
            </View>
            {item.identifying_marks ? (
              <Text style={styles.sheepMarks} numberOfLines={1}>
                {item.identifying_marks}
              </Text>
            ) : item.breed ? (
              <Text style={styles.sheepMarks} numberOfLines={1}>
                Rumpun {item.breed}
              </Text>
            ) : null}
          </View>
          <View style={styles.weightCol}>
            <Text style={styles.weightValue}>
              {item.latest_weight_kg !== null ? formatWeightKg(item.latest_weight_kg) : '—'}
            </Text>
            {item.latest_measured_at ? (
              <Text style={styles.weightDate}>
                {formatFarmShortDate(item.latest_measured_at, timeZone)}
              </Text>
            ) : null}
          </View>
          <ChevronRightIcon size={18} color={theme.colors.muted} />
        </View>

        <View style={styles.sheepCardFooter}>
          <View style={item.active_tag_code ? styles.tagPill : styles.noTagPill}>
            <TagIcon
              size={13}
              color={item.active_tag_code ? theme.colors.primary : theme.colors.muted}
            />
            <Text
              style={item.active_tag_code ? styles.tagPillText : styles.noTagPillText}
              numberOfLines={1}
            >
              {item.active_tag_code ? `Tag ${item.active_tag_code}` : 'Belum ada tag RFID'}
            </Text>
          </View>
        </View>
      </Pressable>
    );
  };

  const errorMessage =
    sheepQuery.error instanceof ApiError
      ? sheepQuery.error.message
      : sheepQuery.error instanceof Error
        ? sheepQuery.error.message
        : 'Tidak dapat memuat daftar domba. Periksa koneksi jaringan.';

  return (
    <View style={styles.container}>
      <View style={[styles.topArea, { paddingTop: Math.max(insets.top, 12) + 4 }]}>
        <View style={styles.greetingRow}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{getInitials(me?.display_name)}</Text>
          </View>
          <View style={styles.greetingTextWrap}>
            <Text style={styles.greetingSmall}>Selamat datang kembali,</Text>
            <Text style={styles.greetingName} numberOfLines={1}>
              {me?.display_name ?? 'Peternak'}
            </Text>
          </View>
        </View>

        {/* Kartu ringkasan peternakan (gaya Sheepin Home Page) */}
        <View style={styles.heroCard}>
          <View style={styles.heroTopRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.heroLabel}>PETERNAKAN</Text>
              <Text style={styles.heroFarmName} numberOfLines={1}>
                {me?.farm.name ?? 'Memuat...'}
              </Text>
            </View>
            <View style={styles.activePill}>
              <View style={styles.activeDot} />
              <Text style={styles.activePillText}>AKTIF</Text>
            </View>
          </View>
          <View style={styles.heroStatsRow}>
            <View style={styles.heroStat}>
              <Text style={styles.heroStatLabel}>DOMBA DITAMPILKAN</Text>
              <Text style={styles.heroStatValue}>{sheepQuery.isLoading ? '—' : items.length}</Text>
            </View>
            <View style={styles.heroStat}>
              <Text style={styles.heroStatLabel}>TIMBANGAN TERDAFTAR</Text>
              <Text style={styles.heroStatValue}>{scales.length}</Text>
            </View>
          </View>
        </View>

        {/* Indikator antrean timbangan belum diunggah (UP-01) */}
        {totalQueuedPasses > 0 ? (
          <Banner
            tone="warning"
            title="Unggahan timbangan tertunda"
            message={`${totalQueuedPasses} sesi di antrean timbangan belum selesai diunggah ke server.`}
            style={{ marginTop: theme.spacing.md }}
          />
        ) : null}

        {/* Pencarian & filter status */}
        <View style={styles.searchBar}>
          <SearchIcon size={18} color={theme.colors.muted} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Cari nama, ciri pengenal, atau tag aktif"
            placeholderTextColor={theme.colors.placeholder}
            style={styles.searchInput}
            returnKeyType="search"
            autoCapitalize="none"
            autoCorrect={false}
          />
          {search ? (
            <Pressable onPress={() => setSearch('')}>
              <Text style={styles.clearText}>Hapus</Text>
            </Pressable>
          ) : null}
        </View>

        <View style={styles.filterRow}>
          {STATUS_FILTERS.map((f) => (
            <Chip
              key={f.value}
              label={f.label}
              selected={statusFilter === f.value}
              onPress={() => setStatusFilter(f.value)}
            />
          ))}
        </View>
      </View>

      <FlatList
        data={items}
        keyExtractor={(item) => item.sheep_id}
        renderItem={renderSheepCard}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl
            refreshing={sheepQuery.isRefetching}
            onRefresh={handleRefresh}
            colors={[theme.colors.primary]}
          />
        }
        ListEmptyComponent={
          sheepQuery.isLoading ? (
            <LoadingState message="Memuat daftar domba..." />
          ) : sheepQuery.isError ? (
            <ErrorState
              title="Gagal memuat daftar domba"
              message={errorMessage}
              onRetry={() => sheepQuery.refetch()}
            />
          ) : search.trim() || statusFilter !== 'active' ? (
            <EmptyState
              icon={<SearchIcon size={26} color={theme.colors.primary} />}
              title="Tidak ada domba yang cocok"
              message="Ubah kata kunci pencarian atau filter status untuk melihat profil lain."
              actionLabel="Atur ulang filter"
              onAction={() => {
                setSearch('');
                setStatusFilter('active');
              }}
            />
          ) : (
            <EmptyState
              icon={<SheepIcon size={32} color={theme.colors.primary} />}
              title="Belum ada profil domba"
              message="Tambahkan profil domba pertama untuk mulai mencatat kegiatan pemeliharaan dan hasil timbang."
              actionLabel="Tambah domba"
              onAction={() => router.push('/sheep/new')}
            />
          )
        }
      />

      {/* FAB + Tambah Domba (gaya Live Stock Page) */}
      <Pressable
        onPress={() => router.push('/sheep/new')}
        accessibilityLabel="Tambah Domba"
        accessibilityRole="button"
        style={({ pressed }) => [styles.fab, pressed && styles.pressed]}
      >
        <PlusIcon size={26} color={theme.colors.white} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.colors.surface,
  },
  topArea: {
    backgroundColor: theme.colors.white,
    paddingHorizontal: theme.spacing.lg,
    paddingBottom: theme.spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  greetingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: theme.spacing.md,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: theme.colors.mint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    color: theme.colors.primary,
    fontSize: 17,
    fontWeight: '800',
  },
  greetingTextWrap: {
    flex: 1,
  },
  greetingSmall: {
    fontSize: 12,
    color: theme.colors.muted,
  },
  greetingName: {
    fontSize: 19,
    fontWeight: '800',
    color: theme.colors.text,
  },
  heroCard: {
    backgroundColor: theme.colors.primary,
    borderRadius: theme.radius.xl,
    padding: theme.spacing.lg,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  heroLabel: {
    color: '#CBE4D7',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.7,
  },
  heroFarmName: {
    color: theme.colors.white,
    fontSize: 21,
    fontWeight: '800',
    marginTop: 2,
  },
  activePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: theme.colors.mint,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: theme.radius.pill,
  },
  activeDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: theme.colors.primary,
  },
  activePillText: {
    color: theme.colors.primary,
    fontSize: 11,
    fontWeight: '800',
  },
  heroStatsRow: {
    flexDirection: 'row',
    marginTop: theme.spacing.lg,
    gap: 24,
  },
  heroStat: {},
  heroStatLabel: {
    color: '#CBE4D7',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  heroStatValue: {
    color: theme.colors.white,
    fontSize: 24,
    fontWeight: '800',
    marginTop: 2,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: theme.spacing.md,
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surface,
    paddingHorizontal: 12,
    height: 44,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: theme.colors.text,
  },
  clearText: {
    color: theme.colors.primary,
    fontSize: 12,
    fontWeight: '700',
  },
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: theme.spacing.sm,
  },
  listContent: {
    padding: theme.spacing.lg,
    paddingBottom: 96,
    gap: 10,
  },
  sheepCard: {
    backgroundColor: theme.colors.white,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: theme.spacing.lg,
  },
  sheepCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  sheepInfo: {
    flex: 1,
  },
  sheepTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sheepName: {
    fontSize: 17,
    fontWeight: '800',
    color: theme.colors.text,
    flexShrink: 1,
  },
  sheepMarks: {
    fontSize: 13,
    color: theme.colors.muted,
    marginTop: 2,
  },
  weightCol: {
    alignItems: 'flex-end',
  },
  weightValue: {
    fontSize: 17,
    fontWeight: '800',
    color: theme.colors.primary,
  },
  weightDate: {
    fontSize: 11,
    color: theme.colors.muted,
    marginTop: 1,
  },
  sheepCardFooter: {
    marginTop: theme.spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
  },
  tagPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: theme.colors.mint,
    borderRadius: theme.radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  tagPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.primary,
  },
  noTagPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#F0F3F1',
    borderRadius: theme.radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  noTagPillText: {
    fontSize: 12,
    fontWeight: '600',
    color: theme.colors.muted,
  },
  fab: {
    position: 'absolute',
    right: 20,
    bottom: 20,
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: theme.colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 5,
    shadowColor: theme.colors.black,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 5,
  },
  pressed: {
    opacity: 0.8,
  },
});
