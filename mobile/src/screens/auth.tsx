import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useRef, useState } from 'react';
import {
  ActivityIndicator, Dimensions, FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { Role } from '../api/types';
import { Logo, Wordmark } from '../components/Logo';
import { Button, Card, firstName, Header, InfoNote, Input, MockBanner, Screen, Segmented } from '../components/ui';
import { useApp } from '../context/AppContext';
import { useToast } from '../context/Toast';
import { colors, font, radius, shadow, spacing } from '../theme';
import { validate } from '../utils/validation';

// ---------------------------------------------------------------- Splash
export function SplashScreen() {
  return (
    <LinearGradient colors={['#0B1B3F', '#1747C8', '#1E5EFF']} style={styles.splash} testID="splash">
      <Logo size={96} light />
      <Wordmark light />
      <Text style={styles.splashTag}>AI-powered smart attendance & student monitoring</Text>
      <ActivityIndicator color={colors.white} style={{ marginTop: 40 }} />
      <Text style={styles.splashFoot}>SIH PS25216</Text>
    </LinearGradient>
  );
}

// ---------------------------------------------------------------- Onboarding
const SLIDES = [
  { icon: 'scan-circle', title: 'Attendance in seconds', text: 'Teachers take one class photo — AI face recognition identifies every enrolled student. No more roll calls.' },
  { icon: 'shield-checkmark', title: 'Proxy-proof check-in', text: 'Students check in with a live session code plus a selfie verified against their enrolled face, optionally geofenced.' },
  { icon: 'analytics', title: 'Early-warning insights', text: 'An ML model flags students at risk of falling below 75% attendance, so mentors and parents can act early.' },
] as const;

export function OnboardingScreen() {
  const { completeOnboarding } = useApp();
  const [i, setI] = useState(0);
  const ref = useRef<FlatList>(null);
  const [w, setW] = useState(Dimensions.get('window').width);
  const next = () => {
    if (i < SLIDES.length - 1) {
      ref.current?.scrollToIndex({ index: i + 1 });
      setI(i + 1);
    } else void completeOnboarding();
  };
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.surface }} onLayout={(e) => setW(e.nativeEvent.layout.width)} testID="onboarding">
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', padding: spacing.lg }}>
        <Pressable onPress={() => completeOnboarding()} testID="onboarding-skip"><Text style={{ color: colors.textMuted, fontWeight: '600' }}>Skip</Text></Pressable>
      </View>
      <FlatList
        ref={ref}
        data={SLIDES as unknown as (typeof SLIDES)[number][]}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        keyExtractor={(s) => s.title}
        onMomentumScrollEnd={(e) => setI(Math.round(e.nativeEvent.contentOffset.x / w))}
        getItemLayout={(_, index) => ({ length: w, offset: w * index, index })}
        renderItem={({ item }) => (
          <View style={{ width: w, alignItems: 'center', paddingHorizontal: 32, justifyContent: 'center' }}>
            <LinearGradient colors={[colors.primarySoft, '#FFFFFF']} style={styles.slideArt}>
              <View style={styles.slideIcon}><Ionicons name={item.icon as any} size={72} color={colors.primary} /></View>
            </LinearGradient>
            <Text style={[font.h1, { textAlign: 'center', marginTop: 32 }]}>{item.title}</Text>
            <Text style={[font.body, { textAlign: 'center', color: colors.textMuted, marginTop: 12, lineHeight: 22 }]}>{item.text}</Text>
          </View>
        )}
      />
      <View style={{ padding: spacing.xxl }}>
        <View style={styles.dots}>
          {SLIDES.map((_, k) => <View key={k} style={[styles.dot, k === i && styles.dotActive]} />)}
        </View>
        <Button title={i === SLIDES.length - 1 ? 'Get started' : 'Next'} icon={i === SLIDES.length - 1 ? 'arrow-forward' : undefined} onPress={next} testID="onboarding-next" />
      </View>
    </SafeAreaView>
  );
}

