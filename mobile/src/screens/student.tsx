import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import type { CheckInResult, Course } from '../api/types';
import { BarChart, LineChart, ProgressRing, StackedBar } from '../components/charts';
import { RiskCard } from '../components/RiskCard';
import {
  Avatar, Badge, Button, Card, Chip, confirm, firstName, EmptyState, ErrorState, fmtDate, Header, IconButton, InfoNote, Input,
  ListRow, Loading, Screen, SectionTitle, Segmented, StatCard,
} from '../components/ui';
import { useApp } from '../context/AppContext';
import { useToast } from '../context/Toast';
import { useAsync } from '../hooks/useAsync';
import { colors, font, methodLabel, pctColor, radius, shadow, spacing, statusColor } from '../theme';
import { getLocation, pickImage, PickedImage } from '../utils/media';

const greet = () => {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};

// ---------------------------------------------------------------- Home
export function StudentHomeScreen() {
  const nav = useNavigation<any>();
  const { api, user, unread } = useApp();
  const { data, loading, error, reload, refresh, refreshing } = useAsync(async () => {
    const [summary, risk, trend, face] = await Promise.all([api.mySummary(), api.myRisk(), api.myTrend(), api.faceStatus()]);
    return { summary, risk, trend, face };
  }, [api]);
  return (
    <Screen onRefresh={refresh} refreshing={refreshing} testID="student-home">
      <View style={styles.topRow}>
        <View style={{ flex: 1 }}>
          <Text style={font.small}>{greet()},</Text>
          <Text style={font.h1} numberOfLines={1}>{firstName(user?.full_name ?? '')} 👋</Text>
        </View>
        <IconButton icon="notifications-outline" badge={unread} label="Notifications" onPress={() => nav.navigate('Notifications')} testID="bell" />
      </View>
      {loading ? <Loading /> : error ? <ErrorState message={error} onRetry={reload} /> : data && (
        <>
          <LinearGradient colors={['#1747C8', '#1E5EFF', '#3B82F6']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.hero}>
            <View style={{ flex: 1 }}>
              <Text style={styles.heroLabel}>Overall attendance</Text>
              <Text style={styles.heroValue} testID="overall-pct">{data.summary.overall_pct == null ? '—' : `${data.summary.overall_pct}%`}</Text>
              <Text style={styles.heroSub}>{data.summary.attended} of {data.summary.total_sessions} sessions · target {data.summary.threshold}%</Text>
              <View style={[styles.eligPill, { backgroundColor: data.summary.eligible ? 'rgba(18,183,106,0.25)' : 'rgba(240,68,56,0.3)' }]}>
                <Ionicons name={data.summary.eligible ? 'checkmark-circle' : 'alert-circle'} size={14} color={colors.white} />
                <Text style={styles.eligText}>{data.summary.eligible ? 'Eligible for exams' : 'Below eligibility threshold'}</Text>
              </View>
            </View>
            <ProgressRing pct={data.summary.overall_pct} size={96} stroke={10} color={colors.white} textColor={colors.white} trackColor="rgba(255,255,255,0.25)" />
          </LinearGradient>

          {!data.face.enrolled && (
            <Card onPress={() => nav.navigate('FaceEnroll')} style={styles.faceCta} testID="face-cta">
              <Ionicons name="scan-circle" size={32} color={colors.primary} />
              <View style={{ flex: 1 }}>
                <Text style={font.h3}>Enrol your face</Text>
                <Text style={font.small}>Needed for selfie check-in and AI class-photo attendance.</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.textFaint} />
            </Card>
          )}

          <View style={styles.quick}>
            <QuickAction icon="qr-code-outline" label="Check in" onPress={() => nav.navigate('CheckIn')} testID="qa-checkin" />
            <QuickAction icon="calendar-outline" label="Leave" onPress={() => nav.navigate('LeaveList')} testID="qa-leave" />
            <QuickAction icon="time-outline" label="History" onPress={() => nav.navigate('Attendance')} testID="qa-history" />
            <QuickAction icon="scan-outline" label="Face ID" onPress={() => nav.navigate('FaceEnroll')} testID="qa-face" />
          </View>

          <SectionTitle title="AI insight" />
          <RiskCard risk={data.risk} />

          <SectionTitle title="Subject-wise attendance" action="View all" onAction={() => nav.navigate('Attendance')} />
          {data.summary.courses.length === 0 ? (
            <EmptyState icon="book-outline" title="No courses yet" message="You will see your courses once the administrator enrols you." />
          ) : (
            <Card>
              <BarChart threshold={data.summary.threshold} data={data.summary.courses.map((c) => ({ label: c.code, value: c.attendance_pct }))} />
            </Card>
          )}

          {data.trend.length > 1 && (
            <>
              <SectionTitle title="Weekly trend" />
              <Card><LineChart threshold={data.summary.threshold} points={data.trend.map((t) => ({ label: t.week.slice(5), value: t.attendance_pct }))} /></Card>
            </>
          )}
        </>
      )}
    </Screen>
  );
}

