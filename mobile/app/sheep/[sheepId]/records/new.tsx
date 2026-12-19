import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { MaintenanceRecordForm } from '@/components/MaintenanceRecordForm';
import { ScreenHeader } from '@/components/Ui';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import type {
  CreateFeedRecordPayload,
  CreateHealthRecordPayload,
  CreateReproductionRecordPayload,
  RecordCategory,
} from '@/lib/types';
import { theme } from '@/theme';

export default function NewMaintenanceRecordScreen() {
  const { sheepId } = useLocalSearchParams<{ sheepId: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { me } = useAuth();
  const [serverError, setServerError] = useState<string | null>(null);

  const sheepQuery = useQuery({
    queryKey: ['sheep-detail', sheepId],
    queryFn: () => api.getSheep(sheepId!),
    enabled: Boolean(sheepId),
  });

  const createMutation = useMutation({
    mutationFn: async (vars: {
      category: RecordCategory;
      payload:
        | CreateHealthRecordPayload
        | CreateFeedRecordPayload
        | CreateReproductionRecordPayload;
    }) => {
      if (vars.category === 'health') {
        return api.createHealthRecord(sheepId!, vars.payload as CreateHealthRecordPayload);
      }
      if (vars.category === 'feed') {
        return api.createFeedRecord(sheepId!, vars.payload as CreateFeedRecordPayload);
      }
      return api.createReproductionRecord(
        sheepId!,
        vars.payload as CreateReproductionRecordPayload
      );
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['sheep-records', sheepId] });
      router.back();
    },
    onError: (err) => {
      setServerError(
        err instanceof ApiError
          ? err.message
          : 'Gagal menghubungi server. Periksa koneksi jaringan Anda.'
      );
    },
  });

  return (
    <View style={styles.container}>
      <ScreenHeader
        title="Tambah Catatan"
        subtitle={sheepQuery.data?.display_name ?? 'Catatan pemeliharaan'}
        onBack={() => router.back()}
      />
      <MaintenanceRecordForm
        mode="create"
        sheepId={sheepId!}
        timeZone={me?.farm.time_zone ?? 'Asia/Jakarta'}
        submitting={createMutation.isPending}
        serverError={serverError}
        onCreate={(category, payload) => {
          setServerError(null);
          createMutation.mutate({ category, payload });
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.colors.surface,
  },
});
