import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { MaintenanceRecordForm } from '@/components/MaintenanceRecordForm';
import { ErrorState, LoadingState, ScreenHeader } from '@/components/Ui';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { categoryLabel } from '@/lib/format';
import type { RecordCategory } from '@/lib/types';
import { theme } from '@/theme';

export default function EditMaintenanceRecordScreen() {
  const { sheepId, category, entryId } = useLocalSearchParams<{
    sheepId: string;
    category: RecordCategory;
    entryId: string;
  }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { me } = useAuth();
  const [serverError, setServerError] = useState<string | null>(null);

  const recordsQuery = useQuery({
    queryKey: ['sheep-records', sheepId, category],
    queryFn: () => api.listRecords(sheepId!, category ?? 'all'),
    enabled: Boolean(sheepId && category),
  });

  const existing = useMemo(
    () => recordsQuery.data?.items.find((item) => item.entry_id === entryId),
    [recordsQuery.data?.items, entryId]
  );

  const updateMutation = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      api.updateRecord(sheepId!, category!, entryId!, payload),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['sheep-records', sheepId] });
      router.back();
    },
    onError: (err) => {
      setServerError(
        err instanceof ApiError
          ? err.message
          : 'Gagal menyimpan perubahan catatan.'
      );
    },
  });

  return (
    <View style={styles.container}>
      <ScreenHeader
        title="Sunting Catatan"
        subtitle={category ? categoryLabel(category) : undefined}
        onBack={() => router.back()}
      />
      {recordsQuery.isLoading ? (
        <LoadingState message="Memuat catatan pemeliharaan..." />
      ) : recordsQuery.isError || !existing ? (
        <View style={{ padding: theme.spacing.lg }}>
          <ErrorState
            message={
              recordsQuery.error instanceof ApiError
                ? recordsQuery.error.message
                : 'Catatan tidak ditemukan atau sudah dihapus.'
            }
            onRetry={() => recordsQuery.refetch()}
          />
        </View>
      ) : (
        <MaintenanceRecordForm
          mode="edit"
          sheepId={sheepId!}
          timeZone={me?.farm.time_zone ?? 'Asia/Jakarta'}
          initial={existing}
          submitting={updateMutation.isPending}
          serverError={serverError}
          onUpdate={(_cat, payload) => {
            setServerError(null);
            updateMutation.mutate(payload);
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.colors.surface,
  },
});
