import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import React from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { ChevronRightIcon, ScaleIcon } from '@/components/Icons';
import { Badge, Card, PrimaryButton, ScreenHeader } from '@/components/Ui';
import { useAuth } from '@/lib/auth';
import { showConfirm } from '@/lib/dialog';
import { formatFarmDateTime, getInitials, roleLabel } from '@/lib/format';
import { theme } from '@/theme';

export default function AccountScreen() {
  const router = useRouter();
  const { me, email, authMode, apiBaseUrl, refreshMe, signOut } = useAuth();

  const telemetryQuery = useQuery({
    queryKey: ['me-telemetry-account'],
    queryFn: () => refreshMe(),
    enabled: Boolean(me),
  });

  const profile = telemetryQuery.data ?? me;
  const scales = profile?.scales ?? [];
  const timeZone = profile?.farm.time_zone ?? 'Asia/Jakarta';
  const canAudit = profile?.role === 'tester' || profile?.role === 'admin';

  const handleSignOut = () => {
    showConfirm({
      title: 'Keluar dari akun?',
      message:
        'Seluruh cache data lokal akan dibersihkan agar akun berikutnya tidak melihat data akun ini.',
      confirmLabel: 'Keluar',
      destructive: true,
      onConfirm: () => {
        void signOut();
      },
    });
  };

  return (
    <View style={styles.container}>
      <ScreenHeader title="Akun & Timbangan" subtitle={profile?.farm.name} />
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={telemetryQuery.isRefetching}
            onRefresh={() => telemetryQuery.refetch()}
            colors={[theme.colors.primary]}
          />
        }
      >
        <Card style={styles.section}>
          <View style={styles.profileRow}>
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>{getInitials(profile?.display_name)}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.name}>{profile?.display_name ?? '-'}</Text>
              <Text style={styles.meta}>{email ?? '-'}</Text>
              <View style={styles.badgeRow}>
                {profile ? <Badge label={roleLabel(profile.role)} tone="mint" /> : null}
                <Badge
                  label={authMode === 'supabase' ? 'Supabase Auth' : 'Dev Lokal'}
                  tone="neutral"
                />
              </View>
            </View>
          </View>
          <View style={styles.divider} />
          <View style={styles.infoGrid}>
            <Text style={styles.infoLabel}>Peternakan</Text>
            <Text style={styles.infoValue}>{profile?.farm.name ?? '-'}</Text>
          </View>
          <View style={styles.infoGrid}>
            <Text style={styles.infoLabel}>Zona Waktu</Text>
            <Text style={styles.infoValue}>{timeZone}</Text>
          </View>
        </Card>

        <Text style={styles.sectionTitle}>Status Timbangan</Text>
        {scales.length === 0 ? (
          <Card style={styles.section}>
            <Text style={styles.mutedText}>
              Belum ada timbangan terdaftar untuk peternakan ini.
            </Text>
          </Card>
        ) : (
          scales.map((scale) => {
            const queueCount = scale.reported_queue_count ?? 0;
            const lastSeenMs = scale.last_seen_at ? Date.parse(scale.last_seen_at) : 0;
            const isRecent = lastSeenMs > 0 && Date.now() - lastSeenMs < 15_000;

            return (
              <Card key={scale.scale_id} style={styles.section}>
                <View style={styles.scaleHeader}>
                  <View style={styles.scaleIconWrap}>
                    <ScaleIcon size={20} color={theme.colors.primary} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.scaleName}>{scale.display_name}</Text>
                    <Text style={styles.meta}>Kode: {scale.device_code}</Text>
                  </View>
                  <Badge
                    label={isRecent ? 'Terhubung' : 'Belum terhubung'}
                    tone={isRecent ? 'mint' : 'neutral'}
                  />
                </View>
                <View style={styles.divider} />
                <View style={styles.infoGrid}>
                  <Text style={styles.infoLabel}>Terakhir aktif</Text>
                  <Text style={styles.infoValue}>
                    {formatFarmDateTime(scale.last_seen_at, timeZone)}
                  </Text>
                </View>
                <View style={styles.infoGrid}>
                  <Text style={styles.infoLabel}>Antrean dilaporkan</Text>
                  <Text
                    style={[
                      styles.infoValue,
                      queueCount > 0 && { color: theme.colors.warning, fontWeight: '800' },
                    ]}
                  >
                    {scale.reported_queue_count === null
                      ? 'Belum dilaporkan'
                      : `${queueCount} sesi`}
                  </Text>
                </View>
                {scale.queue_reported_at ? (
                  <View style={styles.infoGrid}>
                    <Text style={styles.infoLabel}>Laporan antrean</Text>
                    <Text style={styles.infoValue}>
                      {formatFarmDateTime(scale.queue_reported_at, timeZone)}
                    </Text>
                  </View>
                ) : null}
                <View style={styles.infoGrid}>
                  <Text style={styles.infoLabel}>Firmware</Text>
                  <Text style={styles.infoValue}>{scale.firmware_version ?? '-'}</Text>
                </View>
              </Card>
            );
          })
        )}

        {canAudit ? (
          <>
            <Text style={styles.sectionTitle}>Alat Penguji (MT-04)</Text>
            <Pressable
              onPress={() => router.push('/audit')}
              style={({ pressed }) => [styles.auditLink, pressed && styles.pressed]}
            >
              <View style={{ flex: 1 }}>
                <Text style={styles.auditTitle}>Audit Sesi Penimbangan</Text>
                <Text style={styles.meta}>
                  Telusuri hasil keputusan, assignment_active_at_decision, waktu ukur, dan waktu terima.
                </Text>
              </View>
              <ChevronRightIcon size={20} color={theme.colors.primary} />
            </Pressable>
          </>
        ) : null}

        <Card style={styles.section}>
          <Text style={styles.infoLabel}>Server API Aktif</Text>
          <Text style={[styles.infoValue, { marginTop: 4 }]}>{apiBaseUrl}</Text>
        </Card>

        <PrimaryButton
          title="Keluar"
          variant="dangerOutline"
          onPress={handleSignOut}
          style={{ marginTop: theme.spacing.sm }}
        />
      </ScrollView>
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
  section: {
    marginBottom: theme.spacing.md,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: theme.colors.text,
    marginTop: theme.spacing.sm,
    marginBottom: theme.spacing.sm,
  },
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  avatar: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: theme.colors.mint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: 20,
    fontWeight: '800',
    color: theme.colors.primary,
  },
  name: {
    fontSize: 18,
    fontWeight: '800',
    color: theme.colors.text,
  },
  meta: {
    fontSize: 13,
    color: theme.colors.muted,
    marginTop: 2,
  },
  badgeRow: {
    flexDirection: 'row',
    gap: 6,
    marginTop: 6,
  },
  divider: {
    height: 1,
    backgroundColor: theme.colors.border,
    marginVertical: theme.spacing.md,
  },
  infoGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 4,
    gap: 12,
  },
  infoLabel: {
    fontSize: 13,
    color: theme.colors.muted,
  },
  infoValue: {
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.text,
    flexShrink: 1,
    textAlign: 'right',
  },
  mutedText: {
    fontSize: 13,
    color: theme.colors.muted,
  },
  scaleHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  scaleIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: theme.colors.mint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scaleName: {
    fontSize: 15,
    fontWeight: '700',
    color: theme.colors.text,
  },
  auditLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: theme.colors.white,
    borderWidth: 1,
    borderColor: theme.colors.mintStrong,
    borderRadius: theme.radius.lg,
    padding: theme.spacing.lg,
    marginBottom: theme.spacing.md,
  },
  auditTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: theme.colors.primary,
  },
  pressed: {
    opacity: 0.78,
  },
});