function QuickAction({ icon, label, onPress, testID }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; testID?: string }) {
  return (
    <Pressable onPress={onPress} style={styles.qa} testID={testID}>
      <View style={styles.qaIcon}><Ionicons name={icon} size={22} color={colors.primary} /></View>
      <Text style={styles.qaText}>{label}</Text>
    </Pressable>
  );
}

// ---------------------------------------------------------------- Attendance (all courses)
export function StudentAttendanceScreen() {
  const nav = useNavigation<any>();
  const { api } = useApp();
  const { data, loading, error, reload, refresh, refreshing } = useAsync(() => api.mySummary(), [api]);
  return (
    <Screen onRefresh={refresh} refreshing={refreshing} testID="student-attendance">
      <Header title="My attendance" subtitle="Tap a course to see session history" />
      {loading ? <Loading /> : error ? <ErrorState message={error} onRetry={reload} /> : !data?.courses.length ? (
        <EmptyState icon="book-outline" title="No courses yet" message="Ask your administrator to enrol you in your courses." />
      ) : (
        <>
          <View style={{ flexDirection: 'row', gap: spacing.md }}>
            <StatCard label="Overall" value={data.overall_pct == null ? '—' : `${data.overall_pct}%`} icon="pie-chart-outline" tint={pctColor(data.overall_pct)} />
            <StatCard label="Sessions" value={data.total_sessions} icon="albums-outline" />
            <StatCard label="Attended" value={data.attended} icon="checkmark-done-outline" tint={colors.success} />
          </View>
          {data.courses.map((c) => (
            <Card key={c.course_id} style={{ marginTop: spacing.md }} onPress={() => nav.navigate('CourseHistory', { courseId: c.course_id, title: `${c.code} · ${c.name}` })} testID={`course-${c.code}`}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
                <ProgressRing pct={c.attendance_pct} size={58} stroke={6} />
                <View style={{ flex: 1 }}>
                  <Text style={font.h3} numberOfLines={1}>{c.name}</Text>
                  <Text style={font.small}>{c.code}{c.teacher_name ? ` · ${c.teacher_name}` : ''}</Text>
                  <Text style={[font.small, { marginTop: 4, color: c.eligible ? colors.success : colors.danger }]}>
                    {c.total === 0 ? 'No sessions yet' : c.eligible ? `On track · can miss ${c.can_miss} more session(s)` : 'Below 75% — attend upcoming classes'}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={colors.textFaint} />
              </View>
              <View style={{ marginTop: spacing.md }}>
                <StackedBar parts={[{ value: c.present, color: colors.success }, { value: c.late, color: colors.warning }, { value: c.excused, color: colors.info }, { value: c.absent, color: colors.danger }]} />
                <View style={styles.legend}>
                  <Legend color={colors.success} text={`Present ${c.present}`} />
                  <Legend color={colors.warning} text={`Late ${c.late}`} />
                  <Legend color={colors.info} text={`Excused ${c.excused}`} />
                  <Legend color={colors.danger} text={`Absent ${c.absent}`} />
                </View>
              </View>
            </Card>
          ))}
        </>
      )}
    </Screen>
  );
}

const Legend = ({ color, text }: { color: string; text: string }) => (
  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
    <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }} />
    <Text style={font.small}>{text}</Text>
  </View>
);

