import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import type { Notification } from '../api/types';
import {
  Avatar, Badge, Button, Card, confirm, EmptyState, ErrorState, Header, IconButton, InfoNote, Input, ListRow, Loading,
  Screen, Segmented, timeAgo,
} from '../components/ui';
import { APP_VERSION, ApiMode, DEFAULT_API_URL } from '../config';
import { useApp } from '../context/AppContext';
import { useToast } from '../context/Toast';
import { useAsync } from '../hooks/useAsync';
import { KEYS, prefs } from '../storage';
import { colors, font, radius, spacing } from '../theme';
import { validate } from '../utils/validation';

const ROLE_LABEL = { admin: 'Administrator', teacher: 'Teacher', student: 'Student', parent: 'Parent' };

// ---------------------------------------------------------------- Profile
export function ProfileScreen() {
  const nav = useNavigation<any>();
  const { user, logout } = useApp();
  const toast = useToast();
  if (!user) return null;
  const sp = user.student_profile;
  const tp = user.teacher_profile;
  const doLogout = async () => {
    if (await confirm('Sign out', 'Do you want to sign out of AIRA?', 'Sign out')) {
      await logout();
      toast('Signed out', 'info');
    }
  };
  return (
    <Screen testID="profile">
      <Header title="Profile" />
      <Card style={{ alignItems: 'center', paddingVertical: spacing.xxl }}>
        <Avatar name={user.full_name} size={76} />
        <Text style={[font.h2, { marginTop: spacing.md }]} testID="profile-name">{user.full_name}</Text>
        <Text style={font.small}>{user.email}</Text>
        <View style={{ marginTop: spacing.sm }}><Badge status="active" label={ROLE_LABEL[user.role]} /></View>
      </Card>
      <Card style={{ marginTop: spacing.lg, paddingVertical: spacing.sm }}>
        {sp && <>
          <Info icon="id-card-outline" label="Roll number" value={sp.roll_no} />
          <Info icon="business-outline" label="Department" value={sp.department} />
          <Info icon="layers-outline" label="Year / Section" value={`Year ${sp.year}${sp.section ? ` · Section ${sp.section}` : ''}`} />
          <Info icon="scan-outline" label="Face data" value={sp.face_consent ? 'Enrolled (consent given)' : 'Not enrolled'} />
        </>}
        {tp && <>
          <Info icon="id-card-outline" label="Employee ID" value={tp.employee_id} />
          <Info icon="business-outline" label="Department" value={tp.department} />
        </>}
        <Info icon="call-outline" label="Phone" value={user.phone ?? 'Not added'} last />
      </Card>
      <Card style={{ marginTop: spacing.lg, paddingVertical: spacing.xs }}>
        <ListRow title="Edit profile" left={<RowIcon name="create-outline" />} onPress={() => nav.navigate('EditProfile')} testID="menu-edit" />
        <ListRow title="Change password" left={<RowIcon name="key-outline" />} onPress={() => nav.navigate('ChangePassword')} testID="menu-password" />
        {user.role === 'student' && <>
          <ListRow title="Face enrolment" subtitle="Required for selfie check-in" left={<RowIcon name="scan-outline" />} onPress={() => nav.navigate('FaceEnroll')} testID="menu-face" />
          <ListRow title="Leave requests" left={<RowIcon name="calendar-outline" />} onPress={() => nav.navigate('LeaveList')} testID="menu-leave" />
        </>}
        {user.role === 'teacher' && <ListRow title="Leave approvals" left={<RowIcon name="calendar-outline" />} onPress={() => nav.navigate('LeaveApprovals')} testID="menu-leave" />}
        {user.role === 'admin' && <ListRow title="AI model status" left={<RowIcon name="hardware-chip-outline" />} onPress={() => nav.navigate('MlStatus')} testID="menu-ml" />}
        <ListRow title="Notifications" left={<RowIcon name="notifications-outline" />} onPress={() => nav.navigate('Notifications')} testID="menu-notifications" />
        <ListRow title="Settings" left={<RowIcon name="settings-outline" />} onPress={() => nav.navigate('Settings')} testID="menu-settings" />
      </Card>
      <Button title="Sign out" icon="log-out-outline" variant="danger" onPress={doLogout} style={{ marginTop: spacing.lg }} testID="logout" />
    </Screen>
  );
}

