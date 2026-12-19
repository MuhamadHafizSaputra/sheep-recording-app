import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
  View,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { theme } from '../theme';
import { AlertIcon, ArrowLeftIcon, CheckCircleIcon } from './Icons';

export function ScreenHeader({
  title,
  subtitle,
  onBack,
  right,
}: {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  right?: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.header, { paddingTop: Math.max(insets.top, 12) + 4 }]}>
      <View style={styles.headerRow}>
        {onBack ? (
          <Pressable
            onPress={onBack}
            style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
            accessibilityLabel="Kembali"
            accessibilityRole="button"
          >
            <ArrowLeftIcon size={22} color={theme.colors.white} />
          </Pressable>
        ) : (
          <View style={styles.headerSpacer} />
        )}
        <View style={styles.headerTextWrap}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {title}
          </Text>
          {subtitle ? (
            <Text style={styles.headerSubtitle} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
        <View style={styles.headerRight}>{right ?? <View style={styles.headerSpacer} />}</View>
      </View>
    </View>
  );
}

export function Card({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function PrimaryButton({
  title,
  onPress,
  loading,
  disabled,
  variant = 'primary',
  style,
}: {
  title: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  variant?: 'primary' | 'secondary' | 'dangerOutline' | 'ghost';
  style?: ViewStyle;
}) {
  const isDisabled = disabled || loading;
  const containerStyle =
    variant === 'primary'
      ? styles.btnPrimary
      : variant === 'secondary'
        ? styles.btnSecondary
        : variant === 'dangerOutline'
          ? styles.btnDangerOutline
          : styles.btnGhost;
  const textStyle =
    variant === 'primary'
      ? styles.btnTextLight
      : variant === 'dangerOutline'
        ? styles.btnTextDanger
        : styles.btnTextPrimary;

  return (
    <Pressable
      onPress={onPress}
      disabled={isDisabled}
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.btnBase,
        containerStyle,
        isDisabled && styles.btnDisabled,
        pressed && !isDisabled && styles.pressed,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator
          size="small"
          color={variant === 'primary' ? theme.colors.white : theme.colors.primary}
        />
      ) : (
        <Text style={textStyle}>{title}</Text>
      )}
    </Pressable>
  );
}

export function Chip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      style={({ pressed }) => [
        styles.chip,
        selected ? styles.chipSelected : styles.chipDefault,
        pressed && styles.pressed,
      ]}
    >
      <Text style={[styles.chipText, selected ? styles.chipTextSelected : styles.chipTextDefault]}>
        {label}
      </Text>
    </Pressable>
  );
}

