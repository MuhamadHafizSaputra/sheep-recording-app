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
import { SafeAreaView } from 'react-native-safe-area-context';
import { SheepIcon } from '@/components/Icons';
import { Banner, Card, Chip, LabeledInput, PrimaryButton } from '@/components/Ui';
import { ApiError, normalizeApiBaseUrl } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { DEV_TEST_ACCOUNTS } from '@/lib/types';
import { theme } from '@/theme';

export default function LoginScreen() {
  const {
    apiBaseUrl,
    authMode,
    sessionNotice,
    hasSupabaseConfig,
    setApiBaseUrl,
    setAuthMode,
    signInDev,
    signInSupabase,
    clearNotice,
  } = useAuth();

  const [urlDraft, setUrlDraft] = useState(apiBaseUrl);
  const [urlSavedMsg, setUrlSavedMsg] = useState<string | null>(null);
  const [email, setEmail] = useState<string>(DEV_TEST_ACCOUNTS[0].email);
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [activeQuickEmail, setActiveQuickEmail] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSaveUrl = async (override?: string) => {
    const candidate = override ?? urlDraft;
    const saved = await setApiBaseUrl(candidate);
    setUrlDraft(saved);
    setUrlSavedMsg(`Server aktif: ${saved}`);
    setErrorMsg(null);
  };

  const handleSubmit = async () => {
    setErrorMsg(null);
    clearNotice();
    if (!email.trim()) {
      setErrorMsg('Email wajib diisi.');
      return;
    }

    const normalized = normalizeApiBaseUrl(urlDraft);
    if (normalized !== apiBaseUrl) {
      await setApiBaseUrl(normalized);
      setUrlDraft(normalized);
    }

    setSubmitting(true);
    try {
      if (authMode === 'supabase') {
        if (!password) {
          setErrorMsg('Kata sandi wajib diisi untuk mode Supabase.');
          return;
        }
        await signInSupabase(email, password);
      } else {
        await signInDev(email, password || undefined);
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMsg(err.message);
      } else if (err instanceof Error) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg('Gagal masuk. Periksa koneksi server API dan kredensial.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickLogin = async (targetEmail: string) => {
    setErrorMsg(null);
    clearNotice();
    setEmail(targetEmail);
    setActiveQuickEmail(targetEmail);

    const normalized = normalizeApiBaseUrl(urlDraft);
    if (normalized !== apiBaseUrl) {
      await setApiBaseUrl(normalized);
      setUrlDraft(normalized);
    }

    setSubmitting(true);
    try {
      await signInDev(targetEmail);
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMsg(err.message);
      } else if (err instanceof Error) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg('Gagal masuk dengan akun pengujian.');
      }
    } finally {
      setSubmitting(false);
      setActiveQuickEmail(null);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.brandHeader}>
            <View style={styles.brandIconCircle}>
              <SheepIcon size={34} color={theme.colors.white} />
            </View>
            <Text style={styles.brandTitle}>Pencatatan Domba</Text>
            <Text style={styles.brandSubtitle}>
              Sistem penimbangan dan riwayat pemeliharaan terintegrasi timbangan IoT
            </Text>
          </View>

          {sessionNotice ? (
            <Banner
              tone="warning"
              title="Perhatian Sesi"
              message={sessionNotice}
              style={{ marginBottom: theme.spacing.md }}
            />
          ) : null}

          {errorMsg ? (
            <Banner
              tone="alert"
              title="Gagal Masuk"
              message={errorMsg}
              style={{ marginBottom: theme.spacing.md }}
            />
          ) : null}

          <Card style={styles.sectionCard}>
            <Text style={styles.cardHeading}>Server API</Text>
            <LabeledInput
              label="URL Dasar API (bisa diganti untuk LAN / AWS HTTPS)"
              value={urlDraft}
              onChangeText={(text) => {
                setUrlDraft(text);
                setUrlSavedMsg(null);
              }}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              placeholder="http://192.168.1.10:3000/api/v1"
              helper={
                urlSavedMsg ??
                'Browser laptop: http://localhost:3000/api/v1 • Emulator Android: http://10.0.2.2:3000/api/v1 • Ponsel fisik: IP LAN / HTTPS AWS.'
              }
            />
            <View style={styles.quickUrlRow}>
              <Chip
                label="Web (localhost)"
                selected={normalizeApiBaseUrl(urlDraft) === 'http://localhost:3000/api/v1'}
                onPress={() => handleSaveUrl('http://localhost:3000/api/v1')}
              />
              <Chip
                label="Emulator"
                selected={normalizeApiBaseUrl(urlDraft) === 'http://10.0.2.2:3000/api/v1'}
                onPress={() => handleSaveUrl('http://10.0.2.2:3000/api/v1')}
              />
              <Chip
                label="127.0.0.1"
                selected={normalizeApiBaseUrl(urlDraft) === 'http://127.0.0.1:3000/api/v1'}
                onPress={() => handleSaveUrl('http://127.0.0.1:3000/api/v1')}
              />
              <PrimaryButton
                title="Simpan URL"
                variant="secondary"
                onPress={() => handleSaveUrl()}
                style={styles.saveUrlBtn}
              />
            </View>
          </Card>

          <Card style={styles.sectionCard}>
            <Text style={styles.cardHeading}>Masuk Akun Peternak</Text>
            <View style={styles.modeRow}>
              <Chip
                label="Dev Lokal (local_jwt)"
                selected={authMode === 'local_jwt'}
                onPress={() => setAuthMode('local_jwt')}
              />
              <Chip
                label="Supabase Auth"
                selected={authMode === 'supabase'}
                onPress={() => setAuthMode('supabase')}
              />
            </View>

            {authMode === 'supabase' && !hasSupabaseConfig ? (
              <Banner
                tone="info"
                message="Konfigurasi EXPO_PUBLIC_SUPABASE_URL dan EXPO_PUBLIC_SUPABASE_ANON_KEY belum diisi pada .env aplikasi."
                style={{ marginBottom: theme.spacing.md }}
              />
            ) : null}

            <LabeledInput
              label="Email"
              required
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              placeholder="farmer1@test.local"
            />
            <LabeledInput
              label={authMode === 'supabase' ? 'Kata Sandi' : 'Kata Sandi (opsional untuk dev-login)'}
              required={authMode === 'supabase'}
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              autoCapitalize="none"
              placeholder={authMode === 'supabase' ? 'Masukkan kata sandi' : 'Kosongkan untuk dev-login'}
            />

            <PrimaryButton
              title="Masuk"
              onPress={handleSubmit}
              loading={submitting && !activeQuickEmail}
              disabled={submitting}
            />
          </Card>

          {authMode === 'local_jwt' ? (
            <Card style={styles.sectionCard}>
              <Text style={styles.cardHeading}>Akses Cepat Pengujian (local_jwt)</Text>
              <Text style={styles.quickSubtitle}>
                Pilih akun uji untuk berpindah peran atau memeriksa pemisahan data antarpeternakan (U-12, U-15).
              </Text>
              <View style={styles.quickList}>
                {DEV_TEST_ACCOUNTS.map((acc) => {
                  const isLoading = submitting && activeQuickEmail === acc.email;
                  return (
                    <Pressable
                      key={acc.email}
                      disabled={submitting}
                      onPress={() => handleQuickLogin(acc.email)}
                      style={({ pressed }) => [
                        styles.quickAccountBtn,
                        pressed && styles.pressed,
                        submitting && !isLoading && styles.disabledItem,
                      ]}
                    >
                      <View style={styles.quickAvatar}>
                        <Text style={styles.quickAvatarText}>{acc.label.slice(0, 1)}</Text>
                      </View>
                      <View style={styles.flex}>
                        <Text style={styles.quickLabel}>{acc.label}</Text>
                        <Text style={styles.quickMeta}>
                          {acc.email} • {acc.subtitle}
                        </Text>
                      </View>
                      <Text style={styles.quickAction}>{isLoading ? 'Memuat...' : 'Masuk'}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </Card>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: theme.colors.surface,
  },
  flex: {
    flex: 1,
  },
  scrollContent: {
    padding: theme.spacing.lg,
    paddingBottom: 40,
  },
  brandHeader: {
    alignItems: 'center',
    paddingVertical: theme.spacing.xl,
  },
  brandIconCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: theme.colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: theme.spacing.md,
  },
  brandTitle: {
    fontSize: 24,
    fontWeight: '800',
    color: theme.colors.primary,
  },
  brandSubtitle: {
    fontSize: 13,
    color: theme.colors.muted,
    textAlign: 'center',
    marginTop: 4,
    lineHeight: 19,
    maxWidth: 300,
  },
  sectionCard: {
    marginBottom: theme.spacing.lg,
  },
  cardHeading: {
    fontSize: 16,
    fontWeight: '700',
    color: theme.colors.text,
    marginBottom: theme.spacing.sm,
  },
  quickUrlRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  saveUrlBtn: {
    minHeight: 36,
    paddingHorizontal: 14,
    marginLeft: 'auto',
  },
  modeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: theme.spacing.md,
  },
  quickSubtitle: {
    fontSize: 12,
    color: theme.colors.muted,
    marginBottom: theme.spacing.md,
    lineHeight: 18,
  },
  quickList: {
    gap: 8,
  },
  quickAccountBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surface,
  },
  quickAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: theme.colors.mint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickAvatarText: {
    color: theme.colors.primary,
    fontWeight: '800',
    fontSize: 15,
  },
  quickLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: theme.colors.text,
  },
  quickMeta: {
    fontSize: 11,
    color: theme.colors.muted,
    marginTop: 1,
  },
  quickAction: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.primary,
  },
  pressed: {
    opacity: 0.78,
  },
  disabledItem: {
    opacity: 0.5,
  },
});