// ---------------------------------------------------------------- Role selection
const ROLES: { role: Role; title: string; text: string; icon: keyof typeof Ionicons.glyphMap; tint: string }[] = [
  { role: 'student', title: 'Student', text: 'Check in, track attendance & eligibility', icon: 'school', tint: colors.primary },
  { role: 'teacher', title: 'Teacher', text: 'Run sessions, AI attendance, at-risk insights', icon: 'easel', tint: colors.purple },
  { role: 'parent', title: 'Parent / Guardian', text: 'Absence alerts and child progress', icon: 'people', tint: colors.success },
  { role: 'admin', title: 'Administrator', text: 'Users, courses, approvals and audit', icon: 'shield-checkmark', tint: colors.warning },
];

export function RoleSelectScreen() {
  const nav = useNavigation<any>();
  const { selectRole, selectedRole } = useApp();
  const [role, setRole] = useState<Role | null>(selectedRole);
  return (
    <Screen testID="role-select">
      <View style={{ alignItems: 'center', marginTop: spacing.lg, marginBottom: spacing.xxl }}>
        <Logo size={56} />
        <Text style={[font.h1, { marginTop: spacing.lg }]}>Welcome to AIRA</Text>
        <Text style={[font.body, { color: colors.textMuted, marginTop: 6 }]}>Choose how you will use the app</Text>
      </View>
      {ROLES.map((r) => (
        <Pressable key={r.role} onPress={() => setRole(r.role)} testID={`role-${r.role}`}
          style={[styles.roleCard, role === r.role && { borderColor: colors.primary, backgroundColor: colors.primarySoft }]}>
          <View style={[styles.roleIcon, { backgroundColor: r.tint + '1A' }]}><Ionicons name={r.icon} size={22} color={r.tint} /></View>
          <View style={{ flex: 1 }}>
            <Text style={font.h3}>{r.title}</Text>
            <Text style={font.small}>{r.text}</Text>
          </View>
          <Ionicons name={role === r.role ? 'radio-button-on' : 'radio-button-off'} size={22} color={role === r.role ? colors.primary : colors.textFaint} />
        </Pressable>
      ))}
      <Button title="Continue" disabled={!role} style={{ marginTop: spacing.lg }} testID="role-continue"
        onPress={async () => { await selectRole(role); nav.navigate('Login'); }} />
    </Screen>
  );
}

