import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import React, { useState } from 'react';
import {
  ActivityIndicator, Alert, Platform, Pressable, RefreshControl, ScrollView, StyleProp, StyleSheet, Text,
  TextInput, TextInputProps, View, ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useApp } from '../context/AppContext';
import { colors, font, radius, shadow, spacing, statusColor } from '../theme';

type IconName = keyof typeof Ionicons.glyphMap;

// ---------------------------------------------------------------- layout
export function MockBanner() {
  const { mode } = useApp();
  if (mode !== 'mock') return null;
  return (
    <View style={s.mock} testID="mock-banner">
      <Ionicons name="flask" size={14} color={colors.warning} />
      <Text style={s.mockText}>MOCK MODE — demo data, no server, AI results are simulated</Text>
    </View>
  );
}

export function Screen({ children, scroll = true, refreshing, onRefresh, padded = true, edges = ['top'], style, testID }: {
  children: React.ReactNode; scroll?: boolean; refreshing?: boolean; onRefresh?: () => void; padded?: boolean;
  edges?: ('top' | 'bottom')[]; style?: StyleProp<ViewStyle>; testID?: string;
}) {
  const inner = padded ? { padding: spacing.lg, paddingBottom: spacing.xxxl } : undefined;
  return (
    <SafeAreaView style={[s.screen, style]} edges={edges} testID={testID}>
      <MockBanner />
      {scroll ? (
        <ScrollView
          contentContainerStyle={inner}
          keyboardShouldPersistTaps="handled"
          refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={colors.primary} /> : undefined}
        >
          {children}
        </ScrollView>
      ) : (
        <View style={[{ flex: 1 }, inner]}>{children}</View>
      )}
    </SafeAreaView>
  );
}

export function Header({ title, subtitle, back, right }: { title: string; subtitle?: string; back?: boolean; right?: React.ReactNode }) {
  const nav = useNavigation();
  return (
    <View style={s.header}>
      {back && (
        <Pressable onPress={() => nav.goBack()} style={s.iconBtn} hitSlop={10} accessibilityLabel="Go back" testID="back-button">
          <Ionicons name="chevron-back" size={22} color={colors.text} />
        </Pressable>
      )}
      <View style={{ flex: 1 }}>
        <Text style={font.h2} numberOfLines={1}>{title}</Text>
        {!!subtitle && <Text style={[font.small, { marginTop: 2 }]} numberOfLines={1}>{subtitle}</Text>}
      </View>
      {right}
    </View>
  );
}

export function IconButton({ icon, onPress, badge, label, testID, color = colors.text }: {
  icon: IconName; onPress: () => void; badge?: number; label: string; testID?: string; color?: string;
}) {
  return (
    <Pressable onPress={onPress} style={s.iconBtn} accessibilityLabel={label} testID={testID} hitSlop={6}>
      <Ionicons name={icon} size={22} color={color} />
      {!!badge && badge > 0 && (
        <View style={s.badgeDot}><Text style={s.badgeDotText}>{badge > 9 ? '9+' : badge}</Text></View>
      )}
    </Pressable>
  );
}

// ---------------------------------------------------------------- controls
export function Button({ title, onPress, variant = 'primary', loading, disabled, icon, style, testID, small }: {
  title: string; onPress?: () => void; variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'success';
  loading?: boolean; disabled?: boolean; icon?: IconName; style?: StyleProp<ViewStyle>; testID?: string; small?: boolean;
}) {
  const v = {
    primary: { bg: colors.primary, fg: colors.white, bd: colors.primary },
    secondary: { bg: colors.primarySoft, fg: colors.primary, bd: colors.primarySoft },
    ghost: { bg: 'transparent', fg: colors.primary, bd: colors.border },
    danger: { bg: colors.dangerSoft, fg: colors.danger, bd: colors.dangerSoft },
    success: { bg: colors.success, fg: colors.white, bd: colors.success },
  }[variant];
  const off = disabled || loading;
  return (
    <Pressable
      onPress={off ? undefined : onPress}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!off }}
      testID={testID}
      style={({ pressed }) => [s.btn, small && s.btnSmall, { backgroundColor: v.bg, borderColor: v.bd, opacity: off ? 0.55 : pressed ? 0.85 : 1 }, style]}
    >
      {loading ? <ActivityIndicator color={v.fg} size="small" /> : icon ? <Ionicons name={icon} size={small ? 16 : 18} color={v.fg} /> : null}
      <Text style={[s.btnText, small && { fontSize: 13 }, { color: v.fg }]}>{title}</Text>
    </Pressable>
  );
}