const RowIcon = ({ name }: { name: keyof typeof Ionicons.glyphMap }) => (
  <View style={styles.rowIcon}><Ionicons name={name} size={18} color={colors.primary} /></View>
);

function Info({ icon, label, value, last }: { icon: keyof typeof Ionicons.glyphMap; label: string; value: string; last?: boolean }) {
  return (
    <View style={[styles.info, last && { borderBottomWidth: 0 }]}>
      <Ionicons name={icon} size={18} color={colors.textMuted} />
      <Text style={[font.small, { width: 110 }]}>{label}</Text>
      <Text style={[font.label, { flex: 1, textAlign: 'right' }]} numberOfLines={1}>{value}</Text>
    </View>
  );
}

// ---------------------------------------------------------------- Edit profile
export function EditProfileScreen() {
  const nav = useNavigation<any>();
  const { api, user, setUser } = useApp();
  const toast = useToast();
  const [name, setName] = useState(user?.full_name ?? '');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [errors, setErrors] = useState<Record<string, string | null>>({});
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const e = { name: validate.name(name), phone: validate.phone(phone) };
    setErrors(e);
    if (e.name || e.phone) return;
    setBusy(true);
    try {
      const u = await api.updateMe({ full_name: name.trim(), phone: phone.trim() || null });
      setUser(u);
      toast('Profile updated', 'success');
      nav.goBack();
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen testID="edit-profile">
      <Header title="Edit profile" back />
      <Card>
        <Input label="Full name" icon="person-outline" value={name} onChangeText={setName} error={errors.name} testID="edit-name" />
        <Input label="Phone" icon="call-outline" value={phone} onChangeText={setPhone} error={errors.phone} keyboardType="phone-pad" testID="edit-phone" />
        <Input label="Email" icon="mail-outline" value={user?.email} editable={false} hint="Contact your administrator to change your email" />
      </Card>
      <Button title="Save changes" onPress={save} loading={busy} style={{ marginTop: spacing.lg }} testID="edit-save" />
    </Screen>
  );
}