export function CourseHistoryScreen() {
  const { params } = useRoute<any>();
  const { api } = useApp();
  const { data, loading, error, reload, refresh, refreshing } = useAsync(() => api.myHistory(params.courseId), [api, params.courseId]);
  return (
    <Screen onRefresh={refresh} refreshing={refreshing} testID="course-history">
      <Header title="Session history" subtitle={params.title} back />
      {loading ? <Loading /> : error ? <ErrorState message={error} onRetry={reload} /> : !data?.length ? (
        <EmptyState icon="time-outline" title="No sessions recorded yet" />
      ) : (
        <Card style={{ paddingVertical: spacing.xs }}>
          {data.map((h) => (
            <ListRow key={h.session_id} title={fmtDate(h.date, true)} subtitle={`${h.topic ?? 'Lecture'} · ${methodLabel[h.method] ?? h.method}`}
              right={<Badge status={h.status} />} />
          ))}
        </Card>
      )}
    </Screen>
  );
}

// ---------------------------------------------------------------- Self check-in
export function CheckInScreen() {
  const nav = useNavigation<any>();
  const { api } = useApp();
  const toast = useToast();
  const [code, setCode] = useState('');
  const [photo, setPhoto] = useState<PickedImage | null>(null);
  const [useLoc, setUseLoc] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CheckInResult | null>(null);

  const take = async (src: 'camera' | 'library') => {
    try {
      setError(null);
      const p = await pickImage(src, true);
      if (p) setPhoto(p);
    } catch (e: any) {
      setError(e.message);
    }
  };
  const submit = async () => {
    setError(null);
    if (!/^\d{6}$/.test(code)) return setError('Enter the 6-digit code shown by your teacher.');
    if (!photo) return setError('Take a selfie so we can verify it is you.');
    setBusy(true);
    try {
      let loc: { latitude?: number; longitude?: number } = {};
      if (useLoc) {
        const l = await getLocation();
        loc = { latitude: l.latitude, longitude: l.longitude };
      }
      const r = await api.checkIn({ code, image_base64: photo.base64, ...loc });
      setResult(r);
      toast(r.message, 'success');
    } catch (e: any) {
      if (e.status === 422 && /Location is required/.test(e.message)) setUseLoc(true);
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  if (result)
    return (
      <Screen testID="checkin-success">
        <View style={{ alignItems: 'center', marginTop: 40 }}>
          <View style={[styles.bigIcon, { backgroundColor: colors.successSoft }]}><Ionicons name="checkmark-circle" size={64} color={colors.success} /></View>
          <Text style={[font.h1, { marginTop: spacing.lg }]}>You're checked in!</Text>
          <Text style={[font.body, { color: colors.textMuted, marginTop: 6, textAlign: 'center' }]}>{result.course_code} · {result.course_name}</Text>
          <View style={{ marginTop: spacing.md }}><Badge status={result.status} /></View>
        </View>
        <Card style={{ marginTop: spacing.xxl }}>
          <Text style={font.label}>Face verification</Text>
          {result.model_version.startsWith('MOCK') ? (
            <InfoNote tone="warning" text="Mock mode: the selfie was NOT analysed — no AI model runs in mock mode." />
          ) : (
            <Text style={[font.small, { marginTop: 6 }]}>
              Similarity {result.similarity.toFixed(3)} (threshold {result.threshold}) · model {result.model_version}
            </Text>
          )}
        </Card>
        <Button title="Done" onPress={() => { setResult(null); setCode(''); setPhoto(null); nav.navigate('Home'); }} style={{ marginTop: spacing.xl }} testID="checkin-done" />
      </Screen>
    );

  return (
    <Screen testID="checkin">
      <Header title="Self check-in" subtitle="Session code + face verification" />
      <InfoNote text="Your teacher shares a 6-digit code when the session starts. Your selfie is matched against your enrolled face to prevent proxy attendance." />
      {error && <InfoNote tone="danger" text={error} />}
      <Card>
        <Text style={[font.label, { marginBottom: 8 }]}>1 · Session code</Text>
        <Input value={code} onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))} placeholder="••••••" keyboardType="number-pad"
          maxLength={6} style={{ marginBottom: 0 }} testID="checkin-code" icon="keypad-outline" />
      </Card>
      <Card style={{ marginTop: spacing.md }}>
        <Text style={[font.label, { marginBottom: 8 }]}>2 · Selfie</Text>
        {photo ? (
          <View style={{ alignItems: 'center' }}>
            <Image source={{ uri: photo.uri }} style={styles.selfie} testID="checkin-preview" />
            <Button title="Retake" variant="ghost" icon="camera-reverse-outline" small onPress={() => take('camera')} style={{ marginTop: spacing.sm }} />
          </View>
        ) : (
          <View style={{ flexDirection: 'row', gap: spacing.md }}>
            <Button title="Take selfie" icon="camera-outline" onPress={() => take('camera')} style={{ flex: 1 }} variant="secondary" testID="checkin-camera" />
            <Button title="Gallery" icon="images-outline" onPress={() => take('library')} style={{ flex: 1 }} variant="ghost" testID="checkin-gallery" />
          </View>
        )}
      </Card>
      <Card style={{ marginTop: spacing.md }}>
        <Pressable onPress={() => setUseLoc((v) => !v)} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }} testID="checkin-location">
          <Ionicons name={useLoc ? 'checkbox' : 'square-outline'} size={22} color={colors.primary} />
          <View style={{ flex: 1 }}>
            <Text style={font.label}>Share my location</Text>
            <Text style={font.small}>Required when the teacher enabled classroom geofencing</Text>
          </View>
        </Pressable>
      </Card>
      <Button title={busy ? 'Verifying face…' : 'Check in'} icon="finger-print" onPress={submit} loading={busy} style={{ marginTop: spacing.xl }} testID="checkin-submit" />
    </Screen>
  );
}