export function Input({ label, error, icon, secure, hint, style, ...rest }: TextInputProps & {
  label?: string; error?: string | null; icon?: IconName; secure?: boolean; hint?: string;
}) {
  const [hidden, setHidden] = useState(!!secure);
  const [focus, setFocus] = useState(false);
  return (
    <View style={[{ marginBottom: spacing.md }, style as any]}>
      {!!label && <Text style={[font.label, { marginBottom: 6 }]}>{label}</Text>}
      <View style={[s.input, focus && { borderColor: colors.primary }, !!error && { borderColor: colors.danger }]}>
        {icon && <Ionicons name={icon} size={18} color={colors.textFaint} />}
        <TextInput
          placeholderTextColor={colors.textFaint}
          secureTextEntry={hidden}
          onFocus={() => setFocus(true)}
          onBlur={() => setFocus(false)}
          style={s.inputText}
          autoCorrect={false}
          {...rest}
        />
        {secure && (
          <Pressable onPress={() => setHidden((h) => !h)} hitSlop={8} accessibilityLabel={hidden ? 'Show password' : 'Hide password'}>
            <Ionicons name={hidden ? 'eye-outline' : 'eye-off-outline'} size={18} color={colors.textMuted} />
          </Pressable>
        )}
      </View>
      {!!error && <Text style={s.error}>{error}</Text>}
      {!error && !!hint && <Text style={[font.small, { marginTop: 4 }]}>{hint}</Text>}
    </View>
  );
}

export function Segmented<V extends string>({ options, value, onChange, testID }: {
  options: { value: V; label: string }[]; value: V; onChange: (v: V) => void; testID?: string;
}) {
  return (
    <View style={s.seg} testID={testID}>
      {options.map((o) => (
        <Pressable key={o.value} onPress={() => onChange(o.value)} style={[s.segItem, value === o.value && s.segActive]} testID={`${testID}-${o.value}`}>
          <Text style={[s.segText, value === o.value && { color: colors.primary }]} numberOfLines={1}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function Chip({ label, active, onPress, testID }: { label: string; active?: boolean; onPress?: () => void; testID?: string }) {
  return (
    <Pressable onPress={onPress} style={[s.chip, active && { backgroundColor: colors.primary, borderColor: colors.primary }]} testID={testID}>
      <Text style={[s.chipText, active && { color: colors.white }]}>{label}</Text>
    </Pressable>
  );
}

// ---------------------------------------------------------------- display
export function Card({ children, style, onPress, testID }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void; testID?: string }) {
  if (onPress)
    return (
      <Pressable onPress={onPress} testID={testID} style={({ pressed }) => [s.card, pressed && { opacity: 0.9, transform: [{ scale: 0.995 }] }, style]}>
        {children}
      </Pressable>
    );
  return <View style={[s.card, style]} testID={testID}>{children}</View>;
}

export function Badge({ status, label }: { status: string; label?: string }) {
  const c = statusColor[status] ?? statusColor.unmarked;
  return (
    <View style={[s.badge, { backgroundColor: c.bg }]}>
      <Text style={[s.badgeText, { color: c.fg }]}>{label ?? c.label}</Text>
    </View>
  );
}

export function Avatar({ name, size = 40, color = colors.primary }: { name: string; size?: number; color?: string }) {
  const initials = name.replace(/^(Dr|Prof|Mr|Mrs|Ms)\.?\s+/i, '').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color + '1A', alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color, fontWeight: '700', fontSize: size * 0.38 }}>{initials}</Text>
    </View>
  );
}

export function StatCard({ label, value, icon, tint = colors.primary, sub, testID }: {
  label: string; value: string | number; icon: IconName; tint?: string; sub?: string; testID?: string;
}) {
  return (
    <View style={[s.card, s.stat]} testID={testID}>
      <View style={[s.statIcon, { backgroundColor: tint + '18' }]}><Ionicons name={icon} size={18} color={tint} /></View>
      <Text style={s.statValue}>{value}</Text>
      <Text style={font.small} numberOfLines={1}>{label}</Text>
      {!!sub && <Text style={[font.small, { color: tint, marginTop: 2 }]} numberOfLines={1}>{sub}</Text>}
    </View>
  );
}

export function SectionTitle({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <View style={s.section}>
      <Text style={font.h3}>{title}</Text>
      {action && <Pressable onPress={onAction} hitSlop={8}><Text style={s.link}>{action}</Text></Pressable>}
    </View>
  );
}

export function ListRow({ title, subtitle, left, right, onPress, testID }: {
  title: string; subtitle?: string; left?: React.ReactNode; right?: React.ReactNode; onPress?: () => void; testID?: string;
}) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} testID={testID} style={({ pressed }) => [s.row, pressed && onPress && { backgroundColor: colors.bg }]}>
      {left}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={font.label} numberOfLines={1}>{title}</Text>
        {!!subtitle && <Text style={[font.small, { marginTop: 2 }]} numberOfLines={2}>{subtitle}</Text>}
      </View>
      {right ?? (onPress ? <Ionicons name="chevron-forward" size={18} color={colors.textFaint} /> : null)}
    </Pressable>
  );
}