// ---------------------------------------------------------------- Login
export function LoginScreen() {
  const nav = useNavigation<any>();
  const { login, selectedRole, mode, apiUrl } = useApp();
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string | null>>({});
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const roleInfo = ROLES.find((r) => r.role === selectedRole);

  const submit = async () => {
    const e = { email: validate.email(email), password: password ? null : 'Password is required' };
    setErrors(e);
    setFormError(null);
    if (e.email || e.password) return;
    setBusy(true);
    try {
      const u = await login(email, password, selectedRole ?? undefined);
      toast(`Welcome back, ${firstName(u.full_name)}!`, 'success');
    } catch (err: any) {
      setFormError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen testID="login">
        <Header title="" back right={
          <Pressable onPress={() => nav.navigate('Settings')} style={styles.serverChip} testID="server-settings">
            <Ionicons name="server-outline" size={14} color={colors.textMuted} />
            <Text style={font.small}>{mode === 'mock' ? 'Mock mode' : 'Server'}</Text>
          </Pressable>
        } />
        <Logo size={56} />
        <Text style={[font.h1, { textAlign: 'center', marginTop: spacing.lg }]}>Sign in</Text>
        <Text style={[font.body, { textAlign: 'center', color: colors.textMuted, marginTop: 6, marginBottom: spacing.xxl }]}>
          {roleInfo ? `as ${roleInfo.title}` : 'to continue'}
        </Text>
        {formError && <InfoNote tone="danger" text={formError} />}
        <Input label="Email" icon="mail-outline" value={email} onChangeText={setEmail} error={errors.email}
          keyboardType="email-address" autoCapitalize="none" placeholder="you@college.edu" testID="login-email" />
        <Input label="Password" icon="lock-closed-outline" value={password} onChangeText={setPassword} error={errors.password}
          secure placeholder="Your password" testID="login-password" onSubmitEditing={submit} />
        <Pressable onPress={() => nav.navigate('ForgotPassword')} style={{ alignSelf: 'flex-end', marginBottom: spacing.lg }} testID="forgot-link">
          <Text style={{ color: colors.primary, fontWeight: '600' }}>Forgot password?</Text>
        </Pressable>
        <Button title="Sign in" onPress={submit} loading={busy} testID="login-submit" />
        {selectedRole !== 'admin' && (
          <View style={styles.footerRow}>
            <Text style={font.body}>New to AIRA? </Text>
            <Pressable onPress={() => nav.navigate('Register')} testID="register-link"><Text style={{ color: colors.primary, fontWeight: '700' }}>Create account</Text></Pressable>
          </View>
        )}
        {selectedRole === 'admin' && <InfoNote text="Administrator accounts are created by the institution and cannot self-register." />}
        <Text style={[font.small, { textAlign: 'center', marginTop: spacing.xl }]} numberOfLines={1}>
          {mode === 'mock' ? 'Demo password for all mock users: Demo@1234' : `Server: ${apiUrl}`}
        </Text>
      </Screen>
    </KeyboardAvoidingView>
  );
}

// ---------------------------------------------------------------- Register
export function RegisterScreen() {
  const nav = useNavigation<any>();
  const { register, selectedRole } = useApp();
  const toast = useToast();
  const [role, setRole] = useState<'student' | 'teacher' | 'parent'>(
    selectedRole && selectedRole !== 'admin' ? selectedRole : 'student');
  const [f, setF] = useState({ full_name: '', email: '', phone: '', password: '', confirm: '', roll_no: '', department: '', year: '', section: '', employee_id: '', child_roll_no: '', relation: '' });
  const [errors, setErrors] = useState<Record<string, string | null>>({});
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (v: string) => setF((p) => ({ ...p, [k]: v }));

  const submit = async () => {
    const e: Record<string, string | null> = {
      full_name: validate.name(f.full_name), email: validate.email(f.email), phone: validate.phone(f.phone),
      password: validate.password(f.password), confirm: f.confirm !== f.password ? 'Passwords do not match' : null,
    };
    if (role === 'student') {
      e.roll_no = validate.required(f.roll_no, 'Roll number');
      e.department = validate.required(f.department, 'Department');
      e.year = f.year && !/^[1-6]$/.test(f.year) ? 'Year must be 1–6' : null;
    }
    if (role === 'teacher') {
      e.employee_id = validate.required(f.employee_id, 'Employee ID');
      e.department = validate.required(f.department, 'Department');
    }
    if (role === 'parent') e.child_roll_no = validate.required(f.child_roll_no, "Child's roll number");
    setErrors(e);
    setFormError(null);
    if (Object.values(e).some(Boolean)) return;
    setBusy(true);
    try {
      const u = await register({
        role, full_name: f.full_name.trim(), email: f.email.trim(), password: f.password, phone: f.phone || undefined,
        ...(role === 'student' && { roll_no: f.roll_no, department: f.department, year: f.year ? Number(f.year) : undefined, section: f.section || undefined }),
        ...(role === 'teacher' && { employee_id: f.employee_id, department: f.department }),
        ...(role === 'parent' && { child_roll_no: f.child_roll_no, relation: f.relation || 'guardian' }),
      });
      toast(u.status === 'pending' ? 'Account created — awaiting administrator approval.' : 'Account created! Please sign in.', 'success');
      nav.navigate('Login');
    } catch (err: any) {
      setFormError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen testID="register">
        <Header title="Create account" subtitle="Join your institution on AIRA" back />
        <Segmented testID="reg-role" value={role} onChange={setRole}
          options={[{ value: 'student', label: 'Student' }, { value: 'teacher', label: 'Teacher' }, { value: 'parent', label: 'Parent' }]} />
        {role !== 'student' && <InfoNote tone="warning" text={`${role === 'teacher' ? 'Teacher' : 'Parent'} accounts are reviewed by an administrator before you can sign in.`} />}
        {formError && <InfoNote tone="danger" text={formError} />}
        <Card>
          <Input label="Full name" icon="person-outline" value={f.full_name} onChangeText={set('full_name')} error={errors.full_name} testID="reg-name" placeholder="e.g. Asha Verma" />
          <Input label="Email" icon="mail-outline" value={f.email} onChangeText={set('email')} error={errors.email} keyboardType="email-address" autoCapitalize="none" testID="reg-email" placeholder="you@college.edu" />
          <Input label="Phone (optional)" icon="call-outline" value={f.phone} onChangeText={set('phone')} error={errors.phone} keyboardType="phone-pad" testID="reg-phone" placeholder="+91 98xxxxxxx" />
          {role === 'student' && (
            <>
              <Input label="Roll number" icon="id-card-outline" value={f.roll_no} onChangeText={set('roll_no')} error={errors.roll_no} autoCapitalize="characters" testID="reg-roll" placeholder="e.g. CS22019" />
              <Input label="Department" icon="business-outline" value={f.department} onChangeText={set('department')} error={errors.department} testID="reg-dept" placeholder="e.g. Computer Science" />
              <View style={{ flexDirection: 'row', gap: spacing.md }}>
                <Input style={{ flex: 1 }} label="Year" value={f.year} onChangeText={set('year')} error={errors.year} keyboardType="number-pad" testID="reg-year" placeholder="1–6" />
                <Input style={{ flex: 1 }} label="Section" value={f.section} onChangeText={set('section')} testID="reg-section" placeholder="A" />
              </View>
            </>
          )}
          {role === 'teacher' && (
            <>
              <Input label="Employee ID" icon="id-card-outline" value={f.employee_id} onChangeText={set('employee_id')} error={errors.employee_id} testID="reg-emp" placeholder="e.g. FAC1042" />
              <Input label="Department" icon="business-outline" value={f.department} onChangeText={set('department')} error={errors.department} testID="reg-dept" />
            </>
          )}
          {role === 'parent' && (
            <>
              <Input label="Child's roll number" icon="id-card-outline" value={f.child_roll_no} onChangeText={set('child_roll_no')} error={errors.child_roll_no} autoCapitalize="characters" testID="reg-child" placeholder="e.g. CS22001" />
              <Input label="Relation" icon="heart-outline" value={f.relation} onChangeText={set('relation')} testID="reg-relation" placeholder="Father / Mother / Guardian" />
            </>
          )}
          <Input label="Password" icon="lock-closed-outline" value={f.password} onChangeText={set('password')} error={errors.password} secure testID="reg-password" hint="At least 8 characters with letters and numbers" />
          <Input label="Confirm password" icon="lock-closed-outline" value={f.confirm} onChangeText={set('confirm')} error={errors.confirm} secure testID="reg-confirm" />
        </Card>
        <Button title="Create account" onPress={submit} loading={busy} style={{ marginTop: spacing.lg }} testID="reg-submit" />
      </Screen>
    </KeyboardAvoidingView>
  );
}

// ---------------------------------------------------------------- Forgot password
export function ForgotPasswordScreen() {
  const nav = useNavigation<any>();
  const { api } = useApp();
  const toast = useToast();
  const [step, setStep] = useState<1 | 2>(1);
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [devOtp, setDevOtp] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string | null>>({});
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const request = async () => {
    const e = validate.email(email);
    setErrors({ email: e });
    if (e) return;
    setBusy(true);
    setFormError(null);
    try {
      const r = await api.forgotPassword(email.trim());
      setDevOtp(r.dev_otp ?? null);
      setStep(2);
      toast(r.message, 'info');
    } catch (err: any) {
      setFormError(err.message);
    } finally {
      setBusy(false);
    }
  };
  const reset = async () => {
    const e = { otp: /^\d{6}$/.test(otp) ? null : 'Enter the 6-digit code', pw: validate.password(pw), pw2: pw2 !== pw ? 'Passwords do not match' : null };
    setErrors(e);
    if (Object.values(e).some(Boolean)) return;
    setBusy(true);
    setFormError(null);
    try {
      const r = await api.resetPassword(email.trim(), otp, pw);
      toast(r.message, 'success');
      nav.navigate('Login');
    } catch (err: any) {
      setFormError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen testID="forgot">
      <Header title="Reset password" subtitle={step === 1 ? 'Step 1 of 2 — verify your email' : 'Step 2 of 2 — set a new password'} back />
      <View style={styles.forgotIcon}><Ionicons name={step === 1 ? 'mail-unread-outline' : 'key-outline'} size={34} color={colors.primary} /></View>
      {formError && <InfoNote tone="danger" text={formError} />}
      {step === 1 ? (
        <>
          <Text style={[font.body, { color: colors.textMuted, marginBottom: spacing.lg }]}>Enter your registered email. We will send a 6-digit code that expires in 10 minutes.</Text>
          <Input label="Email" icon="mail-outline" value={email} onChangeText={setEmail} error={errors.email} keyboardType="email-address" autoCapitalize="none" testID="forgot-email" />
          <Button title="Send reset code" onPress={request} loading={busy} testID="forgot-send" />
        </>
      ) : (
        <>
          {devOtp && <InfoNote tone="warning" text={`Development mode: no mail server is configured, so the code is shown here: ${devOtp}`} />}
          <Input label="6-digit code" icon="keypad-outline" value={otp} onChangeText={(v) => setOtp(v.replace(/\D/g, '').slice(0, 6))} error={errors.otp} keyboardType="number-pad" testID="forgot-otp" />
          <Input label="New password" icon="lock-closed-outline" value={pw} onChangeText={setPw} error={errors.pw} secure testID="forgot-pw" hint="At least 8 characters with letters and numbers" />
          <Input label="Confirm new password" icon="lock-closed-outline" value={pw2} onChangeText={setPw2} error={errors.pw2} secure testID="forgot-pw2" />
          <Button title="Update password" onPress={reset} loading={busy} testID="forgot-reset" />
          <Button title="Resend code" variant="ghost" onPress={request} style={{ marginTop: spacing.md }} />
        </>
      )}
    </Screen>
  );
}

export { MockBanner };

const styles = StyleSheet.create({
  splash: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  splashTag: { color: '#DCE6FF', marginTop: 8, fontSize: 14, textAlign: 'center' },
  splashFoot: { position: 'absolute', bottom: 40, color: '#AFC3FF', fontSize: 12, letterSpacing: 1 },
  slideArt: { width: 240, height: 240, borderRadius: 120, alignItems: 'center', justifyContent: 'center' },
  slideIcon: { width: 140, height: 140, borderRadius: 40, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', ...shadow.card },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 6, marginBottom: spacing.xl },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.border },
  dotActive: { width: 24, backgroundColor: colors.primary },
  roleCard: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg, borderRadius: radius.lg, borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.surface, marginBottom: spacing.md },
  roleIcon: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  footerRow: { flexDirection: 'row', justifyContent: 'center', marginTop: spacing.xl },
  serverChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  forgotIcon: { width: 72, height: 72, borderRadius: 36, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center', alignSelf: 'center', marginVertical: spacing.lg },
});