// ---------------------------------------------------------------- Face enrolment
export function FaceEnrollScreen() {
  const { api, user, setUser } = useApp();
  const toast = useToast();
  const { data, loading, error, reload } = useAsync(() => api.faceStatus(), [api]);
  const [photos, setPhotos] = useState<PickedImage[]>([]);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const add = async (src: 'camera' | 'library') => {
    try {
      setErr(null);
      const p = await pickImage(src, true);
      if (p) setPhotos((ps) => [...ps, p].slice(0, 3));
    } catch (e: any) {
      setErr(e.message);
    }
  };
  const submit = async () => {
    if (!consent) return setErr('Please give consent to store your face embedding.');
    if (!photos.length) return setErr('Add at least one clear photo of your face.');
    setBusy(true);
    setErr(null);
    try {
      const r = await api.enrollFace(photos.map((p) => p.base64));
      toast(`Face enrolled (${r.samples} sample${r.samples > 1 ? 's' : ''})`, 'success');
      setPhotos([]);
      if (user?.student_profile) setUser({ ...user, student_profile: { ...user.student_profile, face_consent: true } });
      void reload();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!(await confirm('Delete face data', 'Your stored face embeddings will be permanently deleted. Selfie check-in will stop working until you enrol again.', 'Delete', true))) return;
    try {
      await api.deleteFace();
      if (user?.student_profile) setUser({ ...user, student_profile: { ...user.student_profile, face_consent: false } });
      toast('Face data deleted', 'success');
      void reload();
    } catch (e: any) {
      toast(e.message, 'error');
    }
  };

  return (
    <Screen testID="face-enroll">
      <Header title="Face enrolment" subtitle="Used for AI attendance" back />
      {loading ? <Loading /> : error ? <ErrorState message={error} onRetry={reload} /> : data && (
        <>
          <Card style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
            <View style={[styles.statusIcon, { backgroundColor: data.enrolled ? colors.successSoft : colors.warningSoft }]}>
              <Ionicons name={data.enrolled ? 'shield-checkmark' : 'scan-outline'} size={24} color={data.enrolled ? colors.success : colors.warning} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={font.h3} testID="face-status">{data.enrolled ? 'Face enrolled' : 'Not enrolled'}</Text>
              <Text style={font.small}>{data.samples}/{data.max_samples} samples · {data.engine.available ? data.engine.model_version : data.engine.error}</Text>
            </View>
          </Card>
          {err && <View style={{ marginTop: spacing.md }}><InfoNote tone="danger" text={err} /></View>}
          {data.samples < data.max_samples && (
            <>
              <SectionTitle title={data.enrolled ? 'Add more samples' : 'Add photos'} />
              <InfoNote text="Use 1–3 clear, front-facing photos with good lighting. Only you should be in the photo. Glasses are fine; avoid masks and caps." />
              <View style={styles.photoGrid}>
                {photos.map((p, i) => (
                  <View key={i} style={styles.photoBox}>
                    <Image source={{ uri: p.uri }} style={styles.photo} />
                    <Pressable style={styles.photoX} onPress={() => setPhotos((ps) => ps.filter((_, k) => k !== i))} accessibilityLabel="Remove photo">
                      <Ionicons name="close" size={14} color={colors.white} />
                    </Pressable>
                  </View>
                ))}
                {photos.length < 3 && (
                  <Pressable style={[styles.photoBox, styles.photoAdd]} onPress={() => add('camera')} testID="face-add-camera">
                    <Ionicons name="camera-outline" size={26} color={colors.primary} />
                    <Text style={[font.small, { color: colors.primary }]}>Camera</Text>
                  </Pressable>
                )}
                {photos.length < 3 && (
                  <Pressable style={[styles.photoBox, styles.photoAdd]} onPress={() => add('library')} testID="face-add-gallery">
                    <Ionicons name="images-outline" size={26} color={colors.primary} />
                    <Text style={[font.small, { color: colors.primary }]}>Gallery</Text>
                  </Pressable>
                )}
              </View>
              <Pressable onPress={() => setConsent((c) => !c)} style={styles.consent} testID="face-consent">
                <Ionicons name={consent ? 'checkbox' : 'square-outline'} size={22} color={colors.primary} />
                <Text style={[font.small, { flex: 1, color: colors.text }]}>
                  I consent to AIRA computing and storing a numeric face embedding (not the photo) for attendance verification. I can delete it at any time.
                </Text>
              </Pressable>
              <Button title={busy ? 'Analysing photos…' : 'Enrol face'} icon="scan" onPress={submit} loading={busy} testID="face-submit" />
            </>
          )}
          {data.enrolled && <Button title="Delete my face data" variant="danger" icon="trash-outline" onPress={remove} style={{ marginTop: spacing.lg }} testID="face-delete" />}
        </>
      )}
    </Screen>
  );
}