export function ProgressBar({ value, color = colors.primary, height = 8 }: { value: number; color?: string; height?: number }) {
  return (
    <View style={{ height, backgroundColor: colors.border, borderRadius: height, overflow: 'hidden' }}>
      <View style={{ width: `${Math.max(0, Math.min(100, value))}%`, height, backgroundColor: color, borderRadius: height }} />
    </View>
  );
}

// ---------------------------------------------------------------- states
export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <View style={s.center} testID="loading">
      <ActivityIndicator color={colors.primary} size="large" />
      <Text style={[font.small, { marginTop: 10 }]}>{label}</Text>
    </View>
  );
}

export function EmptyState({ icon = 'file-tray-outline', title, message, action, onAction }: {
  icon?: IconName; title: string; message?: string; action?: string; onAction?: () => void;
}) {
  return (
    <View style={s.center} testID="empty-state">
      <View style={s.emptyIcon}><Ionicons name={icon} size={28} color={colors.primary} /></View>
      <Text style={[font.h3, { marginTop: 12, textAlign: 'center' }]}>{title}</Text>
      {!!message && <Text style={[font.small, { textAlign: 'center', marginTop: 4, maxWidth: 280 }]}>{message}</Text>}
      {action && <Button title={action} onPress={onAction} small style={{ marginTop: 14 }} />}
    </View>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <View style={s.center} testID="error-state">
      <View style={[s.emptyIcon, { backgroundColor: colors.dangerSoft }]}><Ionicons name="cloud-offline-outline" size={28} color={colors.danger} /></View>
      <Text style={[font.h3, { marginTop: 12 }]}>Something went wrong</Text>
      <Text style={[font.small, { textAlign: 'center', marginTop: 4, maxWidth: 300 }]}>{message}</Text>
      {onRetry && <Button title="Try again" icon="refresh" onPress={onRetry} small variant="secondary" style={{ marginTop: 14 }} />}
    </View>
  );
}

