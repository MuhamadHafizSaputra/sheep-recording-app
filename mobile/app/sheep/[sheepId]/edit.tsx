import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SheepForm } from '@/components/SheepForm';
import { ErrorState, LoadingState, ScreenHeader } from '@/components/Ui';
import { api, ApiError } from '@/lib/api';
import type { CreateSheepPayload, UpdateSheepPayload } from '@/lib/types';
import { theme } from '@/theme';

export default function EditSheepScreen() {
  const { sheepId } = useLocalSearchParams<{ sheepId: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [serverError, setServerError] = useState<string | null>(null);

  const detailQuery = useQuery({
    queryKey: ['sheep-detail', sheepId],
    queryFn: () => api.getSheep(sheepId!),
    enabled: Boolean(sheepId),
  });

  const updateMutation = useMutation({
    mutationFn: (payload: UpdateSheepPayload) => api.updateSheep(sheepId!, payload),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['sheep'] }),
        queryClient.invalidateQueries({ queryKey: ['sheep-detail', sheepId] }),
        queryClient.invalidateQueries({ queryKey: ['sheep-weights', sheepId] }),
      ]);
      router.back();
    },
    onError: (err) => {
      setServerError(
        err instanceof ApiError
          ? err.message
          : 'Gagal memperbarui profil domba. Isian Anda tetap dipertahankan.'
      );
    },
  });

  const handleSubmit = (payload: CreateSheepPayload | UpdateSheepPayload) => {
    setServerError(null);
    updateMutation.mutate(payload as UpdateSheepPayload);
  };

  return (
    <View style={styles.container}>
      <ScreenHeader
        title="Ubah Profil Domba"
        subtitle={detailQuery.data?.display_name}
        onBack={() => router.back()}
      />
      {detailQuery.isLoading ? (
        <LoadingState message="Memuat profil domba..." />
      ) : detailQuery.isError || !detailQuery.data ? (
        <View style={{ padding: theme.spacing.lg }}>
          <ErrorState
            message={
              detailQuery.error instanceof ApiError
                ? detailQuery.error.message
                : 'Profil domba tidak dapat dimuat.'
            }
            onRetry={() => detailQuery.refetch()}
          />
        </View>
      ) : (
        <SheepForm
          mode="edit"
          initial={detailQuery.data}
          submitting={updateMutation.isPending}
          serverError={serverError}
          onSubmit={handleSubmit}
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