// ---------------------------------------------------------------- Change password
export function ChangePasswordScreen() {
  const nav = useNavigation<any>();
  const { api } = useApp();
  const toast = useToast();
  const [cur, setCur] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [errors, setErrors] = useState<Record<string, string | null>>({});
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const e = { cur: cur ? null : 'Enter your current password', pw: validate.password(pw), pw2: pw !== pw2 ? 'Passwords do not match' : null };
    setErrors(e);
    if (Object.values(e).some(Boolean)) return;
    setBusy(true);
    try {
      await api.changePassword(cur, pw);
      toast('Password changed', 'success');
      nav.goBack();
    } catch (err: any) {
      setErrors({ cur: err.message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen testID="change-password">
      <Header title="Change password" back />
      <Card>
        <Input label="Current password" secure value={cur} onChangeText={setCur} error={errors.cur} icon="lock-closed-outline" testID="cp-current" />
        <Input label="New password" secure value={pw} onChangeText={setPw} error={errors.pw} icon="lock-open-outline" hint="At least 8 characters with letters and numbers" testID="cp-new" />
        <Input label="Confirm new password" secure value={pw2} onChangeText={setPw2} error={errors.pw2} icon="lock-open-outline" testID="cp-confirm" />
      </Card>
      <Button title="Update password" onPress={save} loading={busy} style={{ marginTop: spacing.lg }} testID="cp-save" />
    </Screen>
  );
}

// ---------------------------------------------------------------- Notifications
const N_ICON: Record<string, [keyof typeof Ionicons.glyphMap, string]> = {
  absence: ['close-circle', colors.danger], low_attendance: ['warning', colors.warning], leave: ['calendar', colors.info],
  notice: ['megaphone', colors.purple], system: ['shield-checkmark', colors.primary], risk: ['sparkles', colors.danger],
};

export function NotificationsScreen() {
  const { api, refreshUnread } = useApp();
  const toast = useToast();
  const { data, loading, error, reload, refresh, refreshing, setData } = useAsync(() => api.notifications(), [api]);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [muted, setMuted] = useState<string[]>([]);
  useEffect(() => {
    void prefs.get(KEYS.notifPrefs, { absence: true, notices: true, leave: true }).then((p) =>
      setMuted([...(p.absence ? [] : ['absence', 'low_attendance']), ...(p.notices ? [] : ['notice']), ...(p.leave ? [] : ['leave'])]));
  }, []);
  const visible = (data ?? []).filter((n) => !muted.includes(n.type));
  const hidden = (data?.length ?? 0) - visible.length;
  const items = visible.filter((n) => filter === 'all' || !n.is_read);
  const read = async (n: Notification) => {
    if (n.is_read) return;
    try {
      await api.markRead(n.id);
      setData((d) => d?.map((x) => (x.id === n.id ? { ...x, is_read: true } : x)) ?? d);
      void refreshUnread();
    } catch (e: any) {
      toast(e.message, 'error');
    }
  };
  const readAll = async () => {
    try {
      await api.markAllRead();
      setData((d) => d?.map((x) => ({ ...x, is_read: true })) ?? d);
      void refreshUnread();
      toast('All notifications marked as read', 'success');
    } catch (e: any) {
      toast(e.message, 'error');
    }
  };
  return (
    <Screen onRefresh={refresh} refreshing={refreshing} testID="notifications">
      <Header title="Notifications" back right={<IconButton icon="checkmark-done" label="Mark all read" onPress={readAll} testID="mark-all-read" />} />
      <Segmented value={filter} onChange={setFilter} options={[{ value: 'all', label: 'All' }, { value: 'unread', label: 'Unread' }]} testID="notif-filter" />
      {hidden > 0 && <InfoNote text={`${hidden} notification(s) hidden by your preferences in Settings.`} />}
      {loading ? <Loading /> : error ? <ErrorState message={error} onRetry={reload} /> : items.length === 0 ? (
        <EmptyState icon="notifications-off-outline" title="You're all caught up" message="Absence alerts, notices and approvals will appear here." />
      ) : items.map((n) => {
        const [icon, tint] = N_ICON[n.type] ?? ['notifications', colors.primary];
        return (
          <Pressable key={n.id} onPress={() => read(n)} style={[styles.notif, !n.is_read && styles.notifUnread]} testID={`notif-${n.id}`}>
            <View style={[styles.notifIcon, { backgroundColor: tint + '1A' }]}><Ionicons name={icon} size={18} color={tint} /></View>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                <Text style={[font.label, { flex: 1 }]} numberOfLines={2}>{n.title}</Text>
                <Text style={font.small}>{timeAgo(n.created_at)}</Text>
              </View>
              <Text style={[font.small, { marginTop: 3, color: colors.text }]}>{n.body}</Text>
            </View>
            {!n.is_read && <View style={styles.unreadDot} />}
          </Pressable>
        );
      })}
    </Screen>
  );
}

// ---------------------------------------------------------------- Settings
export function SettingsScreen() {
  const { api, apiUrl, mode, setServer, user } = useApp();
  const toast = useToast();
  const [url, setUrl] = useState(apiUrl);
  const [m, setM] = useState<ApiMode>(mode);
  const [testing, setTesting] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [np, setNp] = useState({ absence: true, notices: true, leave: true });

  useEffect(() => { void prefs.get(KEYS.notifPrefs, np).then(setNp); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = (k: keyof typeof np) => (v: boolean) => {
    const next = { ...np, [k]: v };
    setNp(next);
    void prefs.set(KEYS.notifPrefs, next);
  };

  const test = async () => {
    setTesting(true);
    setStatus(null);
    try {
      const target = url.trim().replace(/\/+$/, '');
      const res = await fetch(`${target}/api/health`);
      const h = await res.json();
      setStatus({ ok: true, text: `Connected · API v${h.version} · face model ${h.face_model ? 'ready' : 'missing'} · risk model ${h.risk_model ? 'ready' : 'missing'}` });
    } catch {
      setStatus({ ok: false, text: 'Could not reach the server. Check the address and that your phone is on the same network.' });
    } finally {
      setTesting(false);
    }
  };
  const save = async () => {
    if (m === 'live' && !/^https?:\/\/[^\s]+$/.test(url.trim())) {
      setStatus({ ok: false, text: 'Enter a valid URL starting with http:// or https://' });
      return;
    }
    if (m !== mode && user && !(await confirm('Switch data source', 'You will be signed out. Continue?', 'Switch'))) return;
    await setServer(url, m);
    toast('Settings saved', 'success');
  };

  return (
    <Screen testID="settings">
      <Header title="Settings" back />
      <Text style={styles.group}>DATA SOURCE</Text>
      <Card>
        <Segmented value={m} onChange={setM} testID="mode"
          options={[{ value: 'live', label: 'Live server' }, { value: 'mock', label: 'Mock (demo)' }]} />
        {m === 'mock' ? (
          <InfoNote tone="warning" text="Mock mode uses in-memory demo data inside the app. No backend is contacted and no AI model runs — recognition and risk results are simulated and labelled as such." />
        ) : (
          <>
            <Input label="Server address" icon="server-outline" value={url} onChangeText={setUrl} autoCapitalize="none" keyboardType="url" testID="server-url"
              hint={`Default: ${DEFAULT_API_URL}. On a phone use your computer's LAN IP, e.g. http://192.168.1.20:8000`} />
            <Button title="Test connection" variant="ghost" icon="pulse" onPress={test} loading={testing} small testID="server-test" />
            {status && <View style={{ marginTop: spacing.md }}><InfoNote tone={status.ok ? 'success' : 'danger'} text={status.text} /></View>}
          </>
        )}
        <Button title="Save" onPress={save} style={{ marginTop: spacing.md }} testID="settings-save" />
      </Card>
      <Text style={styles.group}>NOTIFICATIONS</Text>
      <Card style={{ paddingVertical: spacing.xs }}>
        <ToggleRow label="Absence & low-attendance alerts" value={np.absence} onChange={toggle('absence')} />
        <ToggleRow label="Teacher notices" value={np.notices} onChange={toggle('notices')} />
        <ToggleRow label="Leave updates" value={np.leave} onChange={toggle('leave')} last />
      </Card>
      <Text style={[font.small, { marginTop: 6 }]}>Notifications are delivered in-app and refreshed every 30 seconds. Turning a category off hides it from your notification list on this device.</Text>
      <Text style={styles.group}>ABOUT</Text>
      <Card style={{ paddingVertical: spacing.xs }}>
        <ListRow title="AIRA Smart Attendance" subtitle={`Version ${APP_VERSION} · SIH PS25216`} right={<Text style={font.small}>{api.mode === 'mock' ? 'Mock' : 'Live'}</Text>} />
        <ListRow title="Privacy" subtitle="Face photos are converted to numeric embeddings on the server; photos themselves are not stored. You can delete your face data at any time." />
      </Card>
    </Screen>
  );
}

function ToggleRow({ label, value, onChange, last }: { label: string; value: boolean; onChange: (v: boolean) => void; last?: boolean }) {
  return (
    <View style={[styles.toggle, last && { borderBottomWidth: 0 }]}>
      <Text style={[font.body, { flex: 1 }]}>{label}</Text>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: colors.primary, false: colors.border }} thumbColor={colors.white} />
    </View>
  );
}

const styles = StyleSheet.create({
  rowIcon: { width: 34, height: 34, borderRadius: 10, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  info: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.border },
  notif: { flexDirection: 'row', gap: spacing.md, padding: spacing.md, backgroundColor: colors.surface, borderRadius: radius.md, marginBottom: spacing.sm, borderWidth: 1, borderColor: colors.border },
  notifUnread: { borderColor: colors.primary + '55', backgroundColor: '#FAFBFF' },
  notifIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  unreadDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary, marginTop: 6 },
  group: { fontSize: 12, fontWeight: '700', color: colors.textMuted, letterSpacing: 0.8, marginTop: spacing.xl, marginBottom: spacing.sm },
  toggle: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.border },
});
