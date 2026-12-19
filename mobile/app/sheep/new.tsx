import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SheepForm } from '@/components/SheepForm';
import { ScreenHeader } from '@/components/Ui';
import { api, ApiError } from '@/lib/api';
import type { CreateSheepPayload, UpdateSheepPayload } from '@/lib/types';
import { theme } from '@/theme';

export default function NewSheepScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [serverError, setServerError] = useState<string | null>(null);

  const createMutation = useMutation({
    mutationFn: (payload: CreateSheepPayload) => api.createSheep(payload),
    onSuccess: async (created) => {
      await queryClient.invalidateQueries({ queryKey: ['sheep'] });
      router.replace(`/sheep/${created.sheep_id}`);
    },
    onError: (err) => {
      setServerError(
        err instanceof ApiError
          ? err.message
          : 'Gagal menyimpan profil domba. Isian Anda tetap dipertahankan.'
      );
    },
  });

  const handleSubmit = (payload: CreateSheepPayload | UpdateSheepPayload) => {
    setServerError(null);
    createMutation.mutate(payload as CreateSheepPayload);
  };

  return (
    <View style={styles.container}>
      <ScreenHeader title="Tambah Profil Domba" onBack={() => router.back()} />
      <SheepForm
        mode="create"
        submitting={createMutation.isPending}
        serverError={serverError}
        onSubmit={handleSubmit}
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