export function Badge({
  label,
  tone = 'mint',
}: {
  label: string;
  tone?: 'mint' | 'primary' | 'warning' | 'alert' | 'neutral' | 'info';
}) {
  const palette =
    tone === 'primary'
      ? { bg: theme.colors.primary, text: theme.colors.white, border: theme.colors.primary }
      : tone === 'warning'
        ? { bg: theme.colors.warningBg, text: theme.colors.warning, border: theme.colors.warningBorder }
        : tone === 'alert'
          ? { bg: theme.colors.alertBg, text: theme.colors.alert, border: theme.colors.alertBorder }
          : tone === 'info'
            ? { bg: theme.colors.infoBg, text: theme.colors.info, border: theme.colors.infoBorder }
            : tone === 'neutral'
              ? { bg: '#EDF1EF', text: theme.colors.textSecondary, border: theme.colors.border }
              : { bg: theme.colors.mint, text: theme.colors.primary, border: theme.colors.mintStrong };

  return (
    <View style={[styles.badge, { backgroundColor: palette.bg, borderColor: palette.border }]}>
      <Text style={[styles.badgeText, { color: palette.text }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

export function Banner({
  tone,
  title,
  message,
  actionLabel,
  onAction,
  style,
}: {
  tone: 'warning' | 'alert' | 'info' | 'success';
  title?: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  style?: ViewStyle;
}) {
  const palette =
    tone === 'alert'
      ? { bg: theme.colors.alertBg, border: theme.colors.alertBorder, fg: theme.colors.alert }
      : tone === 'info'
        ? { bg: theme.colors.infoBg, border: theme.colors.infoBorder, fg: theme.colors.info }
        : tone === 'success'
          ? { bg: theme.colors.mint, border: theme.colors.mintStrong, fg: theme.colors.primary }
          : { bg: theme.colors.warningBg, border: theme.colors.warningBorder, fg: theme.colors.warning };

  return (
    <View style={[styles.banner, { backgroundColor: palette.bg, borderColor: palette.border }, style]}>
      <View style={styles.bannerIcon}>
        {tone === 'success' ? (
          <CheckCircleIcon size={18} color={palette.fg} />
        ) : (
          <AlertIcon size={18} color={palette.fg} />
        )}
      </View>
      <View style={styles.bannerContent}>
        {title ? <Text style={[styles.bannerTitle, { color: palette.fg }]}>{title}</Text> : null}
        <Text style={[styles.bannerMessage, { color: palette.fg }]}>{message}</Text>
        {actionLabel && onAction ? (
          <Pressable onPress={onAction} style={styles.bannerActionWrap}>
            <Text style={[styles.bannerActionText, { color: palette.fg }]}>{actionLabel}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

export function LabeledInput({
  label,
  required,
  helper,
  error,
  style,
  ...props
}: TextInputProps & {
  label: string;
  required?: boolean;
  helper?: string;
  error?: string;
}) {
  return (
    <View style={styles.fieldWrap}>
      <Text style={styles.fieldLabel}>
        {label}
        {required ? <Text style={styles.requiredStar}> *</Text> : null}
      </Text>
      <TextInput
        placeholderTextColor={theme.colors.placeholder}
        style={[
          styles.input,
          props.multiline && styles.inputMultiline,
          error ? styles.inputError : null,
          style,
        ]}
        {...props}
      />
      {error ? (
        <Text style={styles.fieldError}>{error}</Text>
      ) : helper ? (
        <Text style={styles.fieldHelper}>{helper}</Text>
      ) : null}
    </View>
  );
}

export function LoadingState({ message = 'Memuat data...' }: { message?: string }) {
  return (
    <View style={styles.stateBox}>
      <ActivityIndicator size="large" color={theme.colors.primary} />
      <Text style={styles.stateText}>{message}</Text>
    </View>
  );
}

export function EmptyState({
  icon,
  title,
  message,
  actionLabel,
  onAction,
}: {
  icon: React.ReactNode;
  title: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <View style={styles.stateBox}>
      <View style={styles.emptyIconCircle}>{icon}</View>
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.stateText}>{message}</Text>
      {actionLabel && onAction ? (
        <PrimaryButton title={actionLabel} onPress={onAction} style={styles.emptyBtn} />
      ) : null}
    </View>
  );
}

export function ErrorState({
  title = 'Gagal memuat data',
  message,
  onRetry,
}: {
  title?: string;
  message: string;
  onRetry: () => void;
}) {
  return (
    <Banner
      tone="alert"
      title={title}
      message={message}
      actionLabel="Coba lagi"
      onAction={onRetry}
      style={{ marginVertical: theme.spacing.md }}
    />
  );
}

const styles = StyleSheet.create({
  header: {
    backgroundColor: theme.colors.primary,
    paddingHorizontal: theme.spacing.lg,
    paddingBottom: theme.spacing.md,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 40,
  },
  backButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerSpacer: {
    width: 38,
  },
  headerTextWrap: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: theme.spacing.sm,
  },
  headerTitle: {
    color: theme.colors.white,
    fontSize: 18,
    fontWeight: '700',
  },
  headerSubtitle: {
    color: '#CBE4D7',
    fontSize: 12,
    marginTop: 1,
  },
  headerRight: {
    minWidth: 38,
    alignItems: 'flex-end',
  },
  card: {
    backgroundColor: theme.colors.card,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: theme.spacing.lg,
  },
  btnBase: {
    minHeight: 48,
    borderRadius: theme.radius.md,
    paddingHorizontal: theme.spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
  },
  btnPrimary: {
    backgroundColor: theme.colors.primary,
  },
  btnSecondary: {
    backgroundColor: theme.colors.mint,
    borderWidth: 1,
    borderColor: theme.colors.mintStrong,
  },
  btnDangerOutline: {
    backgroundColor: theme.colors.white,
    borderWidth: 1.5,
    borderColor: theme.colors.alert,
  },
  btnGhost: {
    backgroundColor: 'transparent',
  },
  btnDisabled: {
    opacity: 0.5,
  },
  btnTextLight: {
    color: theme.colors.white,
    fontSize: 15,
    fontWeight: '700',
  },
  btnTextPrimary: {
    color: theme.colors.primary,
    fontSize: 15,
    fontWeight: '700',
  },
  btnTextDanger: {
    color: theme.colors.alert,
    fontSize: 14,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.78,
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: theme.radius.pill,
    borderWidth: 1,
  },
  chipSelected: {
    backgroundColor: theme.colors.primary,
    borderColor: theme.colors.primary,
  },
  chipDefault: {
    backgroundColor: theme.colors.white,
    borderColor: theme.colors.border,
  },
  chipText: {
    fontSize: 13,
    fontWeight: '600',
  },
  chipTextSelected: {
    color: theme.colors.white,
  },
  chipTextDefault: {
    color: theme.colors.textSecondary,
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: theme.radius.pill,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  badgeText: {
    fontSize: 12,
    fontWeight: '600',
  },
  banner: {
    flexDirection: 'row',
    borderWidth: 1,
    borderRadius: theme.radius.md,
    padding: theme.spacing.md,
    gap: theme.spacing.sm,
  },
  bannerIcon: {
    paddingTop: 2,
  },
  bannerContent: {
    flex: 1,
  },
  bannerTitle: {
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 2,
  },
  bannerMessage: {
    fontSize: 13,
    lineHeight: 19,
  },
  bannerActionWrap: {
    marginTop: 8,
    alignSelf: 'flex-start',
  },
  bannerActionText: {
    fontSize: 13,
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
  fieldWrap: {
    marginBottom: theme.spacing.md,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.text,
    marginBottom: 6,
  },
  requiredStar: {
    color: theme.colors.alert,
  },
  input: {
    backgroundColor: theme.colors.white,
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
    borderRadius: theme.radius.md,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 15,
    color: theme.colors.text,
  },
  inputMultiline: {
    minHeight: 84,
    textAlignVertical: 'top',
  },
  inputError: {
    borderColor: theme.colors.alert,
  },
  fieldError: {
    color: theme.colors.alert,
    fontSize: 12,
    marginTop: 4,
    fontWeight: '500',
  },
  fieldHelper: {
    color: theme.colors.muted,
    fontSize: 12,
    marginTop: 4,
  },
  stateBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 36,
    paddingHorizontal: theme.spacing.xl,
  },
  emptyIconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: theme.colors.mint,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: theme.spacing.md,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: theme.colors.text,
    marginBottom: 6,
    textAlign: 'center',
  },
  stateText: {
    fontSize: 14,
    color: theme.colors.muted,
    textAlign: 'center',
    lineHeight: 20,
  },
  emptyBtn: {
    marginTop: theme.spacing.lg,
    minWidth: 180,
  },
});