export function InfoNote({ text, tone = 'info', icon }: { text: string; tone?: 'info' | 'warning' | 'success' | 'danger'; icon?: IconName }) {
  const t = { info: [colors.primary, colors.primarySoft], warning: [colors.warning, colors.warningSoft], success: [colors.success, colors.successSoft], danger: [colors.danger, colors.dangerSoft] }[tone];
  return (
    <View style={[s.note, { backgroundColor: t[1] }]}>
      <Ionicons name={icon ?? (tone === 'warning' ? 'warning-outline' : tone === 'danger' ? 'alert-circle-outline' : 'information-circle-outline')} size={18} color={t[0]} />
      <Text style={[font.small, { color: colors.text, flex: 1 }]}>{text}</Text>
    </View>
  );
}

/** Cross-platform confirm dialog (Alert on native, window.confirm on web). */
export function confirm(title: string, message: string, okText = 'Confirm', destructive = false): Promise<boolean> {
  if (Platform.OS === 'web') return Promise.resolve(globalThis.confirm?.(`${title}\n\n${message}`) ?? true);
  return new Promise((resolve) =>
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
      { text: okText, style: destructive ? 'destructive' : 'default', onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) }),
  );
}

/** First name without honorifics ("Prof. Priya Sharma" → "Priya"). */
export const firstName = (full: string) => full.replace(/^(Dr|Prof|Mr|Mrs|Ms)\.?\s+/i, '').split(/\s+/)[0];

export const fmtDate = (iso: string, withTime = false) => {
  const d = new Date(iso.endsWith('Z') || iso.includes('+') ? iso : iso + 'Z');
  const date = d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  return withTime ? `${date}, ${d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}` : date;
};

export const timeAgo = (iso: string) => {
  const d = new Date(iso.endsWith('Z') || iso.includes('+') ? iso : iso + 'Z').getTime();
  const m = Math.round((Date.now() - d) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
};

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  mock: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: colors.warningSoft, paddingVertical: 6, paddingHorizontal: 10 },
  mockText: { color: '#B54708', fontSize: 11, fontWeight: '700' },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.lg },
  iconBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  badgeDot: { position: 'absolute', top: -2, right: -2, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: colors.danger, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  badgeDotText: { color: colors.white, fontSize: 10, fontWeight: '700' },
  btn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 50, borderRadius: radius.md, paddingHorizontal: spacing.lg, borderWidth: 1 },
  btnSmall: { height: 38, paddingHorizontal: spacing.md, borderRadius: radius.sm },
  btnText: { fontSize: 15, fontWeight: '700' },
  input: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, borderRadius: radius.md, paddingHorizontal: 14, height: 50 },
  inputText: { flex: 1, fontSize: 15, color: colors.text, height: '100%', outlineStyle: 'none' } as any,
  error: { color: colors.danger, fontSize: 12, marginTop: 4 },
  seg: { flexDirection: 'row', backgroundColor: colors.border + '80', borderRadius: radius.md, padding: 4, marginBottom: spacing.md },
  segItem: { flex: 1, paddingVertical: 8, alignItems: 'center', borderRadius: radius.sm },
  segActive: { backgroundColor: colors.surface, ...shadow.card },
  segText: { fontSize: 13, fontWeight: '600', color: colors.textMuted },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, marginRight: 8, marginBottom: 8 },
  chipText: { fontSize: 13, fontWeight: '600', color: colors.textMuted },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: colors.border, ...shadow.card },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill, alignSelf: 'flex-start' },
  badgeText: { fontSize: 11, fontWeight: '700' },
  stat: { flex: 1, padding: spacing.md, minWidth: 140 },
  statIcon: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  statValue: { fontSize: 22, fontWeight: '800', color: colors.text },
  section: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: spacing.xl, marginBottom: spacing.md },
  link: { color: colors.primary, fontWeight: '600', fontSize: 13 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md, paddingHorizontal: spacing.xs, borderBottomWidth: 1, borderBottomColor: colors.border },
  center: { alignItems: 'center', justifyContent: 'center', paddingVertical: 48, paddingHorizontal: 24 },
  emptyIcon: { width: 64, height: 64, borderRadius: 32, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  note: { flexDirection: 'row', gap: 8, padding: spacing.md, borderRadius: radius.md, alignItems: 'flex-start', marginBottom: spacing.md },
});