// ---------------------------------------------------------------- Leave
export function LeaveListScreen() {
  const nav = useNavigation<any>();
  const { api } = useApp();
  const { data, loading, error, reload, refresh, refreshing } = useAsync(() => api.listLeave(), [api]);
  return (
    <Screen onRefresh={refresh} refreshing={refreshing} testID="leave-list">
      <Header title="Leave requests" back right={<IconButton icon="add" label="New leave request" onPress={() => nav.navigate('LeaveNew')} testID="leave-add" />} />
      {loading ? <Loading /> : error ? <ErrorState message={error} onRetry={reload} /> : !data?.length ? (
        <EmptyState icon="calendar-outline" title="No leave requests" message="Approved leave automatically excuses absences in that period." action="Request leave" onAction={() => nav.navigate('LeaveNew')} />
      ) : data.map((l) => (
        <Card key={l.id} style={{ marginBottom: spacing.md }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={font.h3}>{fmtDate(l.from_date)}{l.to_date !== l.from_date ? ` → ${fmtDate(l.to_date)}` : ''}</Text>
            <Badge status={l.status} />
          </View>
          <Text style={[font.small, { marginTop: 4 }]}>{l.course_code ?? 'All courses'}</Text>
          <Text style={[font.body, { marginTop: 8 }]}>{l.reason}</Text>
          {l.review_note && <Text style={[font.small, { marginTop: 6, fontStyle: 'italic' }]}>Reviewer: {l.review_note}</Text>}
        </Card>
      ))}
    </Screen>
  );
}

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function DateStepper({ label, value, onChange, testID }: { label: string; value: Date; onChange: (d: Date) => void; testID?: string }) {
  const shift = (n: number) => onChange(new Date(value.getFullYear(), value.getMonth(), value.getDate() + n));
  return (
    <View style={{ marginBottom: spacing.md }}>
      <Text style={[font.label, { marginBottom: 6 }]}>{label}</Text>
      <View style={styles.stepper} testID={testID}>
        <Pressable onPress={() => shift(-1)} style={styles.stepBtn} accessibilityLabel={`${label} previous day`} testID={`${testID}-prev`}><Ionicons name="chevron-back" size={18} color={colors.primary} /></Pressable>
        <Text style={[font.h3, { flex: 1, textAlign: 'center' }]} testID={`${testID}-value`}>
          {value.toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' })}
        </Text>
        <Pressable onPress={() => shift(1)} style={styles.stepBtn} accessibilityLabel={`${label} next day`} testID={`${testID}-next`}><Ionicons name="chevron-forward" size={18} color={colors.primary} /></Pressable>
      </View>
    </View>
  );
}

export function LeaveNewScreen() {
  const nav = useNavigation<any>();
  const { api } = useApp();
  const toast = useToast();
  const courses = useAsync<Course[]>(() => api.listCourses(), [api]);
  const today = new Date();
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [courseId, setCourseId] = useState<number | null>(null);
  const [reason, setReason] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setErr(null);
    if (iso(to) < iso(from)) return setErr('End date must be on or after the start date.');
    if (reason.trim().length < 5) return setErr('Please describe the reason (at least 5 characters).');
    setBusy(true);
    try {
      await api.createLeave({ course_id: courseId, from_date: iso(from), to_date: iso(to), reason: reason.trim() });
      toast('Leave request submitted', 'success');
      nav.goBack();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen testID="leave-new">
      <Header title="Request leave" back />
      {err && <InfoNote tone="danger" text={err} />}
      <Card>
        <DateStepper label="From" value={from} onChange={(d) => { setFrom(d); if (iso(d) > iso(to)) setTo(d); }} testID="leave-from" />
        <DateStepper label="To" value={to} onChange={setTo} testID="leave-to" />
        <Text style={[font.label, { marginBottom: 6 }]}>Course</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          <Chip label="All courses" active={courseId == null} onPress={() => setCourseId(null)} testID="leave-course-all" />
          {(courses.data ?? []).map((c) => <Chip key={c.id} label={c.code} active={courseId === c.id} onPress={() => setCourseId(c.id)} testID={`leave-course-${c.code}`} />)}
        </View>
        <Input label="Reason" value={reason} onChangeText={setReason} multiline placeholder="e.g. Medical appointment" testID="leave-reason"
          style={{ marginTop: spacing.sm }} />
      </Card>
      <Button title="Submit request" onPress={submit} loading={busy} style={{ marginTop: spacing.lg }} testID="leave-submit" />
    </Screen>
  );
}

const styles = StyleSheet.create({
  topRow: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.lg },
  hero: { borderRadius: radius.xl, padding: spacing.xl, flexDirection: 'row', alignItems: 'center', gap: spacing.md, ...shadow.card },
  heroLabel: { color: '#DCE6FF', fontSize: 13, fontWeight: '600' },
  heroValue: { color: colors.white, fontSize: 40, fontWeight: '900', marginTop: 2 },
  heroSub: { color: '#DCE6FF', fontSize: 12 },
  eligPill: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', marginTop: 10, paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.pill },
  eligText: { color: colors.white, fontSize: 12, fontWeight: '700' },
  faceCta: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginTop: spacing.lg, borderColor: colors.primary + '55', backgroundColor: '#FAFBFF' },
  quick: { flexDirection: 'row', justifyContent: 'space-between', marginTop: spacing.lg },
  qa: { alignItems: 'center', flex: 1 },
  qaIcon: { width: 54, height: 54, borderRadius: 16, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', ...shadow.card },
  qaText: { fontSize: 12, fontWeight: '600', color: colors.text, marginTop: 6 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, marginTop: 8 },
  bigIcon: { width: 110, height: 110, borderRadius: 55, alignItems: 'center', justifyContent: 'center' },
  selfie: { width: 180, height: 220, borderRadius: radius.lg, backgroundColor: colors.bg },
  statusIcon: { width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  photoGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, marginBottom: spacing.md },
  photoBox: { width: 96, height: 120, borderRadius: radius.md, overflow: 'hidden' },
  photo: { width: '100%', height: '100%' },
  photoAdd: { borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.primary, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primarySoft, gap: 4 },
  photoX: { position: 'absolute', top: 4, right: 4, width: 22, height: 22, borderRadius: 11, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' },
  consent: { flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start', marginBottom: spacing.lg },
  stepper: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, height: 50, backgroundColor: colors.surface },
  stepBtn: { width: 48, height: '100%', alignItems: 'center', justifyContent: 'center' },
});

